// Pengisian placeholder template {{kunci}} untuk surat tugas, berita acara,
// dan laporan. Placeholder yang tidak dikenal dibiarkan apa adanya agar
// terlihat jelas mana yang masih harus diisi manual oleh auditor.
export function renderTemplateText(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  );
}

/** Pecah isi template program/checklist menjadi item checklist yang bersih. */
export function templateLinesToChecklist(body: string): string[] {
  const items: string[] = [];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const cleaned = line
      .replace(/^[-*•]\s*/, "")
      .replace(/^\d+[.)]\s*/, "")
      .trim();
    if (cleaned) items.push(cleaned.slice(0, 500));
    if (items.length >= 100) break;
  }
  return items;
}
