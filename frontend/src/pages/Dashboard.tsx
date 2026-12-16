import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import AppIcon, { type IconName } from "../components/icons";
import StatusPill from "../components/StatusPill";
import EmptyState from "../components/EmptyState";
import { notify } from "../lib/toast";
import type { DashboardData, User } from "../types";

type ColorKey = "blue" | "red" | "amber" | "purple" | "green";

type DashSection = "banner" | "kpi" | "worklist" | "cutoff" | "analysis";
const SECTION_LABELS: Record<DashSection, string> = {
  banner: "Banner Overdue",
  kpi: "Kartu KPI",
  worklist: "Worklist",
  cutoff: "Laporan Cut-off",
  analysis: "Analisis & Distribusi",
};

const COLOR_MAP: Record<ColorKey, { icon: string; chip: string }> = {
  blue: { icon: "text-blue-300", chip: "border-blue-400/25 bg-blue-400/10" },
  red: { icon: "text-red-300", chip: "border-red-400/25 bg-red-400/10" },
  amber: { icon: "text-amber-300", chip: "border-amber-400/25 bg-amber-400/10" },
  purple: { icon: "text-purple-300", chip: "border-purple-400/25 bg-purple-400/10" },
  green: { icon: "text-emerald-300", chip: "border-emerald-400/25 bg-emerald-400/10" },
};

const KPI_CARDS: {
  key: "total" | "open" | "overdue" | "waiting" | "closed";
  label: string;
  icon: IconName;
  color: ColorKey;
  hint: string;
  filter: string;
}[] = [
  { key: "total", label: "Total Temuan", icon: "layers", color: "blue", hint: "Semua temuan aktif", filter: "" },
  { key: "open", label: "Belum Closed", icon: "clock", color: "red", hint: "Masih dalam proses", filter: "status=open" },
  { key: "overdue", label: "Overdue", icon: "alert", color: "amber", hint: "Lewat target tanggal, belum terverifikasi", filter: "status=overdue" },
  { key: "waiting", label: "Menunggu Verifikasi", icon: "eye", color: "purple", hint: "Menunggu auditor", filter: "status=Menunggu%20Verifikasi" },
  { key: "closed", label: "Closed", icon: "check", color: "green", hint: "Selesai diverifikasi", filter: "status=Closed" },
];



export default function Dashboard({ user }: { user: User }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [cutoffLimit, setCutoffLimit] = useState(6);
  const [pptxBusy, setPptxBusy] = useState(false);
  const navigate = useNavigate();

  // Kustomisasi tampilan Dashboard khusus Super Admin (Admin): seksi yang ditampilkan
  // tersimpan per akun di browser ini, bukan global untuk semua pengguna.
  const isSuperAdmin = user.role === "Admin";
  const [showCustomize, setShowCustomize] = useState(false);
  const [dashSections, setDashSections] = useState<Record<DashSection, boolean>>(() => {
    const defaults: Record<DashSection, boolean> = { banner: true, kpi: true, worklist: true, cutoff: true, analysis: true };
    try {
      const parsed = JSON.parse(localStorage.getItem(`ia_ds_dash_sections_${user.id}`) || "{}") as Partial<Record<DashSection, boolean>>;
      return { ...defaults, ...parsed };
    } catch {
      return defaults;
    }
  });
  function persistSections(next: Record<DashSection, boolean>) {
    setDashSections(next);
    try { localStorage.setItem(`ia_ds_dash_sections_${user.id}`, JSON.stringify(next)); } catch { /* penyimpanan tidak tersedia */ }
  }
  function toggleSection(key: DashSection, value: boolean) {
    if (!value && Object.values(dashSections).filter(Boolean).length <= 1) {
      notify.info("Minimal satu seksi dashboard harus tetap tampil.");
      return;
    }
    persistSections({ ...dashSections, [key]: value });
  }

  const load = (limitOverride?: number) => {
    setLoading(true);
    setError(null);
    const lim = limitOverride ?? cutoffLimit;
    api<DashboardData>(lim > 6 ? `/api/dashboard?cutoff_limit=${lim}` : "/api/dashboard")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat dashboard"))
      .finally(() => setLoading(false));
  };

  function changeCutoffLimit(n: number) {
    setCutoffLimit(n);
    load(n);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) return <SkeletonDashboard />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return null;
  const monthlyCutoff = data.monthly_cutoff || [];
  const worklist = data.worklist || [];

  function exportCutoffCsv() {
    const sorted = [...monthlyCutoff].sort((a, b) => a.bulan.localeCompare(b.bulan));
    saveCsv(
      `laporan-cutoff-${sorted[sorted.length - 1]?.bulan || "snapshot"}.csv`,
      ["Bulan", "Total Action Plan", "Sudah Follow-up", "Belum Follow-up", "Dalam Proses", "Terverifikasi", "Persentase Terverifikasi (%)"],
      sorted.map((m) => {
        const pct = m.total > 0 ? Math.round((m.verified / m.total) * 100) : 0;
        return [m.bulan, m.total, m.followed_up, m.not_followed_up, m.on_progress, m.verified, pct];
      }),
    );
  }

  async function downloadPptx() {
    if (!data || pptxBusy) return;
    const d = data;
    setPptxBusy(true);
    try {
      const { default: PptxGenJS } = await import("pptxgenjs");
      const pptx = new PptxGenJS();
      pptx.defineLayout({ name: "WIDE", width: 13.333, height: 7.5 });
      pptx.layout = "WIDE";
      pptx.author = "Y7U";
      (pptx as any).company = "Internal Audit — Downstream";
      // Logo perusahaan (IA-DS) untuk sampul & kepala tiap slide; gagal muat tidak menggagalkan PPT.
      let logoDataUri: string | null = null;
      try {
        const logoRes = await fetch("/assets/logo.png");
        if (logoRes.ok) {
          const logoBlob = await logoRes.blob();
          logoDataUri = await new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(logoBlob);
          });
        }
      } catch { logoDataUri = null; }
      pptx.title = "Ringkasan Eksekutif Audit IA-DS";
      const NAVY = "0E1A2B";
      const PANEL = "13263F";
      const TEAL = "2DD4BF";
      const WHITE = "FFFFFF";
      const BODY = "E2E8F0";
      const MUTED = "94A3B8";
      const FONT = "Calibri";
      const dateText = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
      const num = (n: number) => n.toLocaleString("id-ID");
      const pctOf = (v: number, t: number) => (t > 0 ? Math.round((v / t) * 100) : 0);
      const months = [...(d.monthly_cutoff ?? [])].filter((m) => m.total > 0).sort((a, b) => a.bulan.localeCompare(b.bulan));
      const lastCutoff = months.length ? months[months.length - 1] : null;
      const chartTitleOpts = { chartArea: { fill: { color: NAVY } }, catAxisLabelColor: BODY, valAxisLabelColor: MUTED };

      const addInsight = (slide: ReturnType<typeof pptx.addSlide>, lines: string[]) => {
        slide.addShape("roundRect", { x: 0.7, y: 5.5, w: 11.93, h: 1.35, fill: { color: PANEL }, line: { type: "none" }, rectRadius: 0.08 });
        slide.addText("PEMBACAAN UNTUK KOMITE", { x: 1.0, y: 5.62, w: 6, h: 0.3, fontSize: 12, bold: true, color: TEAL, fontFace: FONT });
        slide.addText(lines.map((l) => `\u2022 ${l}`).join("\n"), { x: 1.0, y: 5.98, w: 11.3, h: 0.8, fontSize: 13, color: BODY, fontFace: FONT, lineSpacing: 16 });
      };
      const newSlide = (title: string) => {
        const slide = pptx.addSlide();
        slide.background = { color: NAVY };
        slide.addText(title, { x: 0.7, y: 0.4, w: 11.9, h: 0.6, fontSize: 30, bold: true, color: WHITE, fontFace: FONT });
        slide.addShape("rect", { x: 0.7, y: 1.1, w: 1.1, h: 0.06, fill: { color: TEAL }, line: { type: "none" } });
        slide.addText(`IA-DS v1.0.0 \u00b7 Edisi 2026 \u00b7 Internal Audit Downstream \u00b7 ${dateText} \u00b7 Dibuat oleh Y7U`, { x: 0.7, y: 7.08, w: 11.9, h: 0.3, fontSize: 11, color: MUTED, fontFace: FONT });
        return slide;
      };

      // Slide 1 — Sampul
      const cover = pptx.addSlide();
      cover.background = { color: NAVY };
      if (logoDataUri) cover.addImage({ data: logoDataUri, x: 0.7, y: 0.45, w: 1.05, h: 1.05 });
      cover.addShape("roundRect", { x: 10.83, y: 0.55, w: 1.8, h: 0.42, fill: { color: PANEL }, line: { color: TEAL, width: 1 }, rectRadius: 0.08 });
      cover.addText("RAHASIA \u2014 INTERNAL", { x: 10.83, y: 0.63, w: 1.8, h: 0.3, fontSize: 10, bold: true, color: TEAL, fontFace: FONT, align: "center" });
      cover.addShape("rect", { x: 0.7, y: 1.9, w: 1.4, h: 0.09, fill: { color: TEAL }, line: { type: "none" } });
      cover.addText("IA-DS", { x: 0.7, y: 2.15, w: 11.9, h: 1, fontSize: 54, bold: true, color: TEAL, fontFace: FONT });
      cover.addText("Ringkasan Eksekutif Internal Audit Downstream", { x: 0.7, y: 3.25, w: 11.9, h: 0.6, fontSize: 26, color: WHITE, fontFace: FONT });
      cover.addText(`${dateText}  \u00b7  ${num(d.total_findings)} temuan aktif  \u00b7  ${num(d.closed_count)} closed (${d.progress_percent}%)  \u00b7  ${num(d.overdue_count)} tindakan overdue`, { x: 0.7, y: 4.15, w: 11.9, h: 0.5, fontSize: 16, color: MUTED, fontFace: FONT });
      cover.addText("Dibuat oleh Y7U", { x: 0.7, y: 6.32, w: 11.9, h: 0.35, fontSize: 13, bold: true, color: TEAL, fontFace: FONT });
      cover.addText("Dokumen internal untuk rapat Komite Audit. Seluruh angka berasal dari data sistem IA-DS per tanggal di atas.", { x: 0.7, y: 6.7, w: 11.9, h: 0.35, fontSize: 12, color: MUTED, fontFace: FONT });

      // Slide 2 — Kartu KPI + pembacaan eksekutif
      const s2 = newSlide("Ringkasan Eksekutif");
      const cards = [
        { label: "Total Temuan Aktif", value: num(d.total_findings), sub: `${num(d.closed_count)} closed (${d.progress_percent}%)` },
        { label: "Menunggu Verifikasi Auditor", value: num(d.findings["Menunggu Verifikasi"] || 0), sub: "temuan siap diperiksa" },
        { label: "Tindakan Overdue", value: num(d.overdue_count), sub: "melewati target tanggal" },
        { label: "Terverifikasi di Snapshot Terakhir", value: lastCutoff ? `${pctOf(lastCutoff.verified, lastCutoff.total)}%` : "-", sub: lastCutoff ? formatBulan(lastCutoff.bulan) : "belum ada snapshot" },
      ];
      cards.forEach((c, i) => {
        const x = 0.7 + i * 3.08;
        s2.addShape("roundRect", { x, y: 1.55, w: 2.85, h: 1.95, fill: { color: PANEL }, line: { type: "none" }, rectRadius: 0.1 });
        s2.addText(c.value, { x: x + 0.2, y: 1.8, w: 2.45, h: 0.75, fontSize: 36, bold: true, color: TEAL, fontFace: FONT, align: "center" });
        s2.addText(c.label, { x: x + 0.2, y: 2.62, w: 2.45, h: 0.5, fontSize: 13, bold: true, color: WHITE, fontFace: FONT, align: "center" });
        s2.addText(c.sub, { x: x + 0.2, y: 3.12, w: 2.45, h: 0.35, fontSize: 11, color: MUTED, fontFace: FONT, align: "center" });
      });
      const openCount = d.total_findings - d.closed_count;
      addInsight(s2, [
        `Dari ${num(d.total_findings)} temuan aktif, ${num(d.closed_count)} (${d.progress_percent}%) telah selesai dan closed; ${num(openCount)} sisanya masih dalam proses tindak lanjut atau verifikasi.`,
        d.overdue_count > 0
          ? `${num(d.overdue_count)} tindakan telah melewati target tanggal penyelesaian \u2014 titik perhatian utama rapat ini.`
          : "Tidak ada tindakan yang overdue pada tanggal laporan ini.",
        (d.findings["Menunggu Verifikasi"] || 0) > 0
          ? `Sebanyak ${num(d.findings["Menunggu Verifikasi"])} temuan menunggu verifikasi auditor; kecepatan pemeriksaan ini menentukan kecepatan penyelesaian akhir.`
          : "Tidak ada antrean verifikasi yang tertunda saat ini.",
      ]);

      // Slide 3 — Donut komposisi status temuan
      const statusDefs = [
        { label: "Open", color: "3B82F6" },
        { label: "In Progress", color: "22D3EE" },
        { label: "Menunggu Verifikasi", color: "A855F7" },
        { label: "Perlu Perbaikan", color: "F59E0B" },
        { label: "Closed", color: "10B981" },
      ];
      const dominant = statusDefs.map((x) => ({ ...x, v: d.findings[x.label] || 0 })).sort((a, b) => b.v - a.v)[0];
      const s3 = newSlide("Komposisi Status Temuan");
      s3.addChart("doughnut", [{ name: "Temuan", labels: statusDefs.map((x) => x.label), values: statusDefs.map((x) => d.findings[x.label] || 0) }],
        { x: 0.7, y: 1.45, w: 11.93, h: 3.9, chartColors: statusDefs.map((x) => x.color), showValue: true, showLegend: true, legendPos: "b", chartArea: { fill: { color: NAVY } } });
      addInsight(s3, [
        dominant && dominant.v > 0 ? `Status terbesar saat ini adalah ${dominant.label} (${num(dominant.v)} temuan, ${pctOf(dominant.v, d.total_findings)}% dari total).` : "Belum ada temuan aktif pada periode ini.",
        `Proporsi closed baru ${pctOf(d.closed_count, d.total_findings)}% \u2014 ${num(openCount)} temuan masih memerlukan penyelesaian atau keputusan lanjut.`,
      ]);

      // Slide 4 — Tren snapshot cut-off (% terverifikasi per bulan)
      if (months.length > 0) {
        const s4 = newSlide("Tren Penyelesaian Bulanan (Snapshot Cut-off)");
        s4.addChart("line", [{ name: "% Terverifikasi", labels: months.map((m) => `${formatBulanSingkat(m.bulan)} ${m.bulan.slice(2, 4)}`), values: months.map((m) => pctOf(m.verified, m.total)) }],
          { x: 0.7, y: 1.45, w: 11.93, h: 3.9, chartColors: [TEAL], showValue: true, valAxisMaxVal: 100, ...chartTitleOpts });
        const firstM = months[0];
        const lastM = months[months.length - 1];
        const deltaPoin = pctOf(lastM.verified, lastM.total) - pctOf(firstM.verified, firstM.total);
        addInsight(s4, [
          `Pada snapshot terakhir (${formatBulan(lastM.bulan)}), ${pctOf(lastM.verified, lastM.total)}% action plan telah terverifikasi dari ${num(lastM.total)} action plan tercatat.`,
          months.length > 1
            ? `Dibandingkan ${formatBulan(firstM.bulan)}, capaian berubah ${deltaPoin > 0 ? "+" : ""}${deltaPoin} poin persentase \u2014 snapshot bersifat historis dan tidak berubah mengikuti status bulan berikutnya.`
            : "Baru satu periode snapshot yang bermakna terbentuk; tren akan terbaca mulai bulan berikutnya.",
        ]);
      }

      // Slide 5 — Temuan per area (PT)
      const areas = [...(d.per_area ?? [])].sort((a, b) => b.n - a.n).slice(0, 8);
      if (areas.length > 0) {
        const s5 = newSlide("Temuan per Area (PT)");
        s5.addChart("bar", [{ name: "Temuan", labels: areas.map((a) => a.label), values: areas.map((a) => a.n) }],
          { x: 0.7, y: 1.45, w: 11.93, h: 3.9, chartColors: [TEAL], barDir: "bar", showValue: true, ...chartTitleOpts });
        const topArea = areas[0];
        addInsight(s5, [
          `${topArea.label} menyumbang temuan terbanyak: ${num(topArea.n)} temuan (${pctOf(topArea.n, d.total_findings)}% dari total) \u2014 konsentrasi risiko tertinggi saat ini.`,
          `Sebaran ini membantu Komite memprioritaskan pendalaman audit pada area dengan beban temuan terbesar.`,
        ]);
      }

      // Slide 6 — Profil risiko
      const riskValue = (label: string) => d.per_risk_level?.find((r) => r.label === label)?.n ?? 0;
      const riskDefs = [
        { label: "High", color: "F87171" },
        { label: "Medium", color: "FBBF24" },
        { label: "Low", color: "34D399" },
        { label: "Belum Dinilai", color: "64748B" },
      ];
      const topRiskType = (d.per_tipe_risiko ?? [])[0];
      const s6 = newSlide("Profil Risiko Temuan");
      s6.addChart("bar", [{ name: "Temuan", labels: riskDefs.map((r) => r.label), values: riskDefs.map((r) => riskValue(r.label)) }],
        { x: 0.7, y: 1.45, w: 11.93, h: 3.9, chartColors: riskDefs.map((r) => r.color), showValue: true, ...chartTitleOpts });
      addInsight(s6, [
        riskValue("High") > 0
          ? `Sebanyak ${num(riskValue("High"))} temuan berlevel risiko High \u2014 perlu kepastian batas waktu penyelesaiannya dari Komite.`
          : "Tidak ada temuan berlevel risiko High pada laporan ini.",
        topRiskType ? `Kategori risiko terbanyak adalah ${topRiskType.label} (${num(topRiskType.n)} temuan).` : "Data kategori risiko belum tersedia.",
      ]);

      // Slide 7 — Kinerja PIC
      const pics = [...(d.top_pic ?? [])].slice(0, 8);
      if (pics.length > 0) {
        const s7 = newSlide("Kinerja PIC (Action Plan Terverifikasi)");
        s7.addChart("bar", [{ name: "% Terverifikasi", labels: pics.map((pic) => pic.nama), values: pics.map((pic) => pctOf(pic.verified, pic.total)) }],
          { x: 0.7, y: 1.45, w: 11.93, h: 3.9, chartColors: [TEAL], barDir: "bar", showValue: true, valAxisMaxVal: 100, ...chartTitleOpts });
        const bestPic = pics[0];
        const maxOverduePic = [...pics].sort((a, b) => b.overdue - a.overdue)[0];
        addInsight(s7, [
          bestPic ? `${bestPic.nama} mencatat capaian terverifikasi tertinggi: ${pctOf(bestPic.verified, bestPic.total)}% dari ${num(bestPic.total)} action plan.` : "",
          maxOverduePic && maxOverduePic.overdue > 0 ? `${maxOverduePic.nama} masih memiliki ${num(maxOverduePic.overdue)} tindakan overdue \u2014 disarankan pendampingan dan rencana pemulihan terjadwal.` : "Tidak ada PIC dengan tindakan overdue pada daftar ini.",
        ].filter(Boolean));
      }

      // Slide 8 — Usulan tindak lanjut komite
      const s8 = newSlide("Usulan Tindak Lanjut Komite");
      const nextMonth = (() => {
        const base = lastCutoff ? new Date(Date.UTC(Number(lastCutoff.bulan.slice(0, 4)), Number(lastCutoff.bulan.slice(5, 7)), 1)) : new Date();
        base.setUTCMonth(base.getUTCMonth() + 1);
        return formatBulan(`${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, "0")}`);
      })();
      addInsight(s8, [
        d.overdue_count > 0 ? `Minta rencana pemulihan penyelesaian untuk ${num(d.overdue_count)} tindakan overdue dari PIC terkait, dengan target baru yang terukur.` : "Pertahankan disiplin target: tidak ada tindakan overdue saat ini.",
        (d.findings["Menunggu Verifikasi"] || 0) > 0 ? `Percepat pemeriksaan ${num(d.findings["Menunggu Verifikasi"] || 0)} temuan yang menunggu verifikasi agar tidak menjadi penghambat penutupan.` : "Antrean verifikasi bersih \u2014 pertahankan ritme pemeriksaannya.",
        areas[0] ? `Berikan atensi khusus pada area ${areas[0].label} (${num(areas[0].n)} temuan) sebagai konsentrasi risiko terbesar.` : "Sebaran area temuan relatif merata.",
        `Pantau capaian berikutnya pada snapshot cut-off ${nextMonth} untuk menilai perbaikan secara historis dan konsisten.`,
      ]);

      // Slide penutup — informasi versi & dokumen (nama pembuat dicantumkan di bagian versi).
      const s9 = newSlide("Informasi Versi & Dokumen");
      if (logoDataUri) s9.addImage({ data: logoDataUri, x: 12.35, y: 0.32, w: 0.55, h: 0.55 });
      s9.addShape("roundRect", { x: 0.7, y: 1.55, w: 11.93, h: 3.6, fill: { color: PANEL }, line: { type: "none" }, rectRadius: 0.08 });
      s9.addText([
        "Aplikasi       : IA-DS v1.0.0 \u2014 Edisi 2026",
        "Fungsi         : Internal Audit \u2014 Downstream",
        "Dokumen        : Ringkasan Eksekutif Audit (PPT)",
        "Dibuat oleh    : Y7U",
        `Tanggal terbit : ${dateText}`,
        "Klasifikasi    : RAHASIA \u2014 Internal",
        "Sumber data    : Sistem IA-DS per tanggal terbit di atas",
      ].join("\n"), { x: 1.1, y: 1.95, w: 11.1, h: 2.8, fontSize: 15, color: BODY, fontFace: FONT, lineSpacing: 26 });

      await pptx.writeFile({ fileName: `ringkasan-eksekutif-ia-ds-${new Date().toISOString().slice(0, 10)}.pptx` });
      notify.success("PPT ringkasan eksekutif berhasil diunduh");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuat PPT");
    } finally {
      setPptxBusy(false);
    }
  }

  // Cetak hanya satu seksi dashboard (mis. laporan cut-off) tanpa seluruh halaman.
  function printSection(id: string) {
    const target = document.getElementById(id);
    if (!target) { window.print(); return; }
    target.classList.add("print-target");
    document.body.classList.add("print-area-only");
    const cleanup = () => {
      document.body.classList.remove("print-area-only");
      target.classList.remove("print-target");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.setTimeout(() => window.print(), 50);
  }

  function kpiValue(key: string): number {
    if (!data) return 0;
    if (key === "total") return data.total_findings;
    if (key === "open") return data.total_findings - data.closed_count;
    if (key === "overdue") return data.overdue_count;
    if (key === "waiting") return data.findings["Menunggu Verifikasi"] || 0;
    if (key === "closed") return data.closed_count;
    return 0;
  }

  return (
    <div className="dashboard-root space-y-6 animate-fadeIn">
      {/* Header halaman — ringkas, langsung ke data */}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-2xl font-bold leading-tight text-white">
            Selamat datang, {user.nama.split(" ")[0]}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            Ringkasan kondisi tindak lanjut audit. Klik kartu atau baris untuk langsung membuka data terkait.
          </p>
        </div>
        {/* Cetak ringkasan & PPT eksekutif adalah artefak rapat komite — hanya untuk Auditor/Admin */}
        {user.role !== "PIC" && (
          <div className="flex flex-wrap gap-2 print:hidden">
            {isSuperAdmin && (
              <button type="button" onClick={() => setShowCustomize((v) => !v)} aria-expanded={showCustomize} className="btn-secondary px-4">
                <AppIcon name="sliders" className="h-4 w-4" /> Atur Tampilan
              </button>
            )}
            <button type="button" onClick={() => window.print()} className="btn-secondary px-4">
              Cetak Ringkasan
            </button>
            <button type="button" disabled={pptxBusy} onClick={() => void downloadPptx()} className="btn-primary px-4">
              <AppIcon name="folder" className="h-4 w-4" /> {pptxBusy ? "Membuat PPT..." : "Unduh PPT Eksekutif"}
            </button>
          </div>
        )}
      </section>

      {isSuperAdmin && showCustomize && (
        <section className="glass-panel rounded-2xl p-5 print:hidden" aria-label="Atur tampilan dashboard">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white">Atur Tampilan Dashboard (Super Admin)</h3>
            <button
              type="button"
              onClick={() => persistSections({ banner: true, kpi: true, worklist: true, cutoff: true, analysis: true })}
              className="text-xs font-bold text-teal-300 transition-colors hover:text-teal-200 hover:underline"
            >
              Tampilkan Semua
            </button>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Pilih seksi yang tampil di dashboard Anda. Pilihan tersimpan di browser ini untuk akun Anda dan langsung terlihat perubahannya.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {(Object.keys(SECTION_LABELS) as DashSection[]).map((key) => (
              <label key={key} className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-white/10 bg-black/20 px-3 text-sm font-semibold text-slate-200">
                <input
                  type="checkbox"
                  className="h-6 w-6 accent-teal-400"
                  checked={dashSections[key]}
                  onChange={(e) => toggleSection(key, e.target.checked)}
                />
                {SECTION_LABELS[key]}
              </label>
            ))}
          </div>
        </section>
      )}

      {/* OVERDUE ALERT */}
      {dashSections.banner && data.overdue_count > 0 && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-5 py-4 flex items-center gap-3 text-sm">
          <AppIcon name="alert" className="h-6 w-6 shrink-0 text-amber-300" />
          <div className="flex-1 text-amber-100">
            <strong className="text-amber-200 font-bold">{data.overdue_count} tindakan</strong> melewati target tanggal dan belum terverifikasi.
          </div>
          <button
            onClick={() => navigate("/findings?due=overdue")}
            className="flex min-h-[44px] items-center gap-1 px-2 text-amber-200 font-bold hover:text-amber-100 hover:underline text-xs uppercase tracking-wider whitespace-nowrap transition-colors"
          >
            Lihat <AppIcon name="arrowRight" className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI GRID */}
      {dashSections.kpi && (
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5 lg:gap-4">
        {KPI_CARDS.map((kpi) => {
          const c = COLOR_MAP[kpi.color];
          return (
            <button
              key={kpi.key}
              onClick={() => navigate(`/findings${kpi.filter ? `?${kpi.filter}` : ""}`)}
              className="group relative rounded-2xl border border-white/[0.07] bg-surface p-4 text-left shadow-panel transition-all duration-200 hover:-translate-y-0.5 hover:border-teal-300/30 sm:p-5"
            >
              <div className={`mb-4 flex h-10 w-10 items-center justify-center rounded-lg border ${c.chip} ${c.icon}`}>
                <AppIcon name={kpi.icon} className="h-5 w-5" />
              </div>
              <div className="text-xs font-bold uppercase tracking-[0.14em] text-slate-300">
                {kpi.label}
              </div>
              <div className="mt-1.5 text-[32px] font-bold leading-none tabular-nums text-white">
                {kpiValue(kpi.key) || 0}
              </div>
              <div className="mt-2 text-xs leading-relaxed text-slate-400">{kpi.key === "waiting" && user.role !== "PIC" ? "Siap diperiksa Anda" : kpi.hint}</div>
              <span className="absolute right-4 top-4 text-slate-400 opacity-100 transition-opacity duration-200 group-hover:text-teal-300 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                <AppIcon name="arrowRight" className="h-4 w-4" />
              </span>
            </button>
          );
        })}
      </div>
      )}

      {/* WORKLIST */}
      {dashSections.worklist && (
      <Panel
        title={user.role === "PIC" ? "Worklist Saya (Prioritas)" : "Worklist Prioritas"}
        action={
          <Link to="/findings" className="inline-flex min-h-[44px] items-center px-2 text-xs text-teal-400 hover:text-teal-300 hover:underline font-semibold transition-colors">
            Lihat semua
          </Link>
        }
      >
        {worklist.length === 0 ? (
          <EmptyState icon="list" title="Tidak ada action plan aktif." />
        ) : (
          <div className="divide-y divide-white/5">
            {worklist.map((w) => (
              <Link
                key={w.id}
                to={`/findings?open=${encodeURIComponent(w.finding_id)}`}
                className="flex items-center justify-between gap-3 py-3 px-2 -mx-2 rounded-xl hover:bg-white/5 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-200 truncate">{w.judul}</div>
                  <div className="text-xs text-slate-300 truncate">{w.tindakan}</div>
                  <div className="text-xs text-slate-400 mt-0.5">Target: {w.target_tanggal}</div>
                  {user.role !== "PIC" && w.pic_nama && (
                    <div className="text-xs text-slate-400">PIC: {w.pic_nama}</div>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {w.days_overdue > 0 && (
                    <span className="text-xs font-bold px-2 py-1 rounded-full bg-red-500/20 text-red-300 border border-red-500/30">
                      +{w.days_overdue} hari
                    </span>
                  )}
                  <StatusPill text={w.status} />
                </div>
              </Link>
            ))}
          </div>
        )}
      </Panel>
      )}

      {/* LAPORAN SNAPSHOT CUT-OFF — KPI, chart tren & komposisi, tabel; klik bulan/angka untuk drill-down */}
      {dashSections.cutoff && (
      <div id="print-cutoff">
      <Panel
        title="Laporan Snapshot Cut-off"
        action={
          monthlyCutoff.length > 0 ? (
            <div className="flex flex-wrap gap-2 print:hidden">
              <div className="flex overflow-hidden rounded-xl border border-white/10" role="group" aria-label="Jumlah periode cut-off">
                <button type="button" aria-pressed={cutoffLimit === 6} onClick={() => changeCutoffLimit(6)} className={`min-h-[44px] px-3.5 text-sm font-bold transition-colors ${cutoffLimit === 6 ? "bg-teal-400 text-ink" : "text-slate-300 hover:bg-white/10"}`}>6 Terakhir</button>
                <button type="button" aria-pressed={cutoffLimit === 60} onClick={() => changeCutoffLimit(60)} className={`min-h-[44px] px-3.5 text-sm font-bold transition-colors ${cutoffLimit === 60 ? "bg-teal-400 text-ink" : "text-slate-300 hover:bg-white/10"}`}>Semua</button>
              </div>
              <button type="button" onClick={() => printSection("print-cutoff")} className="btn-secondary px-4">Cetak Laporan</button>
              <button type="button" onClick={exportCutoffCsv} className="btn-primary px-4">Unduh CSV</button>
            </div>
          ) : undefined
        }
      >
        {monthlyCutoff.length === 0 ? (
          <EmptyState icon="history" title="Belum ada snapshot cut-off." desc="Data pertama akan terbentuk otomatis pada awal bulan berikutnya." />
        ) : (
          <CutoffReport
            months={monthlyCutoff}
            onOpen={(bulan, group) =>
              navigate(`/findings?cutoff=${encodeURIComponent(bulan)}${group ? `&cutoff_group=${group}` : ""}`)
            }
          />
        )}
      </Panel>
      </div>
      )}

      {/* ANALISIS & DISTRIBUSI — accordion agar monitoring harian tetap di atas */}
      {dashSections.analysis && (
      <section className="glass-panel rounded-2xl" aria-label="Analisis dan distribusi">
        <button
          type="button"
          onClick={() => setShowAnalysis((v) => !v)}
          aria-expanded={showAnalysis}
          className="flex min-h-[44px] w-full items-center justify-between gap-3 px-5 py-4 text-left"
        >
          <span>
            <span className="block text-sm font-bold text-white">Analisis &amp; Distribusi</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-slate-400">Prioritas, status, area, kategori &amp; level risiko, tren penyelesaian, dan kinerja PIC</span>
          </span>
          <span className={`shrink-0 transition-transform duration-200 ${showAnalysis ? "rotate-180" : ""}`}><AppIcon name="chevronDown" className="h-5 w-5 text-teal-300" /></span>
        </button>
        {showAnalysis && (
          <div className="space-y-5 border-t border-white/[0.06] p-5">
      {/* DISTRIBUTION SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="Distribusi Prioritas">
          <p className="mb-3 text-xs leading-relaxed text-slate-400">Tinggi = tindak lanjut segera · Sedang = sesuai target disepakati · Rendah = siklus perbaikan berikutnya.</p>
          <DistributionBars
            total={data.total_findings}
            onSelect={(label) => navigate(`/findings?prioritas=${encodeURIComponent(label)}`)}
            items={[
              { label: "Tinggi", value: data.prioritas.Tinggi || 0, color: "bg-red-500" },
              { label: "Sedang", value: data.prioritas.Sedang || 0, color: "bg-amber-500" },
              { label: "Rendah", value: data.prioritas.Rendah || 0, color: "bg-emerald-500" },
            ]}
          />
        </Panel>

        <Panel title="Distribusi Status Temuan">
          <DistributionBars
            total={data.total_findings}
            onSelect={(label) => navigate(`/findings?status=${encodeURIComponent(label)}`)}
            items={[
              { label: "Open", value: data.findings.Open || 0, color: "bg-blue-500" },
              { label: "In Progress", value: data.findings["In Progress"] || 0, color: "bg-cyan-500" },
              { label: "Menunggu Verifikasi", value: data.findings["Menunggu Verifikasi"] || 0, color: "bg-purple-500" },
              { label: "Perlu Perbaikan", value: data.findings["Perlu Perbaikan"] || 0, color: "bg-amber-500" },
              { label: "Closed", value: data.findings.Closed || 0, color: "bg-emerald-500" },
            ]}
          />
        </Panel>
      </div>

      {/* INTELIJEN TAMBAHAN — per area, kategori risiko, level risiko, tren closed */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Temuan per Area (PT)" action={<CsvButton onClick={() => saveCsv(`per-area-${todayStamp()}.csv`, ["Area (PT)", "Jumlah Temuan"], (data.per_area ?? []).map((a) => [a.label, a.n]))} />}>
          {(data.per_area?.length ?? 0) === 0 ? (
            <EmptyState icon="folder" title="Belum ada data area." />
          ) : (
            <DistributionBars
              total={data.total_findings}
              onSelect={(label) => navigate(label.startsWith("(") ? "/findings" : `/findings?nama_pt=${encodeURIComponent(label)}`)}
              items={(data.per_area ?? []).map((a) => ({ label: a.label, value: a.n, color: "bg-teal-500" }))}
            />
          )}
        </Panel>

        <Panel title="Kategori Risiko" action={<CsvButton onClick={() => saveCsv(`per-kategori-risiko-${todayStamp()}.csv`, ["Kategori Risiko", "Jumlah Temuan"], (data.per_tipe_risiko ?? []).map((a) => [a.label, a.n]))} />}>
          {(data.per_tipe_risiko?.length ?? 0) === 0 ? (
            <EmptyState icon="layers" title="Belum ada data kategori risiko." />
          ) : (
            <DistributionBars
              total={data.total_findings}
              onSelect={(label) => navigate(label.startsWith("(") ? "/findings" : `/findings?tipe_risiko=${encodeURIComponent(label)}`)}
              items={(data.per_tipe_risiko ?? []).map((a) => ({ label: a.label, value: a.n, color: "bg-violet-500" }))}
            />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Level Risiko Hasil Audit" action={<CsvButton onClick={() => saveCsv(`per-level-risiko-${todayStamp()}.csv`, ["Level Risiko", "Jumlah Temuan"], (data.per_risk_level ?? []).map((a) => [a.label, a.n]))} />}>
          <p className="mb-3 text-xs leading-relaxed text-slate-400">Level risiko dari hasil pemeriksaan audit (High/Medium/Low) — berbeda dari prioritas tindak lanjut pada panel distribusi prioritas.</p>
          {(data.per_risk_level?.length ?? 0) === 0 ? (
            <EmptyState icon="shieldCheck" title="Belum ada data tingkat risiko." />
          ) : (
            <DistributionBars
              total={data.total_findings}
              onSelect={(label) => navigate(label === "Belum Dinilai" ? "/findings" : `/findings?risk_level=${encodeURIComponent(label)}`)}
              items={(data.per_risk_level ?? []).map((a) => ({
                label: a.label,
                value: a.n,
                color: a.label === "High" ? "bg-red-500" : a.label === "Medium" ? "bg-amber-500" : a.label === "Low" ? "bg-emerald-500" : "bg-slate-500",
              }))}
            />
          )}
        </Panel>

        <Panel title="Tren Penyelesaian (Temuan Closed)">
          {(data.tren_closed?.length ?? 0) === 0 ? (
            <EmptyState icon="check" title="Belum ada temuan yang ditutup (Closed)." />
          ) : (
            <div>
              <div className="relative">
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-dashed border-white/10" />
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-dashed border-white/10" />
              <div className="flex h-44 items-end gap-3 overflow-x-auto pb-1" role="img" aria-label="Jumlah temuan closed per bulan">
                {(data.tren_closed ?? []).map((t) => {
                  const maxN = Math.max(1, ...(data.tren_closed ?? []).map((x) => x.n));
                  return (
                    <button
                      key={t.bulan}
                      type="button"
                      onClick={() => navigate("/findings?status=Closed")}
                      title={`Lihat temuan Closed (${formatBulanSingkat(t.bulan)})`}
                      className="flex h-full min-w-[56px] flex-1 flex-col items-center justify-end gap-2 rounded-lg px-1 py-1 transition-colors hover:bg-white/[0.04]"
                    >
                      <span className="text-sm font-bold tabular-nums text-slate-200">{t.n}</span>
                      <span className="block w-full max-w-[56px] rounded-t-md bg-emerald-400/80" style={{ height: `${Math.max(3, (t.n / maxN) * 100)}%` }} />
                      <span className="text-xs text-slate-400">{formatBulanSingkat(t.bulan)}</span>
                    </button>
                  );
                })}
              </div>
              </div>
              <p className="mt-2 text-xs text-slate-400">Klik batang untuk membuka daftar temuan Closed. Skala maks {Math.max(1, ...(data.tren_closed ?? []).map((t) => t.n))} closed/bulan.</p>
            </div>
          )}
        </Panel>
      </div>

      {/* KINERJA PIC & AKTIVITAS */}
      <Panel title={user.role === "PIC" ? "Kinerja Saya" : "Kinerja PIC Teratas"} action={<CsvButton onClick={() => saveCsv(`per-pic-${todayStamp()}.csv`, ["PIC", "Total Action Plan", "Terverifikasi", "Overdue", "Persentase Terverifikasi (%)"], (data.top_pic ?? []).map((pic) => [pic.nama, pic.total, pic.verified, pic.overdue, pic.total > 0 ? Math.round((pic.verified / pic.total) * 100) : 0]))} />}>
          {(data.top_pic?.length ?? 0) === 0 ? (
            <EmptyState icon="grid" title="Belum ada action plan." />
          ) : (
            <div className="space-y-1">
              {(data.top_pic ?? []).map((p, i) => {
                const pct = p.total > 0 ? Math.round((p.verified / p.total) * 100) : 0;
                return (
                  <button
                    key={p.pic_id}
                    type="button"
                    onClick={() => navigate(`/findings?pic_id=${encodeURIComponent(p.pic_id)}`)}
                    title={`Lihat temuan ${p.nama}`}
                    className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.04]"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-teal-400/30 bg-teal-400/10 text-xs font-bold tabular-nums text-teal-200">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-200">{p.nama}</span>
                      <span className="mt-1 block h-2 overflow-hidden rounded-full bg-white/10">
                        <span className="block h-full rounded-full bg-teal-400 transition-all duration-500" style={{ width: `${pct}%` }} />
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-bold tabular-nums text-white">{p.verified}<span className="text-slate-400">/{p.total}</span></span>
                      <span className="block text-xs text-slate-400">
                        terverifikasi{p.overdue > 0 && <span className="ml-1 font-bold text-red-300">· {p.overdue} overdue</span>}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </Panel>


          </div>
        )}
      </section>
      )}

    </div>
  );
}

/* ---- Sub Components ---- */

function csvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function saveCsv(fileName: string, headers: string[], rows: unknown[][]) {
  const lines = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  // Jangan revoke langsung: sebagian browser membatalkan unduhan bila URL objek dicabut sebelum klik diproses.
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function CsvButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title="Unduh CSV panel ini" className="inline-flex min-h-[44px] items-center px-2 text-xs font-bold text-teal-300 transition-colors hover:text-teal-200 hover:underline">
      CSV
    </button>
  );
}

const todayStamp = () => new Date().toISOString().slice(0, 10);

function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="glass-panel flex flex-col overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-white/[0.06] px-5 py-4">
        <h3 className="text-sm font-bold text-white">{title}</h3>
        {action}
      </div>
      <div className="flex-1 p-5">{children}</div>
    </div>
  );
}

function DistributionBars({
  items,
  total,
  onSelect,
}: {
  items: { label: string; value: number; color: string }[];
  total: number;
  onSelect?: (label: string) => void;
}) {
  return (
    <div className="space-y-1">
      {items.map((item) => {
        const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
        const bar = (
          <>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-slate-200 font-semibold">{item.label}</span>
              <span className="text-slate-300">
                <strong className="text-white">{item.value}</strong>{" "}
                <span className="text-xs opacity-70">({pct}%)</span>
              </span>
            </div>
            <div className="h-2.5 bg-black/40 rounded-full overflow-hidden border border-white/5">
              <div
                className={`h-full ${item.color} rounded-full transition-all duration-1000 ease-out`}
                style={{ width: `${pct}%` }}
              ></div>
            </div>
          </>
        );
        return onSelect ? (
          <button
            key={item.label}
            type="button"
            onClick={() => onSelect(item.label)}
            title={`Lihat temuan: ${item.label}`}
            className="-mx-2 w-[calc(100%+1rem)] rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.04]"
          >
            {bar}
          </button>
        ) : (
          <div key={item.label} className="px-2 py-2">{bar}</div>
        );
      })}
    </div>
  );
}

const MONTHS_ID_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** "2026-11" -> "Nov" untuk label sumbu chart (fallback: teks asli). */
function formatBulanSingkat(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period || "");
  if (!match) return period;
  return MONTHS_ID_SHORT[Number(match[2]) - 1] || period;
}

/**
 * Laporan snapshot cut-off: KPI bulan terakhir, tren % terverifikasi (chart garis SVG),
 * komposisi status per bulan (stacked bar), dan tabel data. Semua bulan/angka bisa
 * diklik untuk membuka daftar temuan sumber data cut-off tersebut (perilaku lama dipertahankan).
 * Chart digambar dari data monthly_cutoff yang sama — tanpa library chart tambahan.
 */
function CutoffReport({
  months,
  onOpen,
}: {
  months: DashboardData["monthly_cutoff"];
  onOpen: (bulan: string, group?: string) => void;
}) {
  const sorted = [...months].sort((a, b) => a.bulan.localeCompare(b.bulan));
  const pctOf = (m: DashboardData["monthly_cutoff"][number]) =>
    m.total > 0 ? Math.round((m.verified / m.total) * 100) : 0;
  const latest = sorted[sorted.length - 1];
  const prev = sorted.length > 1 ? sorted[sorted.length - 2] : null;
  const latestPct = pctOf(latest);
  const delta = prev ? latestPct - pctOf(prev) : null;
  const deltaLabel = !prev
    ? "Bulan pertama dalam snapshot"
    : `${delta !== null && delta > 0 ? "+" : ""}${delta} poin vs ${formatBulan(prev.bulan)}`;
  const maxTotal = Math.max(1, ...sorted.map((m) => m.total));

  // Geometri chart garis (viewBox 720x220)
  const W = 720, H = 220, LEFT = 46, RIGHT = 694, TOP = 20, BASE = 182;
  const xAt = (i: number) =>
    sorted.length === 1 ? (LEFT + RIGHT) / 2 : LEFT + (i * (RIGHT - LEFT)) / (sorted.length - 1);
  const yAt = (p: number) => BASE - (p / 100) * (BASE - TOP);
  const pts = sorted.map((m, i) => ({ m, p: pctOf(m), x: xAt(i), y: yAt(pctOf(m)) }));
  const labelStride = Math.max(1, Math.ceil(sorted.length / 12));
  const summary = `Tren persentase terverifikasi per bulan: ${sorted
    .map((m) => `${formatBulan(m.bulan)} ${pctOf(m)}%`)
    .join(", ")}`;

  const legend = [
    { label: "Terverifikasi", cls: "bg-emerald-400" },
    { label: "Dalam proses", cls: "bg-blue-400" },
    { label: "Sudah follow-up", cls: "bg-teal-400" },
    { label: "Belum follow-up", cls: "bg-amber-400" },
  ];

  return (
    <div className="space-y-7">
      {/* KPI bulan terakhir */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
          <div className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">Bulan Terakhir</div>
          <div className="mt-1 text-[22px] font-bold leading-tight text-white">{formatBulan(latest.bulan)}</div>
          <div className="mt-1 text-xs text-slate-400">dari {sorted.length} bulan snapshot</div>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
          <div className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">Terverifikasi</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-300">{latestPct}%</div>
          <div className="mt-1 text-xs text-slate-400">{deltaLabel}</div>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
          <div className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">Total Action Plan</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-white">{latest.total}</div>
          <div className="mt-1 text-xs text-slate-400">pada bulan terakhir</div>
        </div>
      </div>

      {/* Chart tren */}
      <section aria-label="Tren persentase terverifikasi per bulan">
        <h4 className="text-sm font-bold text-white">Tren % Terverifikasi per Bulan</h4>
        <p className="mt-0.5 text-xs text-slate-400">Semakin tinggi garis, semakin banyak action plan terverifikasi pada snapshot bulan tersebut.</p>
        {/* Mode mobile: batang horizontal sederhana, tanpa scroll menyamping */}
        <div className="mt-3 space-y-1.5 sm:hidden" role="img" aria-label={summary}>
          {pts.map((p) => (
            <div key={p.m.bulan} className="flex items-center gap-3 text-xs">
              <span className="w-10 shrink-0 font-semibold text-slate-300">{formatBulanSingkat(p.m.bulan)}</span>
              <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/10">
                <span className="block h-full rounded-full bg-teal-400" style={{ width: `${p.p}%` }} />
              </span>
              <span className="w-10 shrink-0 text-right tabular-nums text-teal-200">{p.p}%</span>
            </div>
          ))}
        </div>
        <div className="mt-3 hidden overflow-x-auto pb-1 sm:block">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[560px]" role="img" aria-label={summary}>
            <title>{summary}</title>
            {[0, 25, 50, 75, 100].map((g) => {
              const y = yAt(g);
              return (
                <g key={g}>
                  <line x1={LEFT} y1={y} x2={RIGHT} y2={y} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                  <text x={LEFT - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#94A3B8">{g}%</text>
                </g>
              );
            })}
            {pts.length > 1 && (
              <>
                <path
                  d={`M ${pts[0].x} ${BASE} ${pts.map((p) => `L ${p.x} ${p.y}`).join(" ")} L ${pts[pts.length - 1].x} ${BASE} Z`}
                  fill="rgba(45,212,191,0.12)"
                />
                <polyline
                  points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  stroke="#2DD4BF"
                  strokeWidth="3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </>
            )}
            <line x1={LEFT} y1={BASE} x2={RIGHT} y2={BASE} stroke="rgba(255,255,255,0.18)" strokeWidth="1.5" />
            {pts.map((p, i) => (
              <g key={p.m.bulan}>
                <circle cx={p.x} cy={p.y} r="5" fill="#0E1A2B" stroke="#2DD4BF" strokeWidth="2.5" />
                {sorted.length <= 12 && (
                  <text x={p.x} y={Math.max(14, p.y - 12)} textAnchor="middle" fontSize="12" fontWeight="700" fill="#5EEAD4">{p.p}%</text>
                )}
                {i % labelStride === 0 && (
                  <text x={p.x} y={BASE + 24} textAnchor="middle" fontSize="11" fill="#94A3B8">{formatBulanSingkat(p.m.bulan)}</text>
                )}
              </g>
            ))}
          </svg>
        </div>
      </section>

      {/* Stacked bar komposisi */}
      <section aria-label="Komposisi status action plan per bulan" className="hidden sm:block">
        <h4 className="text-sm font-bold text-white">Komposisi Status per Bulan</h4>
        <p className="mt-0.5 text-xs text-slate-400">Tiap batang = total action plan bulan itu. Klik batang untuk membuka daftar sumber data bulan tersebut.</p>
        <div className="mt-3 overflow-x-auto pb-1">
          <div
            className="relative grid min-w-[560px] items-end gap-3"
            style={{ gridTemplateColumns: `repeat(${sorted.length}, minmax(0, 1fr))` }}
          >
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-dashed border-white/15" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-dashed border-white/15" />
            {sorted.map((m) => (
              <button
                key={m.bulan}
                type="button"
                onClick={() => onOpen(m.bulan)}
                title={`Lihat sumber data cut-off ${formatBulan(m.bulan)}`}
                aria-label={`Buka sumber data cut-off ${formatBulan(m.bulan)}`}
                className="group flex flex-col items-center justify-end gap-2 rounded-lg px-1 py-1.5 transition-colors hover:bg-white/[0.04]"
              >
                <span className="text-sm font-bold tabular-nums text-slate-200">{m.total}</span>
                <span className="flex h-44 w-full max-w-[72px] flex-col justify-end overflow-hidden rounded-md bg-white/[0.04]">
                  {[
                    { v: m.not_followed_up, c: "bg-amber-400" },
                    { v: m.followed_up, c: "bg-teal-400" },
                    { v: m.on_progress, c: "bg-blue-400" },
                    { v: m.verified, c: "bg-emerald-400" },
                  ]
                    .filter((s) => s.v > 0)
                    .map((s, idx) => (
                      <span
                        key={idx}
                        className={`${s.c} block w-full border-t-2 border-[#0E1A2B] first:border-t-0`}
                        style={{ height: `${(s.v / maxTotal) * 100}%` }}
                      />
                    ))}
                </span>
                <span className="text-xs text-slate-400 transition-colors group-hover:text-slate-200">{formatBulanSingkat(m.bulan)}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-400">Skala batang: maks {maxTotal} action plan per bulan.</p>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5" aria-label="Legenda komposisi">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5 text-xs text-slate-300">
              <span className={`h-2.5 w-2.5 rounded-full ${l.cls}`} aria-hidden="true" />
              {l.label}
            </li>
          ))}
        </ul>
      </section>

      {/* Tabel data */}
      <section aria-label="Tabel data cut-off">
        <h4 className="text-sm font-bold text-white">Tabel Data Cut-off</h4>
        <div className="mt-3 overflow-x-auto rounded-xl border border-white/[0.06]">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-white/[0.06] bg-white/[0.03]">
              <tr>
                <th scope="col" className="th">Bulan</th>
                <th scope="col" className="th text-right">Total</th>
                <th scope="col" className="th hidden text-right md:table-cell">Sudah Follow-up</th>
                <th scope="col" className="th hidden text-right md:table-cell">Belum Follow-up</th>
                <th scope="col" className="th hidden text-right md:table-cell">Dalam Proses</th>
                <th scope="col" className="th text-right">Terverifikasi</th>
                <th scope="col" className="th text-right">Terverifikasi %</th>
                <th scope="col" className="th hidden text-right md:table-cell" title="Perubahan poin persentase terverifikasi vs bulan sebelumnya secara kronologis">Δ Poin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {sorted.map((m, idx) => ({ m, idx })).reverse().map(({ m, idx }) => {
                const pct = pctOf(m);
                const prevM = idx > 0 ? sorted[idx - 1] : null;
                const deltaPoin = prevM ? pct - pctOf(prevM) : null;
                const numButton = (group: string, value: number, cls: string, label: string) => (
                  <button
                    type="button"
                    onClick={() => onOpen(m.bulan, group || undefined)}
                    title={`Lihat temuan ${label.toLowerCase()} pada cut-off ${formatBulan(m.bulan)}`}
                    className={`inline-flex min-h-[44px] w-full items-center justify-end tabular-nums font-semibold transition-colors hover:text-white ${cls}`}
                  >
                    {value}
                  </button>
                );
                return (
                  <tr key={m.bulan} className="transition-colors hover:bg-white/[0.03]">
                    <td className="p-4">
                      <button
                        type="button"
                        onClick={() => onOpen(m.bulan)}
                        title={`Lihat sumber data cut-off ${formatBulan(m.bulan)}`}
                        className="inline-flex min-h-[44px] items-center font-bold text-teal-300 transition-colors hover:text-teal-200 hover:underline"
                      >
                        {formatBulan(m.bulan)}
                      </button>
                    </td>
                    <td className="p-4 text-right">{numButton("", m.total, "text-white", "Total action plan")}</td>
                    <td className="hidden p-4 text-right md:table-cell">{numButton("followed", m.followed_up, "text-teal-300", "Sudah follow-up")}</td>
                    <td className="hidden p-4 text-right md:table-cell">{numButton("not_followed", m.not_followed_up, "text-amber-300", "Belum follow-up")}</td>
                    <td className="hidden p-4 text-right md:table-cell">{numButton("on_progress", m.on_progress, "text-blue-300", "Dalam proses")}</td>
                    <td className="p-4 text-right">{numButton("verified", m.verified, "text-emerald-300", "Terverifikasi")}</td>
                    <td className="p-4 text-right font-bold tabular-nums text-emerald-300">{pct}%</td>
                    <td className="hidden p-4 text-right tabular-nums md:table-cell">
                      {deltaPoin === null ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <span className={deltaPoin > 0 ? "font-bold text-emerald-300" : deltaPoin < 0 ? "font-bold text-red-300" : "text-slate-400"}>
                          {deltaPoin > 0 ? `+${deltaPoin}` : deltaPoin}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-400">
          Klik bulan, batang, atau angka untuk membuka daftar temuan sumber data snapshot cut-off tersebut.
          Filter mengikuti status action plan <em>saat cut-off</em>, bukan status temuan saat ini.
        </p>
      </section>
    </div>
  );
}

const MONTHS_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

/** "2026-11" -> "November 2026" (fallback: teks asli bila format tak dikenal). */
function formatBulan(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period || "");
  if (!match) return period;
  const month = MONTHS_ID[Number(match[2]) - 1];
  return month ? `${month} ${match[1]}` : period;
}

function SkeletonDashboard() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-36 rounded-2xl bg-white/5 border border-white/10" />
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-36 rounded-2xl bg-white/5 border border-white/10" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {[...Array(2)].map((_, i) => (
          <div key={i} className="h-64 rounded-xl bg-white/5 border border-white/10" />
        ))}
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="glass-panel rounded-xl p-6 text-red-200 border-red-500/30 bg-red-500/10 flex items-center justify-between">
      <div className="flex items-center gap-3">
        <AppIcon name="alert" className="h-6 w-6 shrink-0 text-red-300" />
        <span className="font-semibold">{message}</span>
      </div>
      <button onClick={onRetry} className="btn-danger px-5">
        Coba Lagi
      </button>
    </div>
  );
}
