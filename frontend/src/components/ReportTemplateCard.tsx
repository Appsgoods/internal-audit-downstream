import { FormEvent, useEffect, useState } from "react";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import type { ReportTemplateConfig } from "../lib/reportHtml";

const EMPTY: ReportTemplateConfig = {
  executive: { title: "", opening: "", intro: "", closing_risk: "", closing_main: "", thanks: "" },
  audit: {
    title: "", audit_title_prefix: "",
    labels: {
      no_ar: "", team: "", penanggung_jawab: "", team_leader: "", anggota: "", tanggal: "", periode: "",
      dasar: "", scope: "", scope_header: "", tujuan: "", teknik: "", latar: "", hasil: "", overview: "", sumber_data: "",
    },
    default_scope: [], default_tujuan: [], default_teknik: [],
  },
  finding: { confirmation_prefix: "", faktor_label: "", indikasi_label: "", kriteria_prefix: "", rekomendasi_label: "", action_label: "" },
  signers: [],
};

/**
 * Editor Template Report (Admin): teks baku Executive Summary/Audit Report,
 * default scope/tujuan/teknik, dan slot jabatan penandatangan.
 */
export default function ReportTemplateCard() {
  const [config, setConfig] = useState<ReportTemplateConfig | null>(null);
  const [scopeText, setScopeText] = useState("");
  const [tujuanText, setTujuanText] = useState("");
  const [teknikText, setTeknikText] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<{ data: ReportTemplateConfig }>("/api/report-format/template")
      .then((res) => {
        const data = res.data ?? EMPTY;
        setConfig(data);
        setScopeText((data.audit.default_scope || []).join("\n"));
        setTujuanText((data.audit.default_tujuan || []).join("\n"));
        setTeknikText((data.audit.default_teknik || []).join("\n"));
      })
      .catch((e) => notify.error(e instanceof Error ? e.message : "Gagal memuat template report"));
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!config || saving) return;
    setSaving(true);
    try {
      const payload: ReportTemplateConfig = {
        ...config,
        audit: {
          ...config.audit,
          default_scope: scopeText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
          default_tujuan: tujuanText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
          default_teknik: teknikText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
        },
      };
      const res = await api<{ data: ReportTemplateConfig }>("/api/report-format/template", { method: "PUT", body: JSON.stringify(payload) });
      if (res.data) setConfig(res.data);
      notify.success("Template report disimpan");
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan template report");
    } finally {
      setSaving(false);
    }
  }

  function moveSigner(index: number, delta: -1 | 1) {
    if (!config) return;
    const target = index + delta;
    if (target < 0 || target >= config.signers.length) return;
    const next = [...config.signers];
    [next[index], next[target]] = [next[target], next[index]];
    setConfig({ ...config, signers: next });
  }

  if (!config) {
    return <section className="glass-panel p-5 text-sm text-slate-500">Memuat template report…</section>;
  }

  return (
    <section className="glass-panel p-5 sm:p-6" aria-label="Template report">
      <h3 className="text-lg font-semibold text-slate-900">Template Report</h3>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
        Teks baku Executive Summary &amp; Audit Report. Placeholder yang didukung:
        <code className="mx-1 rounded bg-slate-100 px-1">{"{{area_audit}}"}</code>,
        <code className="mx-1 rounded bg-slate-100 px-1">{"{{periode}}"}</code>,
        <code className="mx-1 rounded bg-slate-100 px-1">{"{{perusahaan}}"}</code>,
        <code className="mx-1 rounded bg-slate-100 px-1">{"{{nomor_laporan}}"}</code>.
        Nama orang, kota, dan tanggal selalu dari data penugasan/branding.
      </p>
      <form onSubmit={save} className="mt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="rt-opening" className="field-label">Paragraf Pembuka Executive Summary</label>
            <textarea id="rt-opening" className="field" rows={3} value={config.executive.opening} onChange={(e) => setConfig({ ...config, executive: { ...config.executive, opening: e.target.value } })} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="rt-intro" className="field-label">Paragraf Sebelum Tabel Ringkasan</label>
            <textarea id="rt-intro" className="field" rows={2} value={config.executive.intro} onChange={(e) => setConfig({ ...config, executive: { ...config.executive, intro: e.target.value } })} />
          </div>
          <div>
            <label htmlFor="rt-closing-risk" className="field-label">Penutup Temuan Risiko Menengah</label>
            <textarea id="rt-closing-risk" className="field" rows={2} value={config.executive.closing_risk} onChange={(e) => setConfig({ ...config, executive: { ...config.executive, closing_risk: e.target.value } })} />
          </div>
          <div>
            <label htmlFor="rt-closing-main" className="field-label">Penutup Utama</label>
            <textarea id="rt-closing-main" className="field" rows={2} value={config.executive.closing_main} onChange={(e) => setConfig({ ...config, executive: { ...config.executive, closing_main: e.target.value } })} />
          </div>
          <div>
            <label htmlFor="rt-thanks" className="field-label">Ucapan Terima Kasih</label>
            <input id="rt-thanks" className="field" value={config.executive.thanks} onChange={(e) => setConfig({ ...config, executive: { ...config.executive, thanks: e.target.value } })} />
          </div>
          <div>
            <label htmlFor="rt-audit-prefix" className="field-label">Awalan Judul Audit</label>
            <input id="rt-audit-prefix" className="field" value={config.audit.audit_title_prefix} onChange={(e) => setConfig({ ...config, audit: { ...config.audit, audit_title_prefix: e.target.value } })} placeholder="GENERAL AUDIT" />
          </div>
          <div>
            <label htmlFor="rt-scope" className="field-label">Scope Default (satu per baris)</label>
            <textarea id="rt-scope" className="field" rows={4} value={scopeText} onChange={(e) => setScopeText(e.target.value)} />
          </div>
          <div>
            <label htmlFor="rt-tujuan" className="field-label">Tujuan Default (satu per baris)</label>
            <textarea id="rt-tujuan" className="field" rows={4} value={tujuanText} onChange={(e) => setTujuanText(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="rt-teknik" className="field-label">Teknik Default (satu per baris)</label>
            <textarea id="rt-teknik" className="field" rows={4} value={teknikText} onChange={(e) => setTeknikText(e.target.value)} />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="field-label">Slot Penandatangan (urutan di lembar tanda tangan)</span>
            <button type="button" className="btn-secondary px-3" onClick={() => setConfig({ ...config, signers: [...config.signers, { jabatan: "" }] })}>
              + Tambah Slot
            </button>
          </div>
          <ol className="space-y-2">
            {config.signers.map((slot, idx) => (
              <li key={idx} className="grid gap-2 rounded-lg border border-slate-200 bg-surface p-2 sm:grid-cols-[40px_minmax(0,1fr)_auto]">
                <span className="flex items-center justify-center text-sm font-bold text-slate-500">{idx + 1}</span>
                <input className="field" aria-label={`Jabatan slot ${idx + 1}`} value={slot.jabatan} maxLength={120} placeholder="Contoh: Team Leader" onChange={(e) => setConfig({ ...config, signers: config.signers.map((s, i) => (i === idx ? { jabatan: e.target.value } : s)) })} />
                <div className="flex items-center gap-1">
                  <button type="button" className="btn-ghost px-2" disabled={idx === 0} onClick={() => moveSigner(idx, -1)} aria-label="Naikkan">↑</button>
                  <button type="button" className="btn-ghost px-2" disabled={idx === config.signers.length - 1} onClick={() => moveSigner(idx, 1)} aria-label="Turunkan">↓</button>
                  <button type="button" className="btn-ghost px-2 text-red-700" onClick={() => setConfig({ ...config, signers: config.signers.filter((_, i) => i !== idx) })}>Hapus</button>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <button type="submit" className="btn-primary px-4" disabled={saving}>
          {saving ? "Menyimpan…" : "Simpan Template Report"}
        </button>
      </form>
    </section>
  );
}
