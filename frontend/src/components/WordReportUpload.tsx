import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import { parseDocxReport, type DocxFinding, type DocxRisk, type ParsedDocxReport } from "../lib/docxReport";
import type { ReportFindingData } from "../lib/reportDraft";
import type { ReportOptions } from "../lib/reportHtml";
import type { User } from "../types";
import { Spinner } from "./icons";

// Upload laporan Word (.docx) yang sudah jadi → parse di browser → preview edit
// → simpan sebagai draft laporan existing. Tidak ada parsing .docx di Worker.

type PicOption = { id: string; nama: string; departemen?: string | null };

const MAX_BYTES = 10 * 1024 * 1024;
const RISK_OPTIONS: DocxRisk[] = ["", "Tinggi", "Menengah", "Rendah"];

function splitLines(value: string): string[] {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function WordReportUpload({ user }: { user: User }) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedDocxReport | null>(null);
  const [findings, setFindings] = useState<DocxFinding[]>([]);
  const [meta, setMeta] = useState<ParsedDocxReport["metadata"] | null>(null);
  const [pics, setPics] = useState<PicOption[]>([]);
  const [pts, setPts] = useState<string[]>([]);
  const [picMap, setPicMap] = useState<Record<string, string>>({});
  const [assignmentId, setAssignmentId] = useState("");
  const [assignments, setAssignments] = useState<Array<{ id: string; nomor_surat: string; judul: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ data: PicOption[] }>("/api/findings/pics").then((r) => setPics(r.data ?? [])).catch(() => setPics([]));
    api<{ data: Array<{ nama: string }> }>("/api/master/items?kind=cabang")
      .then((r) => setPts((r.data ?? []).filter((x) => (x as { is_active?: number }).is_active !== 0).map((x) => x.nama)))
      .catch(() => setPts([]));
    api<{ data: Array<{ id: string; nomor_surat: string; judul: string }> }>("/api/planning/assignments")
      .then((r) => setAssignments(r.data ?? []))
      .catch(() => setAssignments([]));
  }, []);

  async function readFile(candidate: File | null | undefined) {
    if (!candidate || busy) return;
    setError(null);
    setParsed(null);
    if (!/\.docx$/i.test(candidate.name)) { setError("Hanya file .docx yang didukung."); return; }
    if (candidate.size <= 0) { setError("File kosong."); return; }
    if (candidate.size > MAX_BYTES) { setError("Ukuran file melebihi 10 MB."); return; }
    setFile(candidate);
    setBusy(true);
    try {
      const result = await parseDocxReport(new Uint8Array(await candidate.arrayBuffer()), { fileName: candidate.name, fileSize: candidate.size });
      setParsed(result);
      setFindings(result.findings);
      setMeta(result.metadata);
      if (!result.findings.length) notify.info("Tidak ada temuan yang dikenali; Anda masih bisa menambah temuan manual.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "File Word tidak dapat dibaca.");
      setFile(null);
    } finally {
      setBusy(false);
    }
  }

  function patchFinding(id: string, patch: Partial<DocxFinding>) {
    setFindings((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }

  function moveFinding(id: string, dir: -1 | 1) {
    setFindings((prev) => {
      const index = prev.findIndex((f) => f.id === id);
      const target = index + dir;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function addManualFinding() {
    setFindings((prev) => [...prev, {
      id: crypto.randomUUID(), title: "Temuan manual baru", risk: "", riskRaw: "",
      condition: "", cause: "", indication: "", criteria: "", recommendation: "",
      actionPlans: [{ id: crypto.randomUUID(), text: "", picText: "", dueDate: "", dueDateRaw: "" }],
      extraBlocks: [], warnings: ["Temuan ditambah manual."],
    }]);
  }

  function buildPayload() {
    if (!meta) throw new Error("Metadata belum siap");
    const header: ReportOptions = {
      kota: "", tanggal: todayIso(), kepada: "", tembusan: "",
      dari: meta.tim.join(", "), nomor_laporan: meta.nomorLaporan,
      audit_title: [meta.judul, meta.pt, meta.plant].filter(Boolean).join(" — "),
      tanggal_pemeriksaan: meta.tanggalPemeriksaan || todayIso(),
      periode: meta.periode, dasar: meta.dasar, scope: meta.scope, tujuan: meta.tujuan,
      teknik: meta.teknik, latar: meta.latar, overview: "", overview_table: "", sumber_data: "",
    };
    const payloadFindings: ReportFindingData[] = findings.map((finding) => ({
      id: crypto.randomUUID(),
      finding_id: null,
      judul: finding.title,
      indikasi: finding.risk || "Menengah",
      kondisi: finding.condition,
      kriteria: finding.criteria,
      kategori: "",
      faktor: splitLines(finding.cause),
      indikasi_risiko: splitLines(finding.indication),
      rekomendasi: splitLines(finding.recommendation),
      konfirmasi_nama: "", konfirmasi_jabatan: "", konfirmasi_isi: "",
      sub_temuan: finding.extraBlocks.map((block, index) => block.type === "table"
        ? { judul: `Tabel data ${index + 1}`, isi: block.rows.map((row) => row.join(" | ")).join("\n") }
        : { judul: `Catatan ${index + 1}`, isi: block.text }),
      data_table: { headers: [], rows: [] },
      sumber_data: "", sumber_foto: "", foto: [],
      action_plans: finding.actionPlans.map((plan) => ({
        id: crypto.randomUUID(), text: plan.text, pic_id: picMap[plan.id] ?? null,
        pic_jabatan: plan.picText, due_date: plan.dueDate, created_action_plan_id: null,
      })),
    }));
    return { header, findings: payloadFindings };
  }

  async function saveDraft() {
    if (!file || !parsed || saving) return;
    if (!meta?.nomorLaporan.trim()) { notify.error("Nomor laporan wajib diisi."); return; }
    if (!findings.length) { notify.error("Minimal satu temuan diperlukan."); return; }
    const emptyRisk = findings.filter((f) => !f.risk).length;
    if (emptyRisk > 0) { notify.error(`Pilih risiko untuk ${emptyRisk} temuan sebelum menyimpan.`); return; }
    const unmapped = findings.flatMap((f) => f.actionPlans.filter((plan) => !picMap[plan.id] && plan.text.trim())).length;
    if (unmapped > 0) {
      const ok = window.confirm(`${unmapped} action plan belum dipetakan ke PIC sistem. Lanjut simpan sebagai draft?`);
      if (!ok) return;
    }
    setSaving(true);
    try {
      const payload = buildPayload();
      const formData = new FormData();
      formData.append("file", file);
      formData.append("payload", JSON.stringify({ ...payload, warnings: parsed.warnings, parser_version: parsed.parserVersion }));
      if (assignmentId) formData.append("assignment_id", assignmentId);
      const token = localStorage.getItem("ia_ds_token");
      const res = await fetch(`${(import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "")}/api/report-import/drafts`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const body = await res.json().catch(() => ({} as { message?: string; id?: string }));
      if (!res.ok) throw new Error(body?.message || `Gagal menyimpan (${res.status})`);
      notify.success("Draft laporan Word tersimpan");
      navigate(`/laporan/${body.id}`);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan draft");
    } finally {
      setSaving(false);
    }
  }

  const riskCounts = findings.reduce<Record<string, number>>((acc, f) => {
    const key = f.risk || "Belum dipilih";
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300">Upload Word</p>
            <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">Laporan Audit dari .docx</h2>
            <p className="mt-1 max-w-3xl text-sm text-slate-500 dark:text-slate-400">
              Pilih file .docx yang sudah jadi (maks 10 MB). Isi dibaca di browser, ditampilkan untuk diedit, lalu disimpan sebagai draft laporan.
            </p>
          </div>
          <button type="button" className="btn-primary px-4" disabled={!parsed || saving} onClick={() => void saveDraft()}>
            {saving ? "Menyimpan…" : "Simpan sebagai Draft"}
          </button>
        </div>

        <div
          className="mt-4 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/60 p-6 text-center dark:border-white/20 dark:bg-white/[0.03]"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); void readFile(e.dataTransfer.files?.[0]); }}
        >
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Tarik & lepas file .docx di sini</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">atau</p>
          <input
            ref={inputRef}
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="sr-only"
            id="word-upload-input"
            onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ""; void readFile(f); }}
          />
          <label htmlFor="word-upload-input" className="btn-secondary mt-2 inline-flex cursor-pointer px-4">Pilih File Word</label>
          {file && <p className="mt-2 text-xs font-semibold text-slate-600 dark:text-slate-300">{file.name} · {(file.size / 1024).toFixed(0)} KB</p>}
          {busy && <p className="mt-2 flex items-center justify-center gap-2 text-sm text-slate-600 dark:text-slate-300"><Spinner className="h-4 w-4 text-teal-700" />Membaca file…</p>}
          {error && <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">{error}</p>}
        </div>
      </section>

      {parsed && meta && (
        <>
          <section className="glass-panel p-5" aria-label="Metadata laporan">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Metadata Laporan</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="word-assignment" className="field-label">Penugasan (opsional)</label>
                <select id="word-assignment" className="field select-chevron" value={assignmentId} onChange={(e) => setAssignmentId(e.target.value)}>
                  <option value="">— Tanpa penugasan —</option>
                  {assignments.map((a) => <option key={a.id} value={a.id}>{a.nomor_surat} — {a.judul}</option>)}
                </select>
              </div>
              {([
                ["nomorLaporan", "Nomor Laporan / No. AR"], ["judul", "Judul Laporan"], ["pt", "PT (saran)"],
                ["plant", "Plant / Unit (saran)"], ["periode", "Periode"],
              ] as const).map(([key, label]) => (
                <div key={key}>
                  <label htmlFor={`word-meta-${key}`} className="field-label">{label}</label>
                  <input id={`word-meta-${key}`} className="field" list={key === "pt" ? "word-pt-options" : undefined} value={String(meta[key] ?? "")} onChange={(e) => setMeta({ ...meta, [key]: e.target.value })} />
                  {key === "pt" && <datalist id="word-pt-options">{pts.map((pt) => <option key={pt} value={pt} />)}</datalist>}
                </div>
              ))}
              <div>
                <label htmlFor="word-meta-tanggal" className="field-label">Tanggal Pemeriksaan</label>
                <input id="word-meta-tanggal" type="date" className="field" value={meta.tanggalPemeriksaan} onChange={(e) => setMeta({ ...meta, tanggalPemeriksaan: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="word-meta-tim" className="field-label">Tim Pemeriksa (pisah koma)</label>
                <input id="word-meta-tim" className="field" value={meta.tim.join(", ")} onChange={(e) => setMeta({ ...meta, tim: e.target.value.split(",").map((n) => n.trim()).filter(Boolean) })} />
              </div>
              {(["dasar", "scope", "tujuan", "teknik", "latar"] as const).map((key) => (
                <div key={key} className="sm:col-span-2">
                  <label htmlFor={`word-meta-${key}`} className="field-label">{key === "scope" ? "Scope" : key.charAt(0).toUpperCase() + key.slice(1)}</label>
                  <textarea id={`word-meta-${key}`} className="field" rows={2} value={String(meta[key] ?? "")} onChange={(e) => setMeta({ ...meta, [key]: e.target.value })} />
                </div>
              ))}
            </div>
          </section>

          <section className="glass-panel p-5" aria-label="Pratinjau temuan hasil upload">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Pratinjau Temuan ({findings.length})</h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {Object.entries(riskCounts).map(([risk, n]) => `${risk}: ${n}`).join(" · ")} · {findings.reduce((n, f) => n + f.actionPlans.length, 0)} action plan
                </p>
              </div>
              <button type="button" className="btn-secondary px-3" onClick={addManualFinding}>+ Temuan Manual</button>
            </div>

            {parsed.warnings.length > 0 && (
              <details className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-500/40 dark:bg-amber-500/10">
                <summary className="cursor-pointer text-sm font-bold text-amber-900 dark:text-amber-200">Warning parse ({parsed.warnings.length})</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-900 dark:text-amber-200">
                  {parsed.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              </details>
            )}

            <div className="mt-3 space-y-3">
              {findings.map((finding, index) => (
                <details key={finding.id} className="rounded-xl border border-slate-900/10 p-3 dark:border-white/[0.1]">
                  <summary className="cursor-pointer text-sm font-bold text-slate-800 dark:text-slate-100">
                    {index + 1}. {finding.title} {finding.risk ? `(${finding.risk})` : "(risiko belum dipilih)"}
                  </summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="field-label" htmlFor={`wf-title-${finding.id}`}>Judul</label>
                      <input id={`wf-title-${finding.id}`} className="field" value={finding.title} onChange={(e) => patchFinding(finding.id, { title: e.target.value })} />
                    </div>
                    <div>
                      <label className="field-label" htmlFor={`wf-risk-${finding.id}`}>Risiko</label>
                      <select id={`wf-risk-${finding.id}`} className="field select-chevron" value={finding.risk} onChange={(e) => patchFinding(finding.id, { risk: e.target.value as DocxRisk })}>
                        {RISK_OPTIONS.map((risk) => <option key={risk} value={risk}>{risk || "— Pilih risiko (wajib sebelum final) —"}</option>)}
                      </select>
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <button type="button" className="btn-secondary px-2" disabled={index === 0} onClick={() => moveFinding(finding.id, -1)} aria-label="Naikkan temuan">↑</button>
                      <button type="button" className="btn-secondary px-2" disabled={index === findings.length - 1} onClick={() => moveFinding(finding.id, 1)} aria-label="Turunkan temuan">↓</button>
                      <button type="button" className="btn-danger px-3" onClick={() => setFindings((prev) => prev.filter((f) => f.id !== finding.id))}>Hapus Temuan</button>
                    </div>
                    {([
                      ["condition", "Uraian / Kondisi"], ["cause", "Faktor Penyebab"], ["indication", "Indikasi Risiko"],
                      ["criteria", "Kriteria / Kondisi Ideal"], ["recommendation", "Rekomendasi"],
                    ] as const).map(([key, label]) => (
                      <div key={key} className="sm:col-span-2">
                        <label className="field-label" htmlFor={`wf-${key}-${finding.id}`}>{label}</label>
                        <textarea id={`wf-${key}-${finding.id}`} className="field" rows={2} value={finding[key]} onChange={(e) => patchFinding(finding.id, { [key]: e.target.value } as Partial<DocxFinding>)} />
                      </div>
                    ))}
                  </div>

                  {finding.extraBlocks.length > 0 && (
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{finding.extraBlocks.length} tabel/catatan tambahan dipertahankan pada draft.</p>
                  )}
                  <div className="mt-3 rounded-xl border border-teal-700/20 bg-teal-50/40 p-3 dark:border-teal-500/30 dark:bg-teal-500/10">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Action Plan ({finding.actionPlans.length})</p>
                      <button type="button" className="btn-secondary px-2" onClick={() => patchFinding(finding.id, { actionPlans: [...finding.actionPlans, { id: crypto.randomUUID(), text: "", picText: "", dueDate: "", dueDateRaw: "" }] })}>+ Plan</button>
                    </div>
                    <ul className="mt-2 space-y-2">
                      {finding.actionPlans.map((plan) => (
                        <li key={plan.id} className="grid gap-2 rounded-lg bg-white/70 p-2 dark:bg-white/[0.05] sm:grid-cols-[minmax(0,1fr)_180px_150px_auto]">
                          <input aria-label="Uraian action plan" className="field" value={plan.text} onChange={(e) => patchFinding(finding.id, { actionPlans: finding.actionPlans.map((p) => p.id === plan.id ? { ...p, text: e.target.value } : p) })} />
                          <div>
                            <select aria-label="PIC sistem" className="field select-chevron" value={picMap[plan.id] ?? ""} onChange={(e) => setPicMap((prev) => ({ ...prev, [plan.id]: e.target.value }))}>
                              <option value="">{plan.picText ? `PIC Word: ${plan.picText}` : "Pilih PIC…"}</option>
                              {pics.map((pic) => <option key={pic.id} value={pic.id}>{pic.nama}</option>)}
                            </select>
                          </div>
                          <input aria-label="Due date" type="date" className="field" value={plan.dueDate} onChange={(e) => patchFinding(finding.id, { actionPlans: finding.actionPlans.map((p) => p.id === plan.id ? { ...p, dueDate: e.target.value } : p) })} />
                          <button type="button" className="btn-secondary px-2 text-red-700" aria-label="Hapus action plan" onClick={() => patchFinding(finding.id, { actionPlans: finding.actionPlans.filter((p) => p.id !== plan.id) })}>×</button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </details>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
