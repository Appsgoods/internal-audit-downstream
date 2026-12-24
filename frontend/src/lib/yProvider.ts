// Provider WebSocket browser untuk room realtime editor laporan (Blueprint
// Langkah 8). Protokol sama persis dengan inti server
// backend/src/lib/collabSync.ts: bingkai tipe pesan 0=sync, 1=awareness,
// 3=query-awareness, 10=seed-request (server->klien), 11=seed-done (klien->server).
// Isi pesan sync/awareness memakai y-protocols sehingga dokumen menyatu (CRDT)
// dan awareness membawa kursor kolaborasi (nama + warna pengguna).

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

export interface CollabProviderCallbacks {
  onSeedRequest?: () => void;
  onSynced?: () => void;
  onDisconnected?: () => void;
}

export class ReportCollabProvider {
  private ws: WebSocket | null = null;
  private shouldConnect = true;
  private retryTimer: number | null = null;
  private synced = false;
  private doc: Y.Doc;
  private awareness: awarenessProtocol.Awareness;
  private url: string;
  private callbacks: CollabProviderCallbacks;

  constructor(doc: Y.Doc, awareness: awarenessProtocol.Awareness, url: string, callbacks: CollabProviderCallbacks = {}) {
    this.doc = doc;
    this.awareness = awareness;
    this.url = url;
    this.callbacks = callbacks;
    doc.on("update", this.docUpdateHandler);
    awareness.on("update", this.awarenessUpdateHandler);
  }

  private docUpdateHandler = (update: Uint8Array, origin: unknown) => {
    if (origin === "remote") return;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    this.send(encoding.toUint8Array(encoder));
  };

  private awarenessUpdateHandler = (changes: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    if (origin === "remote") return;
    const ids = [...changes.added, ...changes.updated, ...changes.removed];
    if (!ids.length) return;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, ids));
    this.send(encoding.toUint8Array(encoder));
  };

  private send(data: Uint8Array) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try { this.ws.send(data); } catch { /* soket sedang berganti */ }
    }
  }

  connect() {
    if (!this.shouldConnect || this.ws) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      return;
    }
    this.ws = ws;
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(encoder, this.doc);
      this.send(encoding.toUint8Array(encoder));
      const query = encoding.createEncoder();
      encoding.writeVarUint(query, MESSAGE_QUERY_AWARENESS);
      this.send(encoding.toUint8Array(query));
      if (this.awareness.getLocalState()) {
        const aw = encoding.createEncoder();
        encoding.writeVarUint(aw, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(aw, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]));
        this.send(encoding.toUint8Array(aw));
      }
    };
    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) this.handleMessage(new Uint8Array(event.data));
    };
    ws.onerror = () => {
      try { ws.close(); } catch { /* abaikan */ }
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.synced = false;
      this.callbacks.onDisconnected?.();
      if (this.shouldConnect && !this.retryTimer) {
        this.retryTimer = window.setTimeout(() => {
          this.retryTimer = null;
          this.connect();
        }, 2000);
      }
    };
  }

  private handleMessage(data: Uint8Array) {
    try {
      const decoder = decoding.createDecoder(data);
      const type = decoding.readVarUint(decoder);
      if (type === MESSAGE_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.readSyncMessage(decoder, encoder, this.doc, "remote");
        if (encoding.length(encoder) > 1) this.send(encoding.toUint8Array(encoder));
        if (!this.synced) {
          this.synced = true;
          this.callbacks.onSynced?.();
        }
      } else if (type === MESSAGE_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), "remote");
      } else if (type === MESSAGE_SEED_REQUEST) {
        this.callbacks.onSeedRequest?.();
      }
    } catch {
      /* pesan rusak diabaikan */
    }
  }

  sendSeedDone() {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SEED_DONE);
    this.send(encoding.toUint8Array(encoder));
  }

  destroy() {
    this.shouldConnect = false;
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.doc.off("update", this.docUpdateHandler);
    this.awareness.off("update", this.awarenessUpdateHandler);
    try { this.ws?.close(); } catch { /* abaikan */ }
    this.ws = null;
  }
}
