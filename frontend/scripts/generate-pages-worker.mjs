// Menulis dist/_worker.js (Pages advanced mode) dengan API base dari
// environment build. Tidak ada URL/kredensial yang di-hardcode di repo.
import { readFileSync, writeFileSync } from "node:fs";

const api = (process.env.VITE_API_URL || "").trim().replace(/\/+$/, "");
if (!api) {
  console.warn("[pages-worker] VITE_API_URL kosong; _worker.js tidak dibuat (manifest statis dipakai).");
  process.exit(0);
}
const template = readFileSync(new URL("./pages-worker.template.js", import.meta.url), "utf8");
writeFileSync("dist/_worker.js", template.replace("__API_BASE__", JSON.stringify(api)));
console.log("[pages-worker] dist/_worker.js dibuat untuk", api);
