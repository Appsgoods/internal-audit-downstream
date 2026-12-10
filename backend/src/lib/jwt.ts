import { sign, verify } from "hono/jwt";

// Bab 11: JWT expired 8 jam
const EXP_SECONDS = 8 * 60 * 60;

export async function createToken(userId: string, secret: string, sessionVersion: number): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return sign({ id: userId, sv: sessionVersion, iat: now, exp: now + EXP_SECONDS }, secret, "HS256");
}

export async function verifyToken(token: string, secret: string): Promise<{ id: string; sv: number }> {
  const payload = (await verify(token, secret, "HS256")) as { id?: unknown; sv?: unknown };
  if (typeof payload.id !== "string" || !payload.id) {
    throw new Error("Token tidak valid");
  }
  if (typeof payload.sv !== "number" || !Number.isInteger(payload.sv)) {
    throw new Error("Sesi tidak valid");
  }
  return { id: payload.id, sv: payload.sv };
}
