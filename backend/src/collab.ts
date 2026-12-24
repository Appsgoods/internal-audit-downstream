// Durable Object realtime editor laporan (Blueprint Langkah 8): satu room
// per laporan. Logika protokol ada di lib/collabSync.ts (dapat diuji di Node);
// kelas ini hanya membungkusnya ke WebSocketPair + DO storage Cloudflare.
// Otorisasi (login, hak editor, status draft) ditegakkan di route HTTP
// /api/laporan/:id/realtime sebelum upgrade diteruskan ke sini.

import { CollabRoomCore, type CollabConn } from "./lib/collabSync";

export class ReportCollabDO {
  private core: CollabRoomCore;

  constructor(ctx: DurableObjectState, _env: unknown) {
    this.core = new CollabRoomCore({
      get: (key) => ctx.storage.get(key),
      put: (key, value) => ctx.storage.put(key, value),
    });
  }

  async fetch(request: Request): Promise<Response> {
    if ((request.headers.get("Upgrade") ?? "").toLowerCase() !== "websocket") {
      return new Response("Realtime membutuhkan WebSocket", { status: 426 });
    }
    await this.core.load();
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const conn: CollabConn = this.core.createConn((data) => {
      try { server.send(data); } catch { /* koneksi sudah tutup */ }
    });
    this.core.handleConnect(conn);

    server.addEventListener("message", (event: MessageEvent) => {
      const raw = event.data;
      const bytes = raw instanceof ArrayBuffer
        ? new Uint8Array(raw)
        : ArrayBuffer.isView(raw)
          ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
          : null;
      if (bytes) this.core.handleMessage(conn, bytes);
    });
    const close = () => this.core.handleClose(conn);
    server.addEventListener("close", close);
    server.addEventListener("error", close);

    return new Response(null, { status: 101, webSocket: client });
  }
}
