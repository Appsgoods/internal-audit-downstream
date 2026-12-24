import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// Uji kontrak UI dari sumber (tanpa DOM/browser): memastikan perbaikan P0/P1
// tidak diam-diam kembali lagi di kemudian hari.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

test("manifest PWA statis, bukan blob URL runtime", () => {
  const branding = read("src/lib/branding.tsx");
  assert.equal(branding.includes("createObjectURL"), false);
  assert.equal(branding.includes('link[rel="manifest"]'), false);
  const html = read("index.html");
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
});

test("kartu KPI berupa link dan hanya memakai phrasing content (<span>)", () => {
  const dashboard = read("src/pages/Dashboard.tsx");
  const start = dashboard.indexOf("KPI_CARDS.map");
  assert.ok(start > 0);
  const end = dashboard.indexOf("</Link>", start);
  assert.ok(end > start);
  const block = dashboard.slice(start, end);
  assert.match(block, /<Link/);
  assert.equal(block.includes("<button"), false);
  assert.equal(block.includes("<div"), false);
  assert.equal(block.includes("type=\"button\""), false);
  // Target link KPI level temuan sesuai filter status (overdue bukan KPI temuan).
  for (const filter of ["status=open", "status=Menunggu%20Verifikasi", "status=Closed"]) {
    assert.ok(dashboard.includes(filter), `filter KPI hilang: ${filter}`);
  }
  assert.equal(block.includes("status=overdue"), false);
  assert.match(block, /aria-describedby=/);
  // Fokus tetap terlihat di terang & gelap (ring biru muda kontras di latar gelap).
  assert.match(block, /focus-visible:ring-2 focus-visible:ring-brand/);
  assert.match(block, /dark:focus-visible:ring-blue-300/);
});

test("KPI level temuan dibedakan dari metrik Action Plan Terlambat", () => {
  const dashboard = read("src/pages/Dashboard.tsx");
  const start = dashboard.indexOf("const KPI_CARDS");
  const end = dashboard.indexOf("];", start);
  assert.ok(start > 0 && end > start);
  const def = dashboard.slice(start, end);
  for (const label of ["Total Temuan", "Belum Ditutup", "Menunggu Verifikasi", "Ditutup"]) {
    assert.ok(def.includes(`label: "${label}"`), `label KPI hilang: ${label}`);
  }
  assert.equal(def.includes('key: "overdue"'), false);
  assert.equal(def.includes("Terlambat"), false);
  // Belum Ditutup + Ditutup = Total Temuan.
  assert.match(dashboard, /key === "open"\) return data\.total_findings - data\.closed_count/);
  assert.match(dashboard, /key === "closed"\) return data\.closed_count/);
  // Metrik action plan ditampilkan terpisah dan definisinya sama dengan banner.
  assert.match(dashboard, /Action Plan Terlambat/);
  assert.match(dashboard, /action plan<\/strong> melewati target tanggal dan belum terverifikasi/);
});

test("banner overdue memakai tautan ke status=overdue, bukan button", () => {
  const dashboard = read("src/pages/Dashboard.tsx");
  const start = dashboard.indexOf("OVERDUE ALERT");
  const end = dashboard.indexOf("GILIRAN TANDA TANGAN", start);
  const block = dashboard.slice(start, end);
  assert.match(block, /Action Plan Terlambat/);
  assert.match(block, /<Link[\s\S]*?to="\/findings\?status=overdue"/);
  assert.match(block, /Lihat <AppIcon/);
  assert.equal(block.includes("<button"), false);
});

test("golongan menu mengikuti siklus audit, label baku, dan ikon unik", () => {
  const layout = read("src/components/Layout.tsx");
  const start = layout.indexOf("const NAV_TREE");
  const end = layout.indexOf("const NAV_LEAVES", start);
  assert.ok(start > 0 && end > start);
  const tree = layout.slice(start, end);
  const expected = [
    'label: "Dashboard"',
    'label: "Perencanaan"',
    'label: "Temuan"',
    'label: "Tindak Lanjut & Verifikasi"',
    'label: "Laporan & Arsip"',
    'label: "Pengaturan"',
    'label: "Perencanaan Audit"',
    'label: "Penugasan Audit"',
    'label: "Template Audit"',
    'label: "Daftar Temuan"',
    'label: "Import Temuan"',
    'label: "Tindak Lanjut (Action Plan)"',
    'label: "Menunggu Verifikasi"',
    'label: "Tanda Tangan"',
    'label: "Laporan Hasil Audit & Arsip"',
    'label: "Format Laporan Audit"',
    'label: "Profil Auditor"',
    'label: "Admin"',
    'label: "Jejak Audit"',
  ];
  for (const label of expected) assert.ok(tree.includes(label), `label menu hilang: ${label}`);
  // Urutan golongan sesuai siklus audit.
  const order = [
    'label: "Dashboard"',
    'label: "Perencanaan"',
    'label: "Temuan"',
    'label: "Tindak Lanjut & Verifikasi"',
    'label: "Laporan & Arsip"',
    'label: "Pengaturan"',
  ];
  const positions = order.map((label) => tree.indexOf(label));
  for (let i = 1; i < positions.length; i++) {
    assert.ok(positions[i] > positions[i - 1], `urutan golongan salah di ${order[i]}`);
  }
  // Verifikasi bukan lagi tautan top-level tanpa induk.
  assert.equal(tree.includes('key: "verifikasi"'), false);
  assert.equal(tree.includes('label: "Verifikasi"'), false);
  for (const old of ['label: "Report Audit"', 'label: "Analytics Red Flag"', 'label: "Berita Acara & Arsip"']) {
    assert.equal(tree.includes(old), false, `label lama masih dipakai: ${old}`);
  }
  // Ikon antarmenù tidak duplikat.
  const icons = [...tree.matchAll(/icon: "([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(icons).size, icons.length, `ikon menu duplikat: ${icons.join(", ")}`);
  // Semua rute lama tetap ada di pohon menu.
  for (const route of ['"/perencanaan"', '"/penugasan"', '"/templates"', '"/findings"', '"/findings/import"', '"/tanda-tangan"', '"/laporan"', '"/report-format"', '"/profil-auditor"', '"/admin"', '"/audit-logs"']) {
    assert.ok(tree.includes(`to: ${route}`), `rute menu hilang: ${route}`);
  }
  // Semua grup selain Dashboard tetap accordion (termasuk Analitik).
  assert.match(layout, /if \(children\.length === 1 && section\.key === "dashboard"\)/);
});

test("label halaman dan menu memakai istilah baku", () => {
  const layout = read("src/components/Layout.tsx");
  assert.match(layout, /"\/laporan": "Laporan Hasil Audit & Arsip"/);
  assert.match(layout, /"\/report-format": "Format Laporan Audit"/);
  assert.match(read("src/pages/ReportFormat.tsx"), />Format Laporan Audit</);
  const laporanPage = read("src/pages/Laporan.tsx");
  assert.equal(laporanPage.includes("Laporan Hasil Audit &amp; Arsip"), false, "judul halaman tidak diduplikasi di konten");
  assert.match(laporanPage, /Daftar Laporan/);
});

test("accordion sidebar default tertutup kecuali grup yang berisi route aktif", () => {
  const layout = read("src/components/Layout.tsx");
  assert.match(layout, /const expanded = openSections\[section\.key\] \?\? sectionActive;/);
  assert.equal(layout.includes("collapsedSections"), false);
});

test("Staff memakai menu ringkas 8 item tanpa label Report/Followup; role lain tetap NAV_TREE", () => {
  const layout = read("src/components/Layout.tsx");
  assert.match(layout, /import \{ STAFF_NAV \} from "\.\.\/lib\/staffNav";/);
  assert.match(layout, /usesStaffSidebar \} from "\.\.\/lib\/roles";/);
  assert.match(layout, /const isStaffSidebar = usesStaffSidebar\(user\);/);
  assert.match(layout, /const railLeaves = isStaffSidebar \? STAFF_NAV : NAV_LEAVES;/);
  assert.match(layout, /\{STAFF_NAV\.filter\(navAllowed\)\.map/);
  assert.match(layout, /NAV_TREE\.map\(\(section\) => \{/);
  assert.equal(layout.includes("flatMenu"), false);
  assert.equal(layout.includes('label: "Report"'), false);
  assert.equal(layout.includes('label: "Followup"'), false);
  assert.equal(layout.includes(">Progres Report<"), false);
  assert.match(layout, />Progres Laporan</);
});

test("panel aria-controls selalu ada di DOM dengan hidden + aria-hidden", () => {
  const layout = read("src/components/Layout.tsx");
  assert.match(layout, /aria-controls=\{panelId\}/);
  assert.match(layout, /id=\{panelId\} hidden=\{!expanded\} aria-hidden=\{!expanded\}/);
  assert.match(layout, /id="profil-menu"[\s\S]*?hidden=\{!open\}[\s\S]*?aria-hidden=\{!open\}/);
  assert.match(layout, /aria-controls="profil-menu"/);
  assert.match(layout, /id="lonceng-notifikasi-panel"[\s\S]*?hidden=\{!open\}[\s\S]*?aria-hidden=\{!open\}/);
  assert.match(layout, /aria-haspopup="menu"/);
  assert.equal(layout.includes('aria-haspopup="true"'), false);

  const dashboard = read("src/pages/Dashboard.tsx");
  assert.match(dashboard, /id="dashboard-customize-panel" hidden=\{!showCustomize\} aria-hidden=\{!showCustomize\}/);
  assert.equal(dashboard.includes("{isSuperAdmin && (\n        <section id=\"dashboard-customize-panel\""), false);
  assert.match(dashboard, /<section hidden=\{isPIC \|\| !sectionVisible\("analysis"\)\} aria-hidden=\{isPIC \|\| !sectionVisible\("analysis"\)\}/);
  assert.match(dashboard, /id="dashboard-analysis-panel" hidden=\{!showAnalysis\} aria-hidden=\{!showAnalysis\}/);
  assert.equal(dashboard.includes("{dashSections.analysis && !isPIC && ("), false);
});

test("kontrol sidebar & topbar memiliki atribut aksesibilitas yang diminta", () => {
  const layout = read("src/components/Layout.tsx");
  // Hamburger: type="button" + aria-controls/expanded.
  assert.match(layout, /<button type="button" onClick=\{\(\) => setSidebarOpen\(true\)\}/);
  // Collapse sidebar: aria-expanded + aria-controls + label dinamis.
  assert.match(layout, /aria-label=\{sidebarCollapsed \? "Perluas sidebar" : "Ciutkan sidebar"\}[\s\S]*?aria-expanded=\{!sidebarCollapsed\}[\s\S]*?aria-controls="sidebar-drawer"/);
  // Dark mode toggle: label dinamis.
  assert.match(layout, /aria-label=\{resolved === "dark" \? "Aktifkan mode terang" : "Aktifkan mode gelap"\}/);
  // Touch target sidebar 44px di mobile.
  assert.match(layout, /min-h-\[44px\] items-center gap-2\.5 rounded-lg px-3 py-1\.5 text-\[13px\][\s\S]*?lg:min-h-\[38px\]/);
  assert.match(layout, /min-h-\[44px\] w-full items-center gap-2\.5 rounded-lg px-3 py-1\.5 text-\[13px\][\s\S]*?lg:min-h-\[40px\]/);
});

test("judul tab dinamis per rute", () => {
  const layout = read("src/components/Layout.tsx");
  assert.match(layout, /document\.title = pageMeta \? `\$\{pageMeta\} \| \$\{branding\.app_name\}` : branding\.app_name;/);
  assert.match(layout, /location\.pathname\.startsWith\("\/verify\/"\) \? "Verifikasi Dokumen"/);
  assert.match(layout, /"\/": "Dashboard"/);
  assert.match(layout, /"\/findings": "Daftar Temuan"/);
});

test("area utama memiliki dark counterpart dan tidak memakai slate terbalik secara keliru", () => {
  for (const rel of ["src/pages/Dashboard.tsx", "src/components/Layout.tsx", "src/components/EmptyState.tsx", "src/App.tsx"]) {
    const src = read(rel);
    assert.ok(src.includes("dark:"), `${rel} tidak memiliki kelas dark:`);
  }
  const dashboard = read("src/pages/Dashboard.tsx");
  // Token slate dibalik di dark mode; kelas berikut akan menghasilkan latar terang/teks gelap.
  for (const bad of ["dark:bg-slate-900", "dark:text-slate-100", "dark:text-slate-200", "dark:text-slate-300"]) {
    assert.equal(dashboard.includes(bad), false, `Dashboard memakai kelas bermasalah: ${bad}`);
  }
  const css = read("src/style.css");
  assert.match(css, /\.glass-panel[\s\S]*?dark:/);
  assert.match(css, /\.btn-secondary[\s\S]*?dark:/);
});

test("meta theme-color light/dark, color-scheme, dan noscript tersedia", () => {
  const html = read("index.html");
  assert.match(html, /<meta name="theme-color" media="\(prefers-color-scheme: light\)" content="#EAEFF1" \/>/);
  assert.match(html, /<meta name="theme-color" media="\(prefers-color-scheme: dark\)" content="#090E1A" \/>/);
  assert.match(html, /<meta name="color-scheme" content="light dark" \/>/);
  assert.ok(html.includes("<noscript>Aplikasi memerlukan JavaScript. Aktifkan JavaScript di browser Anda.</noscript>"));
});

test("theme-color disinkronkan ke semua meta saat tema berubah", () => {
  for (const rel of ["public/theme-init.js", "public/boot-shell.js"]) {
    const js = read(rel);
    assert.match(js, /querySelectorAll\('meta\[name="theme-color"\]'\)/, `${rel} tidak memperbarui semua meta`);
    assert.ok(js.includes("#090E1A") && js.includes("#EAEFF1"), `${rel} harus memakai warna light/dark tetap`);
  }
  const theme = read("src/lib/theme.tsx");
  assert.match(theme, /querySelectorAll\('meta\[name="theme-color"\]'\)/);
  const branding = read("src/lib/branding.tsx");
  assert.match(branding, /export function applyThemeColorMeta/);
});

test("footer sidebar tetap memakai creator/branding footer dari pengaturan", () => {
  const layout = read("src/components/Layout.tsx");
  assert.match(layout, /branding\.footer_text/);
});

test("Profil Auditor dapat diedit Auditor sendiri, tetapi bukan akun demo/read-only", () => {
  const page = read("src/pages/AuditorProfile.tsx");
  assert.match(page, /user\.is_demo !== 1/);
  assert.match(page, /role === "Auditor"/);
  assert.match(page, /isReadOnly\(user\)/);
  const form = read("src/components/AuditorProfileForm.tsx");
  assert.match(form, /\/api\/settings\/auditor-profile/);
  assert.match(form, /method: "PUT"/);
});

test("library spreadsheet berisiko xlsx@0.18.5 tidak dipakai lagi", () => {
  const pkg = JSON.parse(read("package.json")) as { dependencies?: Record<string, string> };
  assert.equal(pkg.dependencies?.xlsx, undefined);
  const helper = read("src/lib/findingsImport.ts");
  assert.match(helper, /excelio/);
});

test("panel demo menampilkan status artefak dan reset akun/data demo", () => {
  const cards = read("src/components/AdminPortableCards.tsx");
  assert.match(cards, /\/api\/admin\/demo\/status/);
  assert.match(cards, /has_artifacts/);
  assert.match(cards, /Reset Akun &(amp;)? Data Demo/);
});

test("preferensi UI per pengguna dan blok TTD kontekstual terhubung", () => {
  const prefs = read("src/lib/userPreferences.tsx");
  assert.match(prefs, /\/api\/preferences/);
  assert.match(read("src/pages/Dashboard.tsx"), /useUserPreferences/);
  assert.match(read("src/pages/FindingsList.tsx"), /showFilters/);
  assert.match(read("src/components/FindingDetail.tsx"), /\/api\/signatures\/entity\/\$\{entityType\}\//);
  assert.match(read("src/pages/TandaTangan.tsx"), /\/api\/signatures\/inbox/);
});

test("Format Laporan hanya konfigurasi; pembuatan laporan nyata di /laporan", () => {
  const panel = read("src/components/SignaturePanel.tsx");
  assert.match(panel, /Ajukan TTD Berjenjang/);
  assert.match(panel, /\/api\/signatures\/request/);
  assert.match(panel, /\/api\/signatures\/\$\{id\}\/sign/);
  const report = read("src/pages/ReportFormat.tsx");
  assert.match(report, /<SignatureSlotPanel/);
  assert.match(report, /<ReportBlockEditor/);
  assert.match(report, /Ke daftar laporan/);
  assert.equal(report.includes("Finalisasi"), false);
  assert.equal(report.includes("Tambah Temuan"), false);
  assert.equal(report.includes("<SignaturePanel"), false);
  const laporan = read("src/pages/Laporan.tsx");
  assert.match(laporan, /Buat Laporan Baru/);
  assert.equal(laporan.includes("Berita Acara Pemeriksaan"), false);
  assert.equal(laporan.includes("Arsip Dokumen"), false);
  assert.equal(laporan.includes("<SignaturePanel"), false);
  const wizard = read("src/pages/LaporanBaru.tsx");
  assert.match(wizard, /contextToDraft/);
  assert.match(wizard, /Buat Draft & Buka Editor/);
  assert.match(wizard, /Upload Laporan Word/);
  const detail = read("src/pages/LaporanDetail.tsx");
  assert.match(detail, /TAB_ITEMS/);
  assert.match(detail, /Penandatangan/);
});

test("panel laporan memakai 5 tab (Temuan/TTD/Komentar/Versi/Aktivitas) dengan ARIA tabpanel", () => {
  const detail = read("src/pages/LaporanDetail.tsx");
  const tabBlock = detail.slice(detail.indexOf("const TAB_ITEMS"), detail.indexOf("];", detail.indexOf("const TAB_ITEMS")));
  for (const key of ["temuan", "ttd", "komentar", "versi", "aktivitas"]) {
    assert.ok(tabBlock.includes(`key: "${key}"`), `tab ${key} hilang`);
  }
  assert.equal(tabBlock.includes('key: "info"'), false, "tab Info tidak boleh lagi");
  // Tautan lama dimetak.
  assert.match(detail, /penandatangan: "ttd"/);
  assert.match(detail, /catatan: "komentar"/);
  assert.match(detail, /info: "temuan"/);
  // Tab button: id + aria-controls menuju tabpanel.
  assert.match(detail, /id=\{`tab-\$\{item\.key\}`\}/);
  assert.match(detail, /aria-controls=\{`panel-\$\{item\.key\}`\}/);
  // Satu tabpanel per tab dengan role/aria-labelledby yang sesuai.
  for (const key of ["temuan", "ttd", "komentar", "versi", "aktivitas"]) {
    assert.ok(detail.includes(`<section id="panel-${key}" role="tabpanel" aria-labelledby="tab-${key}"`), `tabpanel ${key} tidak ditemukan`);
  }
  // Hanya satu daftar aktivitas (di tab Aktivitas).
  assert.equal(detail.split("Aktivitas Terakhir").length - 1, 1);
  assert.equal(detail.includes("Aktivitas Ter Last"), false);
});

test("Langkah 3: sinkron progres draft, konfirmasi hapus, timestamp autosave, cetak tanpa appendix ganda", () => {
  const editorSrc = read("src/components/ReportA4Editor.tsx");
  const detailSrc = read("src/pages/LaporanDetail.tsx");
  // Panel draft temuan memberi callback sinkron progres (refresh collab).
  assert.match(editorSrc, /onDraftsChanged\?: \(\) => void/);
  assert.match(detailSrc, /onDraftsChanged=\{\(\) => void loadCollab\(\)\}/);
  // "Hapus Temuan" dan "Bersihkan" memakai konfirmasi sebelum menghapus.
  assert.match(editorSrc, /window\.confirm\(`Hapus Temuan \$\{index \+ 1\} dari panel dan dokumen\?`\)/);
  assert.match(editorSrc, /window\.confirm\("Bersihkan akan menghapus semua format/);
  // Status autosave menampilkan timestamp terakhir.
  assert.match(editorSrc, /Tersimpan otomatis\{savedAt \? ` · \$\{fmtDateTime\(savedAt\)\}` : ""\}/);
  // Cetak memakai isi preview editor (tabel TTD sudah ikut dari dokumen),
  // tanpa appendix tanda tangan manual yang berpotongan.
  assert.equal(detailSrc.includes("<h2>Penandatangan</h2>"), false);
  assert.equal(detailSrc.includes("appendix"), false);
});

test("Langkah 5: char count + page indicator, tab Info removed, Komentar terstruktur", () => {
  const editorSrc = read("src/components/ReportA4Editor.tsx");
  const detailSrc = read("src/pages/LaporanDetail.tsx");
  // Tab Info sudah dihapus (5 tab: Temuan/TTD/Komentar/Versi/Aktivitas)
  assert.equal(detailSrc.includes('<section id="panel-info"'), false, "Tab Info harus sudah dihapus");
  // Char count dan page indicator di status bar (cek melalui substring)
  assert.equal(editorSrc.includes('{charCount.toLocaleString("id-ID")} karakter'), true, "Char count harus tampil");
  assert.equal(editorSrc.includes('~{pageCount} halaman'), true, "Page indicator harus tampil");
  // Tab Kommentar menampilkan Komentar Teks + Catatan Review sebagai dua bagian terpisah
  assert.match(detailSrc, /aria-label="Komentar laporan"/);
  assert.match(detailSrc, /aria-label="Catatan review"/);
});
