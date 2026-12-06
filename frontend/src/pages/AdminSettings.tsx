import { FormEvent, useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Role, User } from "../types";

type AdminUser = User & { is_active: number; created_at: string };
type MasterPt = { id: string; nama: string };

export default function AdminSettings({ user }: { user: User }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [pts, setPts] = useState<MasterPt[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [nama, setNama] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("PIC");
  const [departemen, setDepartemen] = useState("");
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [res, ptResponse] = await Promise.all([
        api<{ data: AdminUser[] }>("/api/admin/users"),
        api<{ data: MasterPt[] }>("/api/master/pt"),
      ]);
      setUsers(res.data);
      setPts(ptResponse.data);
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
      setError(e instanceof Error ? e.message : "Gagal mengubah status");
    }
  }

  async function deleteUser(u: AdminUser) {
    if (!confirm(`Hapus akun ${u.nama} (${u.email})? Akses akan dicabut dan histori temuan tetap disimpan.`)) return;
    setError(null);
    try {
      await api(`/api/admin/users/${u.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menghapus akun");
    }
  }

  async function deletePt(pt: MasterPt) {
    if (!confirm(`Hapus "${pt.nama}" dari master Nama PT? Nama pada temuan yang sudah ada tidak berubah.`)) return;
    setError(null);
    try {
      await api(`/api/master/pt/${pt.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menghapus Nama PT");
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
          <input required type="password" minLength={12} placeholder="Minimal 12 karakter" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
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
          <h3 className="text-white font-bold">Daftar Pengguna</h3>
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
                        {u.is_active === 1 ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>
                    <td className="p-4 text-right">
                      <div className="flex justify-end gap-4">
                        <button
                          onClick={() => toggleActive(u)}
                          disabled={u.id === user.id}
                          className={`font-bold text-xs uppercase tracking-wider transition-colors ${
                            u.is_active === 1
                              ? "text-amber-400 hover:text-amber-300 disabled:text-slate-600"
                              : "text-teal-400 hover:text-teal-300"
                          }`}
                        >
                          {u.is_active === 1 ? "Nonaktifkan" : "Aktifkan Akun"}
                        </button>
                        <button
                          onClick={() => deleteUser(u)}
                          disabled={u.id === user.id}
                          className="font-bold text-xs uppercase tracking-wider text-red-400 hover:text-red-300 disabled:text-slate-600"
                        >
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-white/10 bg-white/5">
          <h3 className="text-white font-bold">Master Nama PT</h3>
          <p className="mt-1 text-xs text-slate-400">Menghapus nama hanya menghilangkannya dari pilihan baru; histori temuan tetap utuh.</p>
        </div>
        {loading ? (
          <div className="p-6 text-center text-slate-400">Memuat daftar PT…</div>
        ) : pts.length === 0 ? (
          <div className="p-6 text-center text-slate-400">Belum ada Nama PT.</div>
        ) : (
          <ul className="divide-y divide-white/5">
            {pts.map((pt) => (
              <li key={pt.id} className="flex items-center justify-between gap-4 p-4">
                <span className="text-sm text-slate-200">{pt.nama}</span>
                <button
                  onClick={() => deletePt(pt)}
                  className="font-bold text-xs uppercase tracking-wider text-red-400 hover:text-red-300"
                >
                  Hapus
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
