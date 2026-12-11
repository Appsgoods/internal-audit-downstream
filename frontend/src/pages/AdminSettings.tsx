import { FormEvent, useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Role, User } from "../types";

type AdminUser = User & { is_active: number; created_at: string };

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
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menambah user");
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
      alert(e instanceof Error ? e.message : "Gagal mengubah status");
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
    setSavingEdit(true);
    setError(null);
    try {
      const body: any = { nama: editNama, email: editEmail, role: editRole, departemen: editDepartemen };
      if (editPassword.trim().length >= 10) body.password = editPassword.trim();
      await api(`/api/admin/users/${u.id}`, { method: "PATCH", body: JSON.stringify(body) });
      setEditingId(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memperbarui user");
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
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={`${inputClass} appearance-none`}>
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
                        <td className="p-4"><input className={inputClass} value={editNama} onChange={(e) => setEditNama(e.target.value)} /></td>
                        <td className="p-4"><input className={inputClass} type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} /></td>
                        <td className="p-4">
                          <select className={inputClass} value={editRole} onChange={(e) => setEditRole(e.target.value as Role)}>
                            <option value="PIC">PIC</option>
                            <option value="Auditor">Auditor</option>
                            <option value="Admin">Admin</option>
                          </select>
                        </td>
                        <td className="p-4 text-slate-400 text-xs">
                          <input className={inputClass} placeholder="Departemen" value={editDepartemen} onChange={(e) => setEditDepartemen(e.target.value)} />
                          <input className={inputClass + " mt-2"} type="password" placeholder="Password baru (opsional, min 10)" value={editPassword} onChange={(e) => setEditPassword(e.target.value)} />
                        </td>
                        <td className="p-4 text-right space-x-2">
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
    </div>
  );
}
