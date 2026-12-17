/**
 * Cetak/simpan PDF satu dokumen (surat tugas, berita acara, arsip) secara
 * terisolasi: jendela cetak tersendiri berisi kop perusahaan + isi dokumen
 * saja, sehingga halaman aplikasi di belakang modal tidak ikut tercetak.
 */
export type PrintDocumentInput = {
  title: string;
  companyName: string;
  subtitle: string;
  logoUrl: string;
  content: string;
  /** HTML internal tepercaya (mis. blok tanda tangan + QR) yang dirender setelah isi. */
  extraHtml?: string;
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function printDocument(input: PrintDocumentInput): boolean {
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) return false;
  const logo = input.logoUrl ? `<img src="${escapeHtml(input.logoUrl)}" alt="">` : "";
  win.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${escapeHtml(input.title)}</title>
<style>
  @page { margin: 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111827; margin: 0; }
  header { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #374151; padding-bottom: 10px; }
  header img { height: 48px; width: 48px; object-fit: contain; }
  header h1 { font-size: 15px; margin: 0; }
  header .sub { font-size: 11px; text-transform: uppercase; letter-spacing: 1.6px; color: #4b5563; margin-top: 2px; }
  pre { white-space: pre-wrap; word-wrap: break-word; font-family: inherit; font-size: 11pt; line-height: 1.55; margin-top: 18px; }
  .sig-grid { display: flex; flex-wrap: wrap; gap: 18px; margin-top: 26px; page-break-inside: avoid; }
  .sig { min-width: 180px; text-align: center; font-size: 10pt; }
  .sig img { max-height: 64px; max-width: 200px; object-fit: contain; display: block; margin: 0 auto 4px; }
  .sig .sig-name { font-weight: 700; text-decoration: underline; }
  .sig .sig-meta { color: #374151; font-size: 9pt; }
  .verify { display: flex; align-items: center; gap: 10px; margin-top: 22px; border-top: 1px dashed #9ca3af; padding-top: 10px; font-size: 8.5pt; color: #374151; page-break-inside: avoid; }
  .verify img { width: 78px; height: 78px; }
  .hash { font-family: monospace; font-size: 7.5pt; word-break: break-all; color: #4b5563; }
</style></head><body>
<header>${logo}<div><h1>${escapeHtml(input.companyName)}</h1><div class="sub">${escapeHtml(input.subtitle)}</div></div></header>
<pre>${escapeHtml(input.content)}</pre>
${input.extraHtml ?? ""}
</body></html>`);
  win.document.close();
  const trigger = () => {
    win.focus();
    win.print();
  };
  // Tunggu logo & layout termuat sebentar agar kop tidak kosong di PDF.
  if (win.document.readyState === "complete") {
    window.setTimeout(trigger, 250);
  } else {
    win.addEventListener("load", () => window.setTimeout(trigger, 250), { once: true });
  }
  return true;
}
