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

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold">Admin Settings</h2>

      {error && <div className="p-3 bg-red-50 text-red-700 rounded">{error}</div>}

      <form
        onSubmit={createUser}
        className="bg-white p-4 rounded shadow grid md:grid-cols-2 gap-3"
      >
        <input
          required
          placeholder="Nama"
          value={nama}
          onChange={(e) => setNama(e.target.value)}
          className="border rounded px-3 py-2"
        />
        <input
          required
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="border rounded px-3 py-2"
        />
        <input
          required
          type="password"
          placeholder="Password (min. 6)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="border rounded px-3 py-2"
        />
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
          className="border rounded px-3 py-2"
        >
          <option value="PIC">PIC</option>
          <option value="Auditor">Auditor</option>
          <option value="Admin">Admin</option>
        </select>
        <input
          placeholder="Departemen (opsional)"
          value={departemen}
          onChange={(e) => setDepartemen(e.target.value)}
          className="border rounded px-3 py-2 md:col-span-2"
        />
        <button
          disabled={saving}
          type="submit"
          className="md:col-span-2 bg-blue-600 hover:bg-blue-700 text-white rounded py-2 disabled:opacity-50"
        >
          {saving ? "Menyimpan…" : "Tambah User"}
        </button>
      </form>

      {loading ? (
        <div className="p-3 text-slate-600">Memuat…</div>
      ) : (
        <div className="bg-white rounded shadow overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-100">
              <tr>
                <th className="text-left p-2">Nama</th>
                <th className="text-left p-2">Email</th>
                <th className="text-left p-2">Role</th>
                <th className="text-left p-2">Status</th>
                <th className="text-left p-2">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t">
                  <td className="p-2">{u.nama}</td>
                  <td className="p-2">{u.email}</td>
                  <td className="p-2">{u.role}</td>
                  <td className="p-2">{u.is_active === 1 ? "Aktif" : "Nonaktif"}</td>
                  <td className="p-2">
                    <button
                      onClick={() => toggleActive(u)}
                      disabled={u.id === user.id}
                      className="text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      {u.is_active === 1 ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
