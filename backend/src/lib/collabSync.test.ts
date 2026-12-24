import test from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import {
  CollabRoomCore,
  MESSAGE_AWARENESS,
  MESSAGE_SEED_DONE,
  MESSAGE_SYNC,
  MESSAGE_SEED_REQUEST,
  type CollabConn,
  type CollabStorage,
} from "./collabSync.ts";

type Delivery = { to: "server" | "client"; conn?: CollabConn; client?: FakeClient; data: Uint8Array };

class FakeClient {
  readonly doc = new Y.Doc();
  readonly awareness: awarenessProtocol.Awareness;
  conn!: CollabConn;
  seedRequested = false;
  synced = false;
  private queue: Delivery[] = [];
  private pumping = false;

  private core: CollabRoomCore;

  constructor(core: CollabRoomCore) {
    this.core = core;
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === "remote") return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      this.enqueueToServer(encoding.toUint8Array(encoder));
    });
    this.awareness.on("update", (changes: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === "remote") return;
      const ids = [...changes.added, ...changes.updated, ...changes.removed];
      if (!ids.length) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(this.awareness, ids));
      this.enqueueToServer(encoding.toUint8Array(encoder));
    });
  }

  private enqueueToServer(data: Uint8Array) {
    this.queue.push({ to: "server", conn: this.conn, data });
    this.pump();
  }

  private enqueueToClient(data: Uint8Array) {
    this.queue.push({ to: "client", client: this, data });
    this.pump();
  }

  // Antrian bersama dipakai semua klien lewat core: setiap FakeClient punya
  // antrean sendiri, tetapi pengiriman server->klien masuk antrean klien tujuan.
  private pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length) {
        const item = this.queue.shift()!;
        if (item.to === "server") this.core.handleMessage(item.conn!, item.data);
        else item.client!.receive(item.data);
      }
    } finally {
      this.pumping = false;
    }
  }

  connect() {
    this.conn = this.core.createConn((data) => this.enqueueToClient(data));
    this.core.handleConnect(this.conn);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(encoder, this.doc);
    this.enqueueToServer(encoding.toUint8Array(encoder));
    this.pump();
  }

  receive(data: Uint8Array) {
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);
    if (type === MESSAGE_SYNC) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.readSyncMessage(decoder, encoder, this.doc, "remote");
      if (encoding.length(encoder) > 1) this.enqueueToServer(encoding.toUint8Array(encoder));
      this.synced = true;
    } else if (type === MESSAGE_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), "remote");
    } else if (type === MESSAGE_SEED_REQUEST) {
      this.seedRequested = true;
    }
  }

  sendSeedDone() {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SEED_DONE);
    this.enqueueToServer(encoding.toUint8Array(encoder));
  }

  disconnect() {
    this.core.handleClose(this.conn);
  }

  destroy() {
    this.disconnect();
    this.awareness.destroy();
    this.doc.destroy();
  }

  text() {
    return this.doc.getText("default").toString();
  }
}

function memoryStorage(map = new Map<string, unknown>()): CollabStorage {
  return {
    get: async (key) => map.get(key),
    put: async (key, value) => { map.set(key, value); },
  };
}

test("hanya klien pertama yang diminta menanam dokumen kosong", async () => {
  const core = new CollabRoomCore(memoryStorage());
  await core.load();
  const a = new FakeClient(core);
  const b = new FakeClient(core);
  a.connect();
  b.connect();
  assert.equal(a.seedRequested, true);
  assert.equal(b.seedRequested, false);

  a.doc.getText("default").insert(0, "halo");
  a.sendSeedDone();
  b.pump();
  assert.equal(b.text(), "halo");
  assert.equal(core.isSeeded, true);

  const c = new FakeClient(core);
  c.connect();
  assert.equal(c.seedRequested, false);
  assert.equal(c.text(), "halo");
  a.destroy(); b.destroy(); c.destroy(); core.destroy();
});

test("edit bersamaan dari dua klien tergabung (CRDT)", async () => {
  const core = new CollabRoomCore(memoryStorage());
  await core.load();
  const a = new FakeClient(core);
  const b = new FakeClient(core);
  a.connect();
  b.connect();
  a.doc.getText("default").insert(0, "dari-seed");
  a.sendSeedDone();

  a.doc.getText("default").insert(0, "A");
  b.doc.getText("default").insert(0, "B");
  a.pump();
  b.pump();
  assert.ok(a.text().includes("A") && a.text().includes("B"), `A=${a.text()}`);
  assert.equal(b.text(), a.text());
  assert.equal(core.doc.getText("default").toString(), a.text());
  a.destroy(); b.destroy(); core.destroy();
});

test("awareness nama pengguna tersiar lalu bersih saat klien pergi", async () => {
  const core = new CollabRoomCore(memoryStorage());
  await core.load();
  const a = new FakeClient(core);
  const b = new FakeClient(core);
  a.connect();
  b.connect();
  a.awareness.setLocalStateField("user", { name: "Auditor", color: "#2563eb" });
  b.pump();
  const seen = b.awareness.getStates().get(a.doc.clientID) as { user?: { name: string } } | undefined;
  assert.equal(seen?.user?.name, "Auditor");

  a.disconnect();
  b.pump();
  assert.equal(b.awareness.getStates().has(a.doc.clientID), false);
  a.destroy(); b.destroy(); core.destroy();
});

test("state room pulih dari penyimpanan pada core baru", async () => {
  const storage = memoryStorage();
  const core = new CollabRoomCore(storage);
  await core.load();
  const a = new FakeClient(core);
  a.connect();
  a.doc.getText("default").insert(0, "tersimpan");
  a.sendSeedDone();
  // persist terjadwal (debounce 1 dtk untuk update, langsung untuk seed)
  await new Promise((resolve) => setTimeout(resolve, 1300));

  const core2 = new CollabRoomCore(storage);
  await core2.load();
  const c = new FakeClient(core2);
  c.connect();
  assert.equal(c.text(), "tersimpan");
  assert.equal(c.seedRequested, false);
  a.destroy(); c.destroy(); core.destroy(); core2.destroy();
});
