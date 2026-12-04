import bcrypt from "bcryptjs";

// Cost 10 (standar bcrypt). Kalau CPU Workers Free sering terlampaui,
// turunkan ke 8; jangan lebih rendah dari 8.
const COST = 10;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
