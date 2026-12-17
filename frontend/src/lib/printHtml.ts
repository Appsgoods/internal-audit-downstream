/**
 * Cetak dokumen HTML lengkap (mis. Report A4) di jendela cetak tersendiri.
 * CSS dan body berasal dari renderer yang sama dengan preview sehingga PDF
 * identik dengan yang terlihat di web. Isi dibangun internal dengan escaping.
 */
export function printHtmlDocument(title: string, css: string, bodyHtml: string): boolean {
  const win = window.open("", "_blank", "width=900,height=760");
  if (!win) return false;
  const safeTitle = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  win.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${safeTitle}</title>
<style>html,body{margin:0;padding:0;background:#fff;} ${css}</style></head><body>${bodyHtml}</body></html>`);
  win.document.close();
  const trigger = () => {
    win.focus();
    win.print();
  };
  if (win.document.readyState === "complete") window.setTimeout(trigger, 300);
  else win.addEventListener("load", () => window.setTimeout(trigger, 300), { once: true });
  return true;
}
