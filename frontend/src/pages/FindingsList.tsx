import { FormEvent, useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Finding, User } from "../types";

type ListResponse = {
  data: Finding[];
  page: number;
  limit: number;
  total: number;
  total_pages: number;
};

type PIC = { id: string; nama: string; departemen?: string | null };

export default function FindingsList({ user }: { user: User }) {
  const canCreate = user.role === "Admin" || user.role === "Auditor";

  import { useSearchParams } from "react-router-dom";

  const [searchParams] = useSearchParams();
  const initialStatus = searchParams.get("status") || "";
  const [status, setStatus] = useState(initialStatus);
  const [items, setItems] = useState<Finding[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [prioritas, setPrioritas] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      if (prioritas) params.set("prioritas", prioritas);
      const res = await api<ListResponse>(`/api/findings?${params.toString()}`);
      setItems(res.data);
      setTotalPages(res.total_pages || 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, status, prioritas]);

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    load();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
        <h2 className="text-xl font-semibold">Daftar Temuan</h2>
        {canCreate && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="bg-blue-600 hover:bg-blue-700 text-white rounded px-3 py-2"
          >
            {showForm ? "Tutup Form" : "+ Tambah Temuan"}
          </button>
        )}
      </div>

      {showForm && canCreate && (
        <CreateFindingForm
          onCreated={() => {
            setShowForm(false);
            setPage(1);
            load();
          }}
        />
      )}

      <form
        onSubmit={handleSearch}
        className="bg-white p-3 rounded shadow grid md:grid-cols-4 gap-2"
      >
        <input
          placeholder="Cari judul…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="border rounded px-3 py-2"
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="border rounded px-3 py-2"
        >
          <option value="">Semua status</option>
          <option>Open</option>
          <option>In Progress</option>
          <option>Menunggu Verifikasi</option>
          <option>Perlu Perbaikan</option>
          <option>Closed</option>
        </select>
        <select
          value={prioritas}
          onChange={(e) => {
            setPrioritas(e.target.value);
            setPage(1);
          }}
          className="border rounded px-3 py-2"
        >
          <option value="">Semua prioritas</option>
          <option>Tinggi</option>
          <option>Sedang</option>
          <option>Rendah</option>
        </select>
        <button type="submit" className="bg-slate-800 text-white rounded px-3 py-2">
          Cari
        </button>
      </form>

      {error && (
        <div className="p-3 bg-red-50 text-red-700 rounded">
          {error}
          <button onClick={load} className="ml-3 underline">
            Coba lagi
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-4 text-center text-slate-600">Memuat…</div>
      ) : items.length === 0 ? (
        <div className="bg-white p-6 rounded shadow text-center text-slate-600">
          Belum ada temuan, silakan tambah temuan baru.
        </div>
      ) : (
        <div className="bg-white rounded shadow overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-100">
              <tr>
                <th className="text-left p-2">Nomor</th>
                <th className="text-left p-2">Judul</th>
                <th className="text-left p-2">Prioritas</th>
                <th className="text-left p-2">Status</th>
                <th className="text-left p-2">Dibuat</th>
              </tr>
            </thead>
            <tbody>
              {items.map((f) => (
                <tr key={f.id} className="border-t">
                  <td className="p-2 whitespace-nowrap">{f.nomor}</td>
                  <td className="p-2">{f.judul}</td>
                  <td className="p-2">{f.prioritas}</td>
                  <td className="p-2">{f.status}</td>
                  <td className="p-2 whitespace-nowrap">
                    {new Date(f.created_at).toLocaleDateString("id-ID")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between">
        <button
          disabled={page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className="px-3 py-2 border rounded disabled:opacity-50"
        >
          Sebelumnya
        </button>
        <div className="text-sm text-slate-600">
          Halaman {page} dari {totalPages}
        </div>
        <button
          disabled={page >= totalPages}
          onClick={() => setPage((p) => p + 1)}
          className="px-3 py-2 border rounded disabled:opacity-50"
        >
          Berikutnya
        </button>
      </div>
    </div>
  );
}

function CreateFindingForm({ onCreated }: { onCreated: () => void }) {
  const [pics, setPics] = useState<PIC[]>([]);
  const [judul, setJudul] = useState("");
  const [deskripsi, setDeskripsi] = useState("");
  const [picId, setPicId] = useState("");
  const [target, setTarget] = useState("");
  const [prioritas, setPrioritas] = useState("Sedang");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ data: PIC[] }>("/api/findings/pics")
      .then((r) => setPics(r.data))
      .catch(() => setPics([]));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await api("/api/findings", {
        method: "POST",
        body: JSON.stringify({
          judul,
          deskripsi,
          pic_id: picId,
          target_tanggal: target,
          prioritas,
        }),
      });
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="bg-white p-4 rounded shadow space-y-3">
      {error && (
        <div className="p-2 bg-red-50 text-red-700 rounded text-sm">{error}</div>
      )}
      <input
        required
        placeholder="Judul temuan"
        value={judul}
        onChange={(e) => setJudul(e.target.value)}
        className="w-full border rounded px-3 py-2"
      />
      <textarea
        required
        placeholder="Deskripsi temuan"
        value={deskripsi}
        onChange={(e) => setDeskripsi(e.target.value)}
        className="w-full border rounded px-3 py-2"
        rows={3}
      />
      <select
        required
        value={picId}
        onChange={(e) => setPicId(e.target.value)}
        className="w-full border rounded px-3 py-2"
      >
        <option value="">Pilih PIC…</option>
        {pics.map((p) => (
          <option key={p.id} value={p.id}>
            {p.nama}
            {p.departemen ? ` — ${p.departemen}` : ""}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-2 gap-3">
        <input
          required
          type="date"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          className="border rounded px-3 py-2"
        />
        <select
          value={prioritas}
          onChange={(e) => setPrioritas(e.target.value)}
          className="border rounded px-3 py-2"
        >
          <option>Tinggi</option>
          <option>Sedang</option>
          <option>Rendah</option>
        </select>
      </div>
      <button
        type="submit"
        disabled={loading}
        className="bg-blue-600 hover:bg-blue-700 text-white rounded px-4 py-2 disabled:opacity-50"
      >
        {loading ? "Menyimpan…" : "Simpan Temuan"}
      </button>
    </form>
  );
}
