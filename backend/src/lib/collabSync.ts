// Inti sinkronisasi realtime editor laporan (Blueprint Langkah 8): satu room
// Yjs per laporan. Protokol mengikuti y-protocols (sync + awareness) seperti
// y-websocket, ditambah arbitrasi seeding: hanya satu klien pertama yang boleh
// mengisi dokumen kosong dari salinan D1, mencegah duplikasi saat dua editor
// membuka laporan baru yang sama pada saat bersamaan.
//
// Kelas ini sengaja tidak bergantung pada runtime Cloudflare (koneksi dan
// penyimpanan adalah antarmuka) agar dapat diuji di Node. Pembungkus Durable
// Object ada di src/collab.ts; klien browser ada di frontend (yProvider.ts).

import * as Y from "yjs";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";

export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;
export const MESSAGE_QUERY_AWARENESS = 3;
export const MESSAGE_SEED_REQUEST = 10;
export const MESSAGE_SEED_DONE = 11;

export interface CollabConn {
  id: number;
  send: (data: Uint8Array) => void;
}

export interface CollabStorage {
  get: (key: string) => Promise<unknown>;
  put: (key: string, value: unknown) => Promise<void>;
}

function toUint8(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return null;
}

function parseAwarenessClientIds(bytes: Uint8Array): number[] {
  const ids: number[] = [];
  try {
    const decoder = decoding.createDecoder(bytes);
    const len = decoding.readVarUint(decoder);
    for (let i = 0; i < len; i++) {
      ids.push(decoding.readVarUint(decoder)); // clientID
      decoding.readVarUint(decoder); // clock
      decoding.readVarString(decoder); // state JSON
    }
  } catch {
    /* pembaruan tidak terbaca diabaikan untuk pelacakan kepemilikan */
  }
  return ids;
}

export class CollabRoomCore {
  readonly doc = new Y.Doc();
  readonly awareness: awarenessProtocol.Awareness;
  private sessions = new Map<number, CollabConn>();
  private connClientIds = new Map<number, Set<number>>();
  private nextConnId = 1;
  private seeded = false;
  private seedPendingConnId: number | null = null;
  private loaded = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  private storage: CollabStorage;

  constructor(storage: CollabStorage) {
    this.storage = storage;
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      for (const conn of this.sessions.values()) {
        if (conn.id === origin) continue;
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.writeUpdate(encoder, update);
        conn.send(encoding.toUint8Array(encoder));
      }
      this.schedulePersist();
    });
    this.awareness.on("update", (changes: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      const ids = [...changes.added, ...changes.updated, ...changes.removed];
      if (!ids.length) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, ids));
      const payload = encoding.toUint8Array(encoder);
      for (const conn of this.sessions.values()) {
        if (conn.id === origin) continue;
        conn.send(payload);
      }
    });
  }

  private isEmpty(): boolean {
    const store = (this.doc as unknown as { store: { clients: Map<unknown, unknown> } }).store;
    return !store || store.clients.size === 0;
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const state = toUint8(await this.storage.get("state").catch(() => null));
    if (state && state.length) {
      try { Y.applyUpdate(this.doc, state, "storage"); } catch { /* state rusak diabaikan; klien menanam dari D1 */ }
    }
    this.seeded = (await this.storage.get("seeded").catch(() => null)) === true || !this.isEmpty();
  }

  private schedulePersist(immediate = false): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.storage.put("state", Y.encodeStateAsUpdate(this.doc)).catch(() => undefined);
    }, immediate ? 0 : 1000);
  }

  createConn(send: (data: Uint8Array) => void): CollabConn {
    return { id: this.nextConnId++, send };
  }

  handleConnect(conn: CollabConn): void {
    this.sessions.set(conn.id, conn);
    this.connClientIds.set(conn.id, new Set());
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(encoder, this.doc);
    conn.send(encoding.toUint8Array(encoder));

    const states = this.awareness.getStates();
    if (states.size > 0) {
      const awEncoder = encoding.createEncoder();
      encoding.writeVarUint(awEncoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(awEncoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, Array.from(states.keys())));
      conn.send(encoding.toUint8Array(awEncoder));
    }

    if (this.isEmpty() && !this.seeded && this.seedPendingConnId === null) {
      this.seedPendingConnId = conn.id;
      const seedEncoder = encoding.createEncoder();
      encoding.writeVarUint(seedEncoder, MESSAGE_SEED_REQUEST);
      conn.send(encoding.toUint8Array(seedEncoder));
    }
  }

  handleMessage(conn: CollabConn, data: Uint8Array): void {
    if (!this.sessions.has(conn.id)) return;
    let messageType = -1;
    try {
      const decoder = decoding.createDecoder(data);
      messageType = decoding.readVarUint(decoder);
      switch (messageType) {
        case MESSAGE_SYNC: {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MESSAGE_SYNC);
          syncProtocol.readSyncMessage(decoder, encoder, this.doc, conn.id);
          if (encoding.length(encoder) > 1) conn.send(encoding.toUint8Array(encoder));
          break;
        }
        case MESSAGE_AWARENESS: {
          const update = decoding.readVarUint8Array(decoder);
          const owned = this.connClientIds.get(conn.id);
          if (owned) for (const id of parseAwarenessClientIds(update)) owned.add(id);
          awarenessProtocol.applyAwarenessUpdate(this.awareness, update, conn.id);
          break;
        }
        case MESSAGE_QUERY_AWARENESS: {
          const states = this.awareness.getStates();
          if (states.size > 0) {
            const encoder = encoding.createEncoder();
            encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
            encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, Array.from(states.keys())));
            conn.send(encoding.toUint8Array(encoder));
          }
          break;
        }
        case MESSAGE_SEED_DONE: {
          if (this.seedPendingConnId === conn.id) {
            this.seedPendingConnId = null;
            this.seeded = true;
            void this.storage.put("seeded", true).catch(() => undefined);
            this.schedulePersist(true);
          }
          break;
        }
        default:
          break;
      }
    } catch {
      /* pesan rusak diabaikan; koneksi dibiarkan tetap hidup */
    }
  }

  handleClose(conn: CollabConn): void {
    this.sessions.delete(conn.id);
    if (this.seedPendingConnId === conn.id) this.seedPendingConnId = null;
    const owned = this.connClientIds.get(conn.id);
    this.connClientIds.delete(conn.id);
    if (owned && owned.size) {
      awarenessProtocol.removeAwarenessStates(this.awareness, Array.from(owned), conn.id);
    }
  }

  destroy(): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    this.awareness.destroy();
    this.doc.destroy();
  }

  get sessionCount(): number {
    return this.sessions.size;
  }

  get isSeeded(): boolean {
    return this.seeded;
  }
}
