import { FormEvent, useEffect, useState } from "react";
import { api, apiUpload, saveBlob } from "../lib/api";
import { useBranding } from "../lib/branding";
import { notify } from "../lib/toast";
import type { AuditorProfile } from "../types";
import ConfirmDialog from "./ConfirmDialog";

/** Kartu-kartu portabel Langkah 1: profil auditor, mode demo, import PIC, reset data. */

export function AuditorProfileCard() {
  const [nama, setNama] = useState("");
  const [jabatan, setJabatan] = useState("");
  const [ringkasan, setRingkasan] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [pengalamanText, setPengalamanText] = useState("");
  const [sertifikasiText, setSertifikasiText] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<{ data: AuditorProfile }>("/api/settings/auditor-profile")
      .then((res) => {
        const d = res.data;
        if (!d) return;
        setNama(d.nama || "");
        setJabatan(d.jabatan || "");
        setRingkasan(d.ringkasan || "");
        setSkillsText((d.skills || []).join("\n"));
        setPengalamanText((d.pengalaman || []).join("\n"));
        setSertifikasiText((d.sertifikasi || []).join("\n"));
      })
      .catch(() => undefined);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const toLines = (text: string) => text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      await api("/api/settings/auditor-profile", {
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
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan profil auditor");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="glass-panel rounded-xl p-5" aria-label="Profil auditor">
      <h3 className="text-slate-900 font-bold">Profil Auditor (Portofolio)</h3>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
        Nama, jabatan, skill, dan pengalaman pemilik aplikasi — ditampilkan di halaman Profil Auditor saat demo/interview.
        Kosongkan bila tidak ingin menampilkannya.
      </p>
      <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ap-nama" className="field-label">Nama Auditor</label>
          <input id="ap-nama" className="field" value={nama} maxLength={120} onChange={(e) => setNama(e.target.value)} placeholder="Nama lengkap auditor" />
        </div>
        <div>
          <label htmlFor="ap-jabatan" className="field-label">Jabatan</label>
          <input id="ap-jabatan" className="field" value={jabatan} maxLength={120} onChange={(e) => setJabatan(e.target.value)} placeholder="Contoh: Internal Auditor / Senior Auditor" />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="ap-ringkasan" className="field-label">Ringkasan</label>
          <textarea id="ap-ringkasan" className="field" rows={3} value={ringkasan} maxLength={1000} onChange={(e) => setRingkasan(e.target.value)} placeholder="Satu-dua paragraf tentang fokus dan pengalaman audit (satu baris)" />
        </div>
        <div>
          <label htmlFor="ap-skills" className="field-label">Skill Audit (satu per baris)</label>
          <textarea id="ap-skills" className="field" rows={4} value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder={"Audit operasional\nFraud awareness\nData analytics (Excel)"} />
        </div>
        <div>
          <label htmlFor="ap-sertifikasi" className="field-label">Sertifikasi (satu per baris)</label>
          <textarea id="ap-sertifikasi" className="field" rows={4} value={sertifikasiText} onChange={(e) => setSertifikasiText(e.target.value)} placeholder={"Sertifikasi profesional (kosongkan bila tidak ada)"} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="ap-pengalaman" className="field-label">Pengalaman (satu per baris)</label>
          <textarea id="ap-pengalaman" className="field" rows={4} value={pengalamanText} onChange={(e) => setPengalamanText(e.target.value)} placeholder={"2026 — Audit operasional cabang (contoh)\n2025 — Audit piutang dan persediaan (contoh)"} />
        </div>
        <button type="submit" disabled={saving} className="btn-primary sm:col-span-2">
          {saving ? "Menyimpan…" : "Simpan Profil Auditor"}
        </button>
      </form>
    </section>
  );
}

type DemoCredentials = {
  pic: { email: string; password: string };
  auditor: { email: string; password: string };
};

export function DemoModeCard() {
  const { branding, reloadBranding } = useBranding();
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [credentials, setCredentials] = useState<DemoCredentials | null>(null);

  async function activate() {
    setBusy(true);
    try {
      const res = await api<{ data: { findings_created: number; credentials: DemoCredentials }; message?: string }>(
        "/api/admin/demo/activate",
        { method: "POST", body: JSON.stringify({}) }
      );
      setCredentials(res.data?.credentials ?? null);
      notify.success(res.message || "Mode demo aktif");
      await reloadBranding();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal mengaktifkan mode demo");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api<{ message?: string }>("/api/admin/demo", {
        method: "DELETE",
        body: JSON.stringify({ confirm: "HAPUS DEMO" }),
      });
      notify.success(res.message || "Data demo dihapus");
      setCredentials(null);
      setConfirmOpen(false);
      await reloadBranding();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menghapus data demo");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="glass-panel rounded-xl p-5" aria-label="Mode demo portofolio">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-slate-900 font-bold">Mode Demo Portofolio</h3>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-500">
            Data contoh fiktif untuk demo interview — terpisah dari data asli, ditandai jelas, dan bisa dihapus sekali klik.
            Saat aktif, halaman login menampilkan tanda Mode Demo.
          </p>
        </div>
        <span className={`rounded-full border px-3 py-1 text-xs font-bold ${branding.demo_active ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-300 bg-slate-100 text-slate-600"}`}>
          {branding.demo_active ? "Demo aktif" : "Demo nonaktif"}
        </span>
      </div>

      {credentials && (
        <div role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
          <p className="font-bold">Kredensial demo (hanya tampil sekali — salin sekarang):</p>
          <p className="mt-1 font-mono text-xs">PIC Demo: {credentials.pic.email} / {credentials.pic.password}</p>
          <p className="font-mono text-xs">Auditor Demo: {credentials.auditor.email} / {credentials.auditor.password}</p>
          <p className="mt-1 text-xs">Akun demo juga bisa diatur ulang lewat tombol Tautan Reset pada daftar pengguna.</p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn-primary px-4" disabled={busy || branding.demo_active} onClick={() => void activate()}>
          {busy ? "Memproses…" : "Aktifkan Mode Demo"}
        </button>
        <button type="button" className="btn-secondary px-4 text-red-700 hover:text-red-800" disabled={busy || !branding.demo_active} onClick={() => setConfirmOpen(true)}>
          Hapus Semua Data Demo
        </button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Hapus Data Demo"
        message="Seluruh temuan fiktif mode demo beserta akun demo (PIC Demo & Auditor Demo) akan dihapus permanen. Data asli tidak ikut terhapus. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Ya, Hapus Demo"
        tone="danger"
        busy={busy}
        onCancel={() => { if (!busy) setConfirmOpen(false); }}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}

export function PicImportCard({ onImported }: { onImported?: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  function downloadTemplate() {
    const csv = "nama,email,departemen\nContoh PIC,contoh@perusahaan.com,Operasional\n";
    saveBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "template-import-pic.csv");
  }

  async function doImport() {
    if (!file || busy) return;
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiUpload<{ message?: string }>("/api/admin/users/import-pic", formData);
      notify.success(res.message || "Import PIC selesai");
      setFile(null);
      onImported?.();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal mengimpor PIC dari CSV");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="glass-panel rounded-xl p-5" aria-label="Import PIC dari CSV">
      <h3 className="text-slate-900 font-bold">Import PIC dari CSV</h3>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
        Kolom: nama, email, departemen. Akun dibuat sebagai PIC **nonaktif** — aktifkan dari daftar pengguna lalu bagikan
        Tautan Reset agar PIC mengatur password sendiri.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] flex-1">
          <label htmlFor="pic-import-file" className="field-label">Berkas CSV PIC</label>
          <input
            id="pic-import-file"
            type="file"
            accept=".csv,text/csv"
            className="field"
            onChange={(e) => {
              const picked = e.target.files?.[0] || null;
              e.target.value = "";
              setFile(picked);
            }}
          />
          {file && <p className="mt-1 text-xs font-semibold text-slate-600">Terpilih: {file.name}</p>}
        </div>
        <button type="button" className="btn-secondary px-4" onClick={downloadTemplate}>
          Unduh Template CSV
        </button>
        <button type="button" className="btn-primary px-4" disabled={!file || busy} onClick={() => void doImport()}>
          {busy ? "Mengimpor…" : "Import PIC"}
        </button>
      </div>
    </section>
  );
}

export function RestoreBackupCard() {
  const { reloadBranding } = useBranding();
  const [file, setFile] = useState<File | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function doRestore() {
    if (!file || busy) return;
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("confirm", "RESTORE");
      const res = await apiUpload<{ message?: string }>("/api/admin/restore", formData);
      notify.success(res.message || "Restore backup selesai");
      setFile(null);
      setConfirmText("");
      setConfirmOpen(false);
      await reloadBranding();
      window.setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal merestore backup");
      setBusy(false);
    }
  }

  return (
    <section className="glass-panel rounded-xl p-5" aria-label="Restore backup">
      <h3 className="text-slate-900 font-bold">Restore Backup JSON</h3>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
        Pulihkan data dari berkas backup JSON yang diunduh dari panel Backup &amp; Penyimpanan Bukti.
        Akun pengguna tidak akan ditimpa (kata sandi tidak ada di backup); data audit, master, template,
        dan pengaturan diganti dengan isi backup. Objek bukti di R2 tidak ikut — restore paling aman pada deployment yang sama.
        Unduh backup terbaru sebelum restore.
      </p>
      <label htmlFor="restore-file" className="field-label mt-4">Berkas Backup JSON</label>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] flex-1">
          <input
            id="restore-file"
            type="file"
            accept=".json,application/json"
            className="field"
            onChange={(e) => {
              const picked = e.target.files?.[0] || null;
              e.target.value = "";
              setFile(picked);
            }}
          />
          {file && <p className="mt-1 text-xs font-semibold text-slate-600">Terpilih: {file.name}</p>}
        </div>
        <div className="min-w-[180px]">
          <label htmlFor="restore-confirm" className="field-label">Ketik <strong>RESTORE</strong></label>
          <input id="restore-confirm" className="field" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="RESTORE" autoComplete="off" />
        </div>
        <button
          type="button"
          className="btn-danger px-4"
          disabled={!file || confirmText.trim() !== "RESTORE" || busy}
          onClick={() => setConfirmOpen(true)}
        >
          Restore Backup…
        </button>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        title="Restore Backup?"
        message="Data audit, master, template, dan pengaturan saat ini akan diganti dengan isi berkas backup. Akun pengguna tetap. Tindakan ini tidak dapat dibatalkan — unduh backup terbaru terlebih dahulu bila perlu."
        confirmLabel="Ya, Restore"
        tone="danger"
        busy={busy}
        onCancel={() => { if (!busy) setConfirmOpen(false); }}
        onConfirm={() => void doRestore()}
      />
    </section>
  );
}

export function ResetDataCard() {
  const { reloadBranding } = useBranding();
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function doReset() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api<{ message?: string }>("/api/admin/reset-company-data", {
        method: "POST",
        body: JSON.stringify({ confirm: "RESET" }),
      });
      notify.success(res.message || "Reset data perusahaan selesai");
      setConfirmText("");
      setConfirmOpen(false);
      await reloadBranding();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal mereset data perusahaan");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-red-200 bg-red-500/[0.04] p-5" aria-label="Reset data perusahaan">
      <h3 className="font-bold text-red-700">Reset Data Perusahaan</h3>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">
        Hapus **seluruh** temuan, action plan, bukti, komentar, dan notifikasi untuk siap dipakai di perusahaan berikutnya.
        Pengguna, master data, template, branding, dan pengaturan **tidak** ikut terhapus. Unduh backup ZIP terlebih dahulu.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[220px]">
          <label htmlFor="reset-confirm-text" className="field-label">
            Ketik <strong className="text-red-700">RESET</strong> untuk konfirmasi
          </label>
          <input id="reset-confirm-text" className="field" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="RESET" autoComplete="off" />
        </div>
        <button
          type="button"
          className="btn-danger px-4"
          disabled={confirmText.trim() !== "RESET" || busy}
          onClick={() => setConfirmOpen(true)}
        >
          Reset Semua Data Audit…
        </button>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        title="Reset Data Perusahaan?"
        message="Seluruh temuan, action plan, bukti (termasuk berkas di R2), komentar, dan notifikasi audit akan dihapus permanen. Pengguna, master data, dan pengaturan dipertahankan. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Ya, Reset"
        tone="danger"
        busy={busy}
        onCancel={() => { if (!busy) setConfirmOpen(false); }}
        onConfirm={() => void doReset()}
      />
    </section>
  );
}
