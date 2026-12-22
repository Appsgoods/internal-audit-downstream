import { FormEvent, useState } from "react";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import type { AuditorProfile } from "../types";

type Props = {
  initial?: AuditorProfile | null;
  onSaved?: (profile: AuditorProfile) => void;
  onCancel?: () => void;
  submitLabel?: string;
  idPrefix?: string;
};

/**
 * Form bersama untuk mengisi/mengubah Profil Auditor (portofolio).
 * Dipakai di halaman Profil Auditor (mode Edit) dan di Admin → Profil Auditor.
 */
export default function AuditorProfileForm({
  initial,
  onSaved,
  onCancel,
  submitLabel = "Simpan Profil Auditor",
  idPrefix = "ap",
}: Props) {
  const [nama, setNama] = useState(initial?.nama || "");
  const [jabatan, setJabatan] = useState(initial?.jabatan || "");
  const [ringkasan, setRingkasan] = useState(initial?.ringkasan || "");
  const [skillsText, setSkillsText] = useState((initial?.skills || []).join("\n"));
  const [pengalamanText, setPengalamanText] = useState((initial?.pengalaman || []).join("\n"));
  const [sertifikasiText, setSertifikasiText] = useState((initial?.sertifikasi || []).join("\n"));
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const toLines = (text: string) => text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const res = await api<{ data: AuditorProfile }>("/api/settings/auditor-profile", {
        method: "PUT",
        body: JSON.stringify({
          nama,
          jabatan,
          ringkasan,
          skills: toLines(skillsText),
          pengalaman: toLines(pengalamanText),
          sertifikasi: toLines(sertifikasiText),
        }),
      });
      notify.success("Profil auditor berhasil disimpan");
      onSaved?.(res.data);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan profil auditor");
    } finally {
      setSaving(false);
    }
  }

  const id = (suffix: string) => `${idPrefix}-${suffix}`;

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor={id("nama")} className="field-label">Nama Auditor</label>
        <input id={id("nama")} className="field" value={nama} maxLength={120} onChange={(e) => setNama(e.target.value)} placeholder="Nama lengkap auditor" />
      </div>
      <div>
        <label htmlFor={id("jabatan")} className="field-label">Jabatan</label>
        <input id={id("jabatan")} className="field" value={jabatan} maxLength={120} onChange={(e) => setJabatan(e.target.value)} placeholder="Contoh: Internal Auditor / Senior Auditor" />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={id("ringkasan")} className="field-label">Ringkasan</label>
        <textarea id={id("ringkasan")} className="field" rows={3} value={ringkasan} maxLength={1000} onChange={(e) => setRingkasan(e.target.value)} placeholder="Satu-dua paragraf tentang fokus dan pengalaman audit (satu baris)" />
      </div>
      <div>
        <label htmlFor={id("skills")} className="field-label">Skill Audit (satu per baris)</label>
        <textarea id={id("skills")} className="field" rows={4} value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder={"Audit operasional\nFraud awareness\nData analytics (Excel)"} />
      </div>
      <div>
        <label htmlFor={id("sertifikasi")} className="field-label">Sertifikasi (satu per baris)</label>
        <textarea id={id("sertifikasi")} className="field" rows={4} value={sertifikasiText} onChange={(e) => setSertifikasiText(e.target.value)} placeholder={"Sertifikasi profesional (kosongkan bila tidak ada)"} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={id("pengalaman")} className="field-label">Pengalaman (satu per baris)</label>
        <textarea id={id("pengalaman")} className="field" rows={4} value={pengalamanText} onChange={(e) => setPengalamanText(e.target.value)} placeholder={"2026 — Audit operasional cabang (contoh)\n2025 — Audit piutang dan persediaan (contoh)"} />
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={saving} className="btn-primary">
          {saving ? "Menyimpan…" : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn-secondary px-4" disabled={saving} onClick={onCancel}>
            Batal
          </button>
        )}
      </div>
    </form>
  );
}
