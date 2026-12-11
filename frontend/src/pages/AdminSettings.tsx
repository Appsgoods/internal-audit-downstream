import { FormEvent, useEffect, useState } from "react";
import { api, apiFetchBlob, apiResponse, saveBlob } from "../lib/api";
import { createZip, createZipFromBlobs, uniqueZipNames } from "../lib/zip";
import { notify } from "../lib/toast";
import type { Role, User } from "../types";
import ConfirmDialog from "../components/ConfirmDialog";

type AdminUser = User & { is_active: number; created_at: string };
type EvidenceRow = {
  id: string;
  file_name: string;
  content_type: string | null;
  size_bytes: number;
  created_at: string;
  finding_id: string;
  action_plan_id: string;
  finding_judul: string;
  nomor: string;
  uploaded_by_nama: string;
};

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export default function AdminSettings({ user }: { user: User }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [nama, setNama] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("PIC");
  const [departemen, setDepartemen] = useState("");
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNama, setEditNama] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState<Role>("PIC");
  const [editDepartemen, setEditDepartemen] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [evidence, setEvidence] = useState<EvidenceRow[]>([]);
  const [evidenceTotals, setEvidenceTotals] = useState<{ count: number; bytes: number }>({ count: 0, bytes: 0 });
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [evidenceBusy, setEvidenceBusy] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<EvidenceRow | null>(null);
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(new Set());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const eligibleIds = evidence.filter((row) => downloadedIds.has(row.id)).map((row) => row.id);
  const allEligibleSelected = eligibleIds.length > 0 && eligibleIds.every((id) => selectedIds.has(id));
  const someEligibleSelected = eligibleIds.some((id) => selectedIds.has(id));

  async function loadEvidence() {
    setEvidenceLoading(true);
    try {
      const res = await api<{ data: EvidenceRow[]; total_count: number; total_bytes: number }>("/api/admin/evidence");
      const rows = res.data || [];
      setEvidence(rows);
      setEvidenceTotals({ count: res.total_count || 0, bytes: res.total_bytes || 0 });
      const present = new Set(rows.map((row) => row.id));
      setSelectedIds((prev) => new Set([...prev].filter((id) => present.has(id) && downloadedIds.has(id))));
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat daftar bukti");
    } finally {
      setEvidenceLoading(false);
    }
  }

  function safeZipName(name: string) {
    return name.replace(/[\\/:*?"<>|\r\n]/g, "_").trim() || "evidence";
  }

  async function downloadBackup() {
    setBackupBusy(true);
    try {
      const now = new Date();
      const stamp = now.toISOString().slice(0, 10);
      const jsonBlob = await apiFetchBlob("/api/admin/backup");
      const jsonText = await jsonBlob.text();

      type EvidenceFileEntry = { id: string; file_name: string; download_url: string };
      const manifestRes = await apiResponse("/api/admin/evidence-files");
      const manifest = await manifestRes.json() as { data?: EvidenceFileEntry[] };
      const files = manifest.data || [];

      const entries: { name: string; blob: Blob; }[] = [];
      const succeeded: string[] = [];
      const failed: { id: string; file_name: string; reason: string }[] = [];
      for (const file of files) {
        try {
          const blob = await apiFetchBlob(file.download_url);
          entries.push({ name: `evidence/${safeZipName(file.file_name)}`, blob });
          succeeded.push(file.id);
        } catch (e) {
          failed.push({ id: file.id, file_name: file.file_name, reason: e instanceof Error ? e.message : "Gagal diunduh" });
        }
      }

      const uniqueEntries = uniqueZipNames(entries);
      const readme = [
        "Backup Internal Audit Downstream (IA-DS)",
        `Dibuat: ${now.toLocaleString("id-ID")}`,
        "",
        `backup-ia-ds-${stamp}.json — snapshot seluruh data inti (tanpa password_hash pengguna).`,
        `evidence/ — ${succeeded.length} file bukti asli hasil upload PIC dari penyimpanan R2.`,
        failed.length ? `Gagal diunduh: ${failed.map((f) => `${f.file_name} (${f.reason})`).join("; ")}` : "Semua file bukti berhasil disertakan.",
        "",
        "Hanya bukti yang berhasil disertakan pada ZIP ini yang dapat dipilih untuk dihapus massal di panel Admin.",
      ].join("\n") + "\n";

      const zip = await createZipFromBlobs([
        ...uniqueEntries,
        { name: `backup-ia-ds-${stamp}.json`, blob: new Blob([jsonText], { type: "application/json" }), modified: now },
        { name: "README.txt", blob: new Blob([readme], { type: "text/plain" }), modified: now },
      ]);
      saveBlob(zip, `backup-ia-ds-${stamp}.zip`);
      setDownloadedIds(new Set(succeeded));
      setSelectedIds(new Set());
      if (failed.length) {
        notify.error(`Backup ZIP terunduh dengan ${failed.length} bukti gagal disertakan. Lihat README.txt untuk detailnya.`);
      } else {
        notify.success(`Backup ZIP berhasil diunduh (${succeeded.length} file bukti disertakan)`);
      }
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengunduh backup");
    } finally {
      setBackupBusy(false);
    }
  }

  function toggleSelectAllDownloaded() {
    setSelectedIds(() => (allEligibleSelected ? new Set<string>() : new Set(eligibleIds)));
  }

  function toggleSelect(id: string) {
    if (!downloadedIds.has(id)) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function confirmBulkDelete() {
    const targets = evidence.filter((row) => selectedIds.has(row.id) && downloadedIds.has(row.id));
    if (!targets.length) return;
    setBulkBusy(true);
    let ok = 0;
    const failedNames: string[] = [];
    try {
      for (const row of targets) {
        try {
          await api(`/api/evidence/${row.id}`, { method: "DELETE" });
          ok += 1;
        } catch {
          failedNames.push(row.file_name);
        }
      }
      if (ok) notify.success(`${ok} bukti yang sudah diunduh berhasil dihapus`);
      if (failedNames.length) notify.error(`${failedNames.length} bukti gagal dihapus: ${failedNames.join(", ")}`);
      setBulkDeleteOpen(false);
      setSelectedIds(new Set());
      await loadEvidence();
    } finally {
      setBulkBusy(false);
    }
  }

  async function confirmDeleteEvidence() {
    if (!deleteTarget) return;
    setEvidenceBusy(deleteTarget.id);
    try {
      await api(`/api/evidence/${deleteTarget.id}`, { method: "DELETE" });
      notify.success("Bukti dihapus dan penyimpanan R2 dibebaskan");
      setDeleteTarget(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(deleteTarget.id);
        return next;
      });
      await loadEvidence();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menghapus bukti");
    } finally {
      setEvidenceBusy(null);
    }
  }

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ data: AdminUser[] }>("/api/admin/users");
      setUsers(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    loadEvidence();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createUser(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api("/api/admin/users", {
        method: "POST",
        body: JSON.stringify({ nama, email, password, role, departemen }),
      });
      setNama("");
      setEmail("");
      setPassword("");
      setDepartemen("");
      setRole("PIC");
      notify.success("Pengguna baru ditambahkan");
      load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal menambah user";
      setError(msg);
      notify.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(u: AdminUser) {
    try {
      await api(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: u.is_active === 1 ? false : true }),
      });
      load();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengubah status");
    }
  }

  function startEdit(u: AdminUser) {
    setEditingId(u.id);
    setEditNama(u.nama || "");
    setEditEmail(u.email || "");
    setEditRole((u.role as Role) || "PIC");
    setEditDepartemen(u.departemen || "");
    setEditPassword("");
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function saveEdit(u: AdminUser) {
    if (editPassword.length > 0 && editPassword.length < 10) {
      const msg = "Password baru minimal 10 karakter";
      setError(msg);
      notify.error(msg);
      return;
    }
    setSavingEdit(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        nama: editNama,
        email: editEmail,
        role: editRole,
        departemen: editDepartemen,
      };
      if (editPassword.length >= 10) body.password = editPassword;
      await api(`/api/admin/users/${u.id}`, { method: "PATCH", body: JSON.stringify(body) });
      setEditingId(null);
      notify.success("Data pengguna diperbarui");
      load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal memperbarui user";
      setError(msg);
      notify.error(msg);
    } finally {
      setSavingEdit(false);
    }
  }

  const inputClass = "w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:border-teal-400 focus:outline-none transition-all";

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <h2 className="text-xl font-black text-white tracking-wide">Manajemen Pengguna</h2>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 text-red-200 rounded-xl">
          {error}
        </div>
      )}

      {/* Form Tambah User (Kaca) */}
      <form onSubmit={createUser} className="glass-panel p-6 rounded-2xl grid md:grid-cols-2 gap-4">
        <div className="md:col-span-2">
          <h3 className="text-white font-bold mb-4">Tambah Pengguna Baru</h3>
        </div>
        
        <div>
          <label className="block text-xs font-bold text-slate-300 mb-1">Nama Lengkap</label>
          <input required placeholder="Nama" value={nama} onChange={(e) => setNama(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-300 mb-1">Email</label>
          <input required type="email" placeholder="email@perusahaan.com" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-300 mb-1">Password Sementara</label>
          <input required type="password" minLength={10} placeholder="Minimal 10 karakter" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-300 mb-1">Role / Hak Akses</label>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={`${inputClass} select-chevron`}>
            <option value="PIC">PIC (Auditee)</option>
            <option value="Auditor">Internal Auditor</option>
            <option value="Admin">Administrator</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs font-bold text-slate-300 mb-1">Departemen (Opsional)</label>
          <input placeholder="Contoh: Produksi, Keuangan" value={departemen} onChange={(e) => setDepartemen(e.target.value)} className={inputClass} />
        </div>
        <button
          disabled={saving}
          type="submit"
          className="md:col-span-2 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-bold rounded-xl py-3 mt-2 transition-all shadow-[0_0_15px_rgba(20,184,166,0.3)] disabled:opacity-50"
        >
          {saving ? "Menyimpan…" : "Tambahkan Pengguna"}
        </button>
      </form>

      {/* Tabel User (Kaca) */}
      <div className="glass-panel rounded-2xl overflow-hidden mt-6">
        <div className="p-5 border-b border-white/10 bg-white/5">
          <h3 className="text-white font-bold">Daftar Pengguna Aktif</h3>
        </div>
        {loading ? (
          <div className="p-10 text-center text-slate-400 font-medium">Memuat data user…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-black/20 border-b border-white/10">
                <tr>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Nama</th>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Email</th>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Role</th>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Status</th>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold text-right">Aksi</th>
                </tr>
              </thead>
                            <tbody className="divide-y divide-white/5">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-white/5 transition-colors">
                    {editingId === u.id ? (
                      <>
                        <td className="p-4 min-w-[160px]"><input className={inputClass} value={editNama} onChange={(e) => setEditNama(e.target.value)} /></td>
                        <td className="p-4 min-w-[200px]"><input className={inputClass} type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} /></td>
                        <td className="p-4 min-w-[130px]">
                          <select className={`${inputClass} select-chevron`} value={editRole} onChange={(e) => setEditRole(e.target.value as Role)}>
                            <option value="PIC">PIC</option>
                            <option value="Auditor">Auditor</option>
                            <option value="Admin">Admin</option>
                          </select>
                        </td>
                        <td className="p-4 min-w-[200px] text-slate-400 text-xs">
                          <input className={inputClass} placeholder="Departemen" value={editDepartemen} onChange={(e) => setEditDepartemen(e.target.value)} />
                          <input className={inputClass + " mt-2"} type="password" placeholder="Password baru (opsional, min 10)" value={editPassword} onChange={(e) => setEditPassword(e.target.value)} />
                        </td>
                        <td className="p-4 text-right whitespace-nowrap space-x-2">
                          <button onClick={() => saveEdit(u)} disabled={savingEdit} className="text-teal-400 hover:text-teal-300 font-bold text-xs uppercase tracking-wider disabled:opacity-50">{savingEdit ? "…" : "Simpan"}</button>
                          <button onClick={cancelEdit} className="text-slate-400 hover:text-slate-200 font-bold text-xs uppercase tracking-wider">Batal</button>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="p-4 text-slate-200 font-medium">{u.nama}</td>
                        <td className="p-4 text-slate-400">{u.email}</td>
                        <td className="p-4">
                          <span className="bg-teal-500/20 text-teal-300 border border-teal-500/30 px-2.5 py-1 rounded-full text-[10px] font-bold">
                            {u.role}
                          </span>
                        </td>
                        <td className="p-4">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                            u.is_active === 1 
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' 
                              : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                          }`}>
                            {u.is_active === 1 ? "Aktif" : "Pending (Belum Disetujui)"}
                          </span>
                        </td>
                        <td className="p-4 text-right space-x-3">
                          <button onClick={() => startEdit(u)} className="text-slate-200 hover:text-white font-bold text-xs uppercase tracking-wider">Edit</button>
                          <button
                            onClick={() => toggleActive(u)}
                            disabled={u.id === user.id}
                            className={`font-bold text-xs uppercase tracking-wider transition-colors ${
                              u.is_active === 1 
                                ? 'text-red-400 hover:text-red-300 disabled:text-slate-600' 
                                : 'text-teal-400 hover:text-teal-300'
                            }`}
                          >
                            {u.is_active === 1 ? "Nonaktifkan" : "Aktifkan Akun"}
                          </button>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Backup & Penyimpanan Bukti */}
      <section className="glass-panel rounded-2xl overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-white/10 bg-white/5 p-5 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-white font-bold">Backup & Penyimpanan Bukti</h3>
            <p className="mt-1 text-xs text-slate-400">Unduh seluruh data (tanpa password) beserta file bukti asli sebagai ZIP, lalu kelola file bukti di penyimpanan R2.</p>
          </div>
          <button
            onClick={downloadBackup}
            disabled={backupBusy}
            className="rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-5 py-2.5 text-sm font-bold text-white transition-all hover:from-teal-500 hover:to-emerald-500 disabled:opacity-50"
          >
            {backupBusy ? "Menyiapkan backup…" : "Unduh Backup ZIP (termasuk bukti)"}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 border-b border-white/10 p-5 sm:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-black/20 p-3">
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Jumlah File Bukti</div>
            <div className="mt-1 text-xl font-black text-white">{evidenceTotals.count}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/20 p-3">
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Total Ukuran R2</div>
            <div className="mt-1 text-xl font-black text-teal-300">{formatBytes(evidenceTotals.bytes)}</div>
          </div>
          <div className="col-span-2 rounded-xl border border-white/10 bg-black/20 p-3 sm:col-span-1">
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Aksi</div>
            <button onClick={loadEvidence} disabled={evidenceLoading} className="mt-1 text-sm font-bold text-teal-300 hover:text-teal-200 disabled:opacity-50">
              {evidenceLoading ? "Memuat…" : "Muat ulang daftar"}
            </button>
          </div>
        </div>

        {evidenceLoading ? (
          <div className="p-10 text-center text-slate-400">Memuat daftar bukti…</div>
        ) : evidence.length === 0 ? (
          <div className="p-10 text-center text-slate-400 italic">Belum ada file bukti yang tersimpan.</div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-black/20 px-5 py-3 text-xs text-slate-400">
              <span>
                {downloadedIds.size === 0
                  ? "Belum ada bukti yang diunduh pada sesi ini. Unduh Backup ZIP terlebih dahulu agar file bukti asli masuk ke ZIP dan dapat dipilih untuk dihapus massal."
                  : `${downloadedIds.size} bukti berhasil masuk ZIP sesi ini • ${selectedIds.size} dipilih untuk dihapus`}
              </span>
              <button
                type="button"
                onClick={() => setBulkDeleteOpen(true)}
                disabled={bulkBusy || selectedIds.size === 0}
                className="ml-auto rounded-lg bg-red-600/80 px-3 py-1.5 font-bold text-white transition-colors hover:bg-red-500 disabled:opacity-40"
              >
                Hapus yang Dipilih ({selectedIds.size})
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-black/20 border-b border-white/10">
                  <tr>
                    <th className="p-4 w-10">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua bukti yang sudah diunduh"
                        checked={allEligibleSelected}
                        ref={(el) => { if (el) el.indeterminate = !allEligibleSelected && someEligibleSelected; }}
                        onChange={toggleSelectAllDownloaded}
                        disabled={eligibleIds.length === 0 || bulkBusy}
                        title={eligibleIds.length === 0 ? "Tidak ada bukti yang sudah diunduh pada sesi ini" : "Pilih semua bukti yang sudah masuk ZIP"}
                      />
                    </th>
                    <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">File</th>
                    <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Temuan</th>
                    <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Ukuran</th>
                    <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Diunggah</th>
                    <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {evidence.map((row) => {
                    const downloaded = downloadedIds.has(row.id);
                    return (
                      <tr key={row.id} className="hover:bg-white/5 transition-colors">
                        <td className="p-4">
                          <input
                            type="checkbox"
                            aria-label={`Pilih ${row.file_name} untuk dihapus`}
                            checked={selectedIds.has(row.id)}
                            onChange={() => toggleSelect(row.id)}
                            disabled={!downloaded || bulkBusy}
                            title={downloaded ? "Bukti sudah masuk ZIP sesi ini" : "Belum masuk ZIP sesi ini — unduh Backup ZIP dulu"}
                          />
                        </td>
                        <td className="p-4 text-slate-200">
                          <div className="max-w-[220px] truncate font-medium" title={row.file_name}>{row.file_name}</div>
                          <div className="text-[10px] text-slate-500">
                            {row.uploaded_by_nama}
                            {downloaded && <span className="ml-2 text-emerald-300">• sudah di ZIP</span>}
                          </div>
                        </td>
                        <td className="p-4 text-slate-400">
                          <div className="font-mono text-[11px] text-teal-300">{row.nomor}</div>
                          <div className="max-w-[220px] truncate text-[11px]" title={row.finding_judul}>{row.finding_judul}</div>
                        </td>
                        <td className="p-4 text-slate-300 whitespace-nowrap">{formatBytes(row.size_bytes)}</td>
                        <td className="p-4 text-slate-400 whitespace-nowrap text-xs">
                          {new Date(row.created_at).toLocaleDateString("id-ID")}
                        </td>
                        <td className="p-4 text-right">
                          <button
                            onClick={() => setDeleteTarget(row)}
                            disabled={evidenceBusy === row.id}
                            className="font-bold text-xs uppercase tracking-wider text-red-400 transition-colors hover:text-red-300 disabled:opacity-50"
                          >
                            {evidenceBusy === row.id ? "…" : "Hapus"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Hapus Bukti Permanen"
        message={deleteTarget ? `Hapus bukti "${deleteTarget.file_name}" secara permanen dari penyimpanan R2?` : ""}
        confirmLabel="Hapus Bukti"
        tone="danger"
        busy={evidenceBusy !== null}
        onCancel={() => { if (!evidenceBusy) setDeleteTarget(null); }}
        onConfirm={confirmDeleteEvidence}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        title="Hapus Bukti Terpilih"
        message={`Hapus ${selectedIds.size} bukti yang sudah berhasil diunduh ke ZIP ini secara permanen dari penyimpanan R2? Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel={`Hapus ${selectedIds.size} Bukti`}
        tone="danger"
        busy={bulkBusy}
        onCancel={() => { if (!bulkBusy) setBulkDeleteOpen(false); }}
        onConfirm={confirmBulkDelete}
      />
    </div>
  );
}
