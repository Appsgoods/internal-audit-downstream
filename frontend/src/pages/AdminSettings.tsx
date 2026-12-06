import { FormEvent, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import type { Role, User } from "../types";

type AdminUser = User & {
  is_active: number;
  approval_status: "pending" | "approved";
  created_at: string;
  assigned_plan_count: number;
};
type MasterPt = { id: string; nama: string };
type ReassignablePlan = {
  id: string;
  finding_id: string;
  tindakan: string;
  target_tanggal: string;
  status: string;
  pic_id: string;
  judul: string;
  pic_nama: string;
  pic_email: string;
};

export default function AdminSettings({ user }: { user: User }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [pts, setPts] = useState<MasterPt[]>([]);
  const [reassignablePlans, setReassignablePlans] = useState<ReassignablePlan[]>([]);
  const [activePics, setActivePics] = useState<User[]>([]);
  const [selectedPlanIds, setSelectedPlanIds] = useState<string[]>([]);
  const [reassignPicId, setReassignPicId] = useState("");
  const [reassigning, setReassigning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<Role | "all">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive" | "pending">("all");

  const [nama, setNama] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("PIC");
  const [departemen, setDepartemen] = useState("");
  const [saving, setSaving] = useState(false);
  const [approvingUserId, setApprovingUserId] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const editFormRef = useRef<HTMLFormElement | null>(null);
  const [editNama, setEditNama] = useState("");
  const [editRole, setEditRole] = useState<Role>("PIC");
  const [editDepartemen, setEditDepartemen] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  async function load(): Promise<boolean> {
    setLoading(true);
    setError(null);
    try {
      const [res, ptResponse, planResponse, picResponse] = await Promise.all([
        api<{ data: AdminUser[] }>("/api/admin/users"),
        api<{ data: MasterPt[] }>("/api/master/pt"),
        api<{ data: ReassignablePlan[] }>("/api/admin/action-plans"),
        api<{ data: User[] }>("/api/findings/pics"),
      ]);
      setUsers(res.data);
      setPts(ptResponse.data);
      setReassignablePlans(planResponse.data);
      setActivePics(picResponse.data);
      setSelectedPlanIds((current) => current.filter((id) => planResponse.data.some((plan) => plan.id === id)));
      setReassignPicId((current) => current || picResponse.data[0]?.id || "");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat");
      return false;
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (editingUser) {
      editFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [editingUser?.id]);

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
      const refreshed = await load();
      setNotice(refreshed
        ? "Pengguna berhasil ditambahkan."
        : "Pengguna berhasil ditambahkan, tetapi daftar gagal diperbarui. Coba muat ulang.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menambah user");
    } finally {
      setSaving(false);
    }
  }

  function startEditing(u: AdminUser) {
    setEditingUser(u);
    setEditNama(u.nama);
    setEditRole(u.role);
    setEditDepartemen(u.departemen ?? "");
    setResetPassword("");
    setError(null);
    setNotice(null);
  }

  function cancelEditing() {
    setEditingUser(null);
    setResetPassword("");
  }

  async function saveUserChanges(e: FormEvent) {
    e.preventDefault();
    if (!editingUser) return;

    const updates: {
      nama?: string;
      role?: Role;
      departemen?: string | null;
      password?: string;
    } = {};
    const trimmedName = editNama.trim();
    const trimmedDepartment = editDepartemen.trim();
    if (trimmedName !== editingUser.nama) updates.nama = trimmedName;
    if (editRole !== editingUser.role) updates.role = editRole;
    if (trimmedDepartment !== (editingUser.departemen ?? "")) {
      updates.departemen = trimmedDepartment || null;
    }
    if (resetPassword) {
      const passwordBytes = new TextEncoder().encode(resetPassword).length;
      if (passwordBytes < 12 || passwordBytes > 72) {
        setError("Password baru harus 12–72 byte.");
        return;
      }
      updates.password = resetPassword;
    }
    if (Object.keys(updates).length === 0) {
      setError("Belum ada perubahan untuk disimpan.");
      return;
    }

    setSavingEdit(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/api/admin/users/${editingUser.id}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });
      cancelEditing();
      const refreshed = await load();
      setNotice(refreshed
        ? "Perubahan pengguna berhasil disimpan."
        : "Perubahan berhasil disimpan, tetapi daftar gagal diperbarui. Coba muat ulang.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memperbarui pengguna");
    } finally {
      setSavingEdit(false);
    }
  }

  async function toggleActive(u: AdminUser) {
    setError(null);
    setNotice(null);
    try {
      await api(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: u.is_active === 1 ? false : true }),
      });
      const refreshed = await load();
      setNotice(refreshed
        ? `Akun ${u.nama} berhasil ${u.is_active === 1 ? "dinonaktifkan" : "diaktifkan"}.`
        : "Status akun berhasil diubah, tetapi daftar gagal diperbarui. Coba muat ulang.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengubah status");
    }
  }

  async function approveRegistration(u: AdminUser) {
    setError(null);
    setNotice(null);
    setApprovingUserId(u.id);
    try {
      await api(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ approve: true }),
      });
      const refreshed = await load();
      setNotice(refreshed
        ? `Pendaftaran ${u.nama} disetujui dan akun sudah aktif.`
        : "Pendaftaran disetujui, tetapi daftar gagal diperbarui. Coba muat ulang.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyetujui pendaftaran");
    } finally {
      setApprovingUserId(null);
    }
  }

  async function deleteUser(u: AdminUser) {
    if (!confirm(`Hapus akun ${u.nama} (${u.email})? Akses akan dicabut dan histori temuan tetap disimpan.`)) return;
    setError(null);
    setNotice(null);
    try {
      await api(`/api/admin/users/${u.id}`, { method: "DELETE" });
      const refreshed = await load();
      setNotice(refreshed
        ? `Akun ${u.nama} berhasil dihapus.`
        : "Akun berhasil dihapus, tetapi daftar gagal diperbarui. Coba muat ulang.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menghapus akun");
    }
  }

  async function deletePt(pt: MasterPt) {
    if (!confirm(`Hapus "${pt.nama}" dari master Nama PT? Nama pada temuan yang sudah ada tidak berubah.`)) return;
    setError(null);
    setNotice(null);
    try {
      await api(`/api/master/pt/${pt.id}`, { method: "DELETE" });
      const refreshed = await load();
      setNotice(refreshed
        ? `"${pt.nama}" berhasil dihapus dari master Nama PT.`
        : "Nama PT berhasil dihapus, tetapi daftar gagal diperbarui. Coba muat ulang.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menghapus Nama PT");
    }
  }

  async function reassignPlans(e: FormEvent) {
    e.preventDefault();
    if (selectedPlanIds.length === 0 || !reassignPicId) return;
    setReassigning(true);
    setError(null);
    setNotice(null);
    try {
      const response = await api<{ message: string }>("/api/admin/action-plans/reassign", {
        method: "POST",
        body: JSON.stringify({ action_plan_ids: selectedPlanIds, pic_id: reassignPicId }),
      });
      setSelectedPlanIds([]);
      const refreshed = await load();
      setNotice(refreshed
        ? response.message
        : `${response.message}, tetapi daftar gagal diperbarui. Coba muat ulang.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengalihkan tindak lanjut");
    } finally {
      setReassigning(false);
    }
  }

  const inputClass = "w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:border-teal-400 focus:outline-none transition-all";
  const filteredUsers = users.filter((u) => {
    const query = userSearch.trim().toLocaleLowerCase();
    const matchesQuery = !query || [u.nama, u.email, u.departemen ?? ""]
      .some((value) => value.toLocaleLowerCase().includes(query));
    const matchesRole = roleFilter === "all" || u.role === roleFilter;
    const matchesStatus = statusFilter === "all" ||
      (statusFilter === "pending"
        ? u.approval_status === "pending"
        : statusFilter === "active"
          ? u.approval_status === "approved" && u.is_active === 1
          : u.approval_status === "approved" && u.is_active !== 1);
    return matchesQuery && matchesRole && matchesStatus;
  });
  const pendingRegistrationCount = users.filter((u) => u.approval_status === "pending").length;

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <h2 className="text-xl font-black text-white tracking-wide">Manajemen Pengguna</h2>
        {pendingRegistrationCount > 0 && (
          <button
            type="button"
            onClick={() => setStatusFilter("pending")}
            className="rounded-xl border border-amber-300/25 bg-amber-300/10 px-4 py-2 text-sm font-semibold text-amber-100 hover:bg-amber-300/15"
          >
            {pendingRegistrationCount} pendaftaran menunggu persetujuan
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="p-4 bg-red-500/10 border border-red-500/30 text-red-200 rounded-xl">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="p-4 bg-emerald-500/10 border border-emerald-500/30 text-emerald-100 rounded-xl">
          {notice}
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
        <div className="p-5 border-b border-white/10 bg-white/5 space-y-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="text-white font-bold">Daftar Pengguna</h3>
            <span className="text-xs text-slate-300">{filteredUsers.length} dari {users.length} pengguna</span>
          </div>
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_12rem_12rem]">
            <label className="sr-only" htmlFor="admin-user-search">Cari pengguna</label>
            <input
              id="admin-user-search"
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Cari nama, email, atau departemen…"
              className={inputClass}
            />
            <label className="sr-only" htmlFor="admin-user-role">Filter role</label>
            <select
              id="admin-user-role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as Role | "all")}
              className={`${inputClass} appearance-none`}
            >
              <option value="all">Semua role</option>
              <option value="Admin">Admin</option>
              <option value="Auditor">Auditor</option>
              <option value="PIC">PIC</option>
            </select>
            <label className="sr-only" htmlFor="admin-user-status">Filter status</label>
            <select
              id="admin-user-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "inactive" | "pending")}
              className={`${inputClass} appearance-none`}
            >
              <option value="all">Semua status</option>
              <option value="pending">Menunggu persetujuan</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>
          </div>
        </div>
        {loading ? (
          <div className="p-10 text-center text-slate-400 font-medium">Memuat data user…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-black/20 border-b border-white/10">
                <tr>
                  <th scope="col" className="p-4 text-xs uppercase tracking-wider text-slate-300 font-bold">Nama / Departemen</th>
                  <th scope="col" className="p-4 text-xs uppercase tracking-wider text-slate-300 font-bold">Email</th>
                  <th scope="col" className="p-4 text-xs uppercase tracking-wider text-slate-300 font-bold">Role</th>
                  <th scope="col" className="p-4 text-xs uppercase tracking-wider text-slate-300 font-bold">Status</th>
                  <th scope="col" className="p-4 text-xs uppercase tracking-wider text-slate-300 font-bold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-white/5 transition-colors">
                    <td className="p-4 text-slate-100 font-medium">
                      <div>{u.nama}</div>
                      <div className="mt-1 text-xs text-slate-300">{u.departemen || "Belum ada departemen"}</div>
                      {u.assigned_plan_count > 0 && (
                        <div className="mt-1 text-xs text-amber-200">
                          {u.assigned_plan_count} tindak lanjut perlu dialihkan
                        </div>
                      )}
                    </td>
                    <td className="p-4 text-slate-300">{u.email}</td>
                    <td className="p-4">
                      <span className="bg-teal-500/20 text-teal-300 border border-teal-500/30 px-2.5 py-1 rounded-full text-[10px] font-bold">
                        {u.role}
                      </span>
                    </td>
                    <td className="p-4">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                        u.approval_status === "pending"
                          ? "bg-amber-500/20 text-amber-200 border-amber-400/30"
                          : u.is_active === 1
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' 
                          : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                      }`}>
                        {u.approval_status === "pending" ? "Menunggu persetujuan" : u.is_active === 1 ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>
                    <td className="p-4 text-right">
                      <div className="flex flex-wrap justify-end gap-x-4 gap-y-2">
                        <button
                          type="button"
                          onClick={() => startEditing(u)}
                          className="font-bold text-xs uppercase tracking-wider text-teal-300 hover:text-teal-100"
                        >
                          Edit
                        </button>
                        {u.approval_status === "pending" ? (
                          <button
                            type="button"
                            onClick={() => void approveRegistration(u)}
                            disabled={approvingUserId === u.id}
                            className="font-bold text-xs uppercase tracking-wider text-emerald-300 hover:text-emerald-100 disabled:opacity-50"
                          >
                            {approvingUserId === u.id ? "Menyetujui…" : "Setujui & aktifkan"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void toggleActive(u)}
                            disabled={u.id === user.id || u.assigned_plan_count > 0}
                            title={u.assigned_plan_count > 0 ? "Alihkan tindak lanjut yang belum diverifikasi terlebih dahulu" : undefined}
                            className={`font-bold text-xs uppercase tracking-wider transition-colors ${
                              u.is_active === 1
                                ? "text-amber-400 hover:text-amber-300 disabled:text-slate-600"
                                : "text-teal-400 hover:text-teal-300"
                            }`}
                          >
                            {u.is_active === 1 ? "Nonaktifkan" : "Aktifkan Akun"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => deleteUser(u)}
                          disabled={u.id === user.id || u.assigned_plan_count > 0}
                          title={u.assigned_plan_count > 0 ? "Alihkan tindak lanjut yang belum diverifikasi terlebih dahulu" : undefined}
                          className="font-bold text-xs uppercase tracking-wider text-red-400 hover:text-red-300 disabled:text-slate-600"
                        >
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-300">
                      {users.length === 0 ? "Belum ada pengguna." : "Tidak ada pengguna yang cocok dengan pencarian atau filter."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <section className="glass-panel overflow-hidden rounded-2xl">
        <div className="border-b border-white/10 bg-white/5 p-5">
          <h3 className="font-bold text-white">Alihkan Tindak Lanjut PIC</h3>
          <p className="mt-1 text-xs text-slate-400">Pilih tugas yang belum diverifikasi, lalu alihkan sekaligus ke PIC aktif. Maksimal 50 tugas per proses.</p>
        </div>
        {reassignablePlans.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-400">Tidak ada tindak lanjut yang perlu dialihkan.</p>
        ) : (
          <form onSubmit={reassignPlans} className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-300">{selectedPlanIds.length} dipilih · menampilkan hingga 200 tugas</span>
              <button
                type="button"
                onClick={() => setSelectedPlanIds(reassignablePlans.slice(0, 50).map((plan) => plan.id))}
                className="text-xs font-semibold text-teal-300 hover:text-teal-100"
              >
                Pilih 50 teratas
              </button>
            </div>
            <div className="max-h-80 divide-y divide-white/5 overflow-y-auto rounded-xl border border-white/10">
              {reassignablePlans.map((plan) => (
                <label key={plan.id} className="flex cursor-pointer items-start gap-3 p-3 hover:bg-white/[0.04]">
                  <input
                    type="checkbox"
                    checked={selectedPlanIds.includes(plan.id)}
                    disabled={!selectedPlanIds.includes(plan.id) && selectedPlanIds.length >= 50}
                    onChange={(event) => setSelectedPlanIds((current) =>
                      event.target.checked
                        ? [...current, plan.id]
                        : current.filter((id) => id !== plan.id)
                    )}
                    className="mt-1 accent-teal-400"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold text-white">{plan.judul}</span>
                    <span className="mt-1 block truncate text-xs text-slate-300">{plan.tindakan}</span>
                    <span className="mt-1 block text-[11px] text-slate-400">
                      PIC saat ini: {plan.pic_nama} · {plan.status} · target {plan.target_tanggal}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <select
                value={reassignPicId}
                onChange={(event) => setReassignPicId(event.target.value)}
                required
                className={`${inputClass} sm:max-w-sm`}
              >
                <option value="">Pilih PIC tujuan</option>
                {activePics.map((pic) => <option key={pic.id} value={pic.id}>{pic.nama} · {pic.email}</option>)}
              </select>
              <button
                type="submit"
                disabled={reassigning || selectedPlanIds.length === 0 || !reassignPicId}
                className="rounded-xl bg-teal-600 px-5 py-3 text-sm font-bold text-white hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {reassigning ? "Mengalihkan…" : `Alihkan ${selectedPlanIds.length || ""} tugas`}
              </button>
            </div>
          </form>
        )}
      </section>

      {editingUser && (
        <form ref={editFormRef} onSubmit={saveUserChanges} className="glass-panel rounded-2xl p-6 space-y-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="text-lg font-bold text-white">Edit Pengguna</h3>
              <p className="mt-1 text-sm text-slate-300">{editingUser.email} · email tidak dapat diubah</p>
            </div>
            <button type="button" onClick={cancelEditing} className="self-start text-sm font-semibold text-slate-200 hover:text-white">
              Batal
            </button>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="edit-user-name" className="mb-1 block text-xs font-bold text-slate-200">Nama Lengkap</label>
              <input id="edit-user-name" required value={editNama} onChange={(e) => setEditNama(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor="edit-user-role" className="mb-1 block text-xs font-bold text-slate-200">Role / Hak Akses</label>
              <select
                id="edit-user-role"
                value={editRole}
                disabled={editingUser.id === user.id || editingUser.assigned_plan_count > 0}
                onChange={(e) => setEditRole(e.target.value as Role)}
                className={`${inputClass} appearance-none disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <option value="PIC">PIC (Auditee)</option>
                <option value="Auditor">Internal Auditor</option>
                <option value="Admin">Administrator</option>
              </select>
              {editingUser.id === user.id && <p className="mt-1 text-xs text-slate-300">Role akun yang sedang digunakan tidak dapat diubah.</p>}
              {editingUser.assigned_plan_count > 0 && <p className="mt-1 text-xs text-amber-200">Alihkan tindak lanjut yang belum diverifikasi sebelum mengganti role.</p>}
            </div>
            <div>
              <label htmlFor="edit-user-department" className="mb-1 block text-xs font-bold text-slate-200">Departemen</label>
              <input id="edit-user-department" value={editDepartemen} onChange={(e) => setEditDepartemen(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor="edit-user-password" className="mb-1 block text-xs font-bold text-slate-200">Password Baru (Opsional)</label>
              <input
                id="edit-user-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="Kosongkan jika tidak ingin mengganti"
                className={inputClass}
              />
              <p className="mt-1 text-xs text-slate-300">Jika diisi, panjangnya harus 12–72 byte.</p>
            </div>
          </div>
          <button
            type="submit"
            disabled={savingEdit}
            className="rounded-xl bg-teal-600 px-5 py-3 font-bold text-white transition-colors hover:bg-teal-500 disabled:cursor-wait disabled:opacity-60"
          >
            {savingEdit ? "Menyimpan…" : "Simpan Perubahan"}
          </button>
        </form>
      )}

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
