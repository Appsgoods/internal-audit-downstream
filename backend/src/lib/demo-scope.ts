// Isolasi dunia demo vs dunia asli.
//
// Hanya tabel `findings` dan `users` yang punya kolom `is_demo`; tabel lain
// dibatasi lewat pembuat/pemiliknya (created_by, user_id, pic_id, dst.).
// Aturan umum:
// - akun demo hanya melihat/mengubah data demo;
// - akun asli hanya melihat/mengubah data asli;
// - Admin asli (bukan akun demo) boleh menembus batas untuk mengelola demo
//   dari panel Admin (aktifkan/reset), tetapi akun demo tidak pernah bisa
//   menembus ke data asli.

export type DemoAwareActor = { is_demo?: number } | null | undefined;

export function isDemoActor(user: DemoAwareActor): boolean {
  return user?.is_demo === 1;
}

/** Nilai 0/1 untuk kolom `is_demo` (findings, users). */
export function demoFlag(user: DemoAwareActor): 0 | 1 {
  return isDemoActor(user) ? 1 : 0;
}

/** Batasi baris yang memiliki kolom `is_demo` (mis. `f.is_demo`). */
export function demoColumnCondition(column: string, user: DemoAwareActor): string {
  return `${column} = ${demoFlag(user)}`;
}

/** Batasi baris berdasarkan id pembuatnya (tabel tanpa kolom is_demo). */
export function demoCreatorCondition(column: string, user: DemoAwareActor): string {
  return isDemoActor(user)
    ? `${column} IN (SELECT id FROM users WHERE is_demo = 1)`
    : `(${column} IS NULL OR ${column} NOT IN (SELECT id FROM users WHERE is_demo = 1))`;
}

/** Admin asli boleh mengelola data demo; akun demo tetap terkurung di dunianya. */
export function canCrossDemoWorld(user: { role?: string } & DemoAwareActor): boolean {
  return user?.role === "Admin" && !isDemoActor(user);
}

/** Cocokkan dunia pembuat data dengan aktor (dipakai untuk data milik created_by). */
export function creatorWorldMatches(user: DemoAwareActor, creatorIsDemo: number | null | undefined): boolean {
  return (creatorIsDemo === 1) === isDemoActor(user);
}

/** Sama seperti creatorWorldMatches, tetapi Admin asli boleh lintas dunia. */
export function canAccessCreatorWorld(
  user: { role?: string } & DemoAwareActor,
  creatorIsDemo: number | null | undefined
): boolean {
  if (canCrossDemoWorld(user)) return true;
  return creatorWorldMatches(user, creatorIsDemo);
}
