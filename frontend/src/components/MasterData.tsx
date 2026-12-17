import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, apiUpload, saveBlob } from "../lib/api";
import { notify } from "../lib/toast";
import type { MasterItem } from "../types";
import ConfirmDialog from "./ConfirmDialog";
import { Spinner } from "./icons";

const KINDS = [
  { kind: "cabang", label: "Cabang" },
  { kind: "departemen", label: "Departemen" },
  { kind: "jabatan", label: "Jabatan" },
  { kind: "area_audit", label: "Area Audit" },
  { kind: "kategori_temuan", label: "Kategori Temuan" },
  { kind: "tingkat_risiko", label: "Tingkat Risiko" },
  { kind: "status_temuan", label: "Status Temuan" },
  { kind: "status_followup", label: "Status Followup" },
] as const;

type Kind = (typeof KINDS)[number]["kind"];

const EMPTY_FORM = { nama: "", kode: "", deskripsi: "", is_active: true, sort_order: "0" };

/**
 * Master data editable untuk Super Admin/Auditor: cabang, departemen,
 * jabatan, area audit, kategori temuan, tingkat risiko, serta daftar
 * status temuan/followup (referensi tampilan). Termasuk import CSV massal
 * per jenis. Status alur kerja inti aplikasi mengikuti daftar ini sebagai
 * referensi, sedangkan transisi sistem (siapa boleh mengubah ke status apa)
 * tetap diatur alur verifikasi berjenjang.
 */
export default function MasterData() {
  const [kind, setKind] = useState<Kind>("departemen");
  const [items, setItems] = useState<MasterItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MasterItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const label = KINDS.find((k) => k.kind === kind)?.label ?? kind;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ data: MasterItem[] }>(`/api/master/items?kind=${encodeURIComponent(kind)}`);
      setItems(res.data || []);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat master data");
    } finally {
      setLoading(false);
    }
  }, [kind]);

  useEffect(() => {
    void load();
    setEditingId(null);
    setForm(EMPTY_FORM);
    setImportFile(null);
  }, [kind, load]);

  const filtered = items.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [item.nama, item.kode || "", item.deskripsi || ""].join(" ").toLowerCase().includes(q);
  });

  function startEdit(item: MasterItem) {
    setEditingId(item.id);
    setForm({
      nama: item.nama,
      kode: item.kode || "",
      deskripsi: item.deskripsi || "",
      is_active: item.is_active === 1,
      sort_order: String(item.sort_order ?? 0),
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(EMPTY_FORM);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.nama.trim()) {
      notify.error(`Nama ${label.toLowerCase()} wajib diisi`);
      return;
    }
    setSaving(true);
    try {
      const body = {
        kind,
        nama: form.nama.trim(),
        kode: form.kode.trim() || undefined,
        deskripsi: form.deskripsi.trim() || undefined,
        is_active: form.is_active,
        sort_order: Number(form.sort_order) || 0,
      };
      if (editingId) {
        await api(`/api/master/items/${editingId}`, { method: "PUT", body: JSON.stringify(body) });
        notify.success(`${label} berhasil diperbarui`);
      } else {
        await api("/api/master/items", { method: "POST", body: JSON.stringify(body) });
        notify.success(`${label} berhasil ditambahkan`);
      }
      cancelEdit();
      void load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan master data");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(item: MasterItem) {
    try {
      await api(`/api/master/items/${item.id}`, {
        method: "PUT",
        body: JSON.stringify({
          kind: item.kind,
          nama: item.nama,
          kode: item.kode || undefined,
          deskripsi: item.deskripsi || undefined,
          is_active: item.is_active !== 1,
          sort_order: item.sort_order,
        }),
      });
      notify.success(`${item.nama} ${item.is_active === 1 ? "dinonaktifkan" : "diaktifkan kembali"}`);
      void load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal mengubah status master data");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api(`/api/master/items/${deleteTarget.id}`, { method: "DELETE" });
      notify.success(`${label} "${deleteTarget.nama}" dihapus`);
      if (editingId === deleteTarget.id) cancelEdit();
      setDeleteTarget(null);
      void load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menghapus master data");
    } finally {
      setDeleting(false);
    }
  }

  function downloadTemplate() {
    const csv = "nama,kode,deskripsi\nContoh Data,CNTH,Deskripsi contoh (boleh dikosongkan)\n";
    saveBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `template-master-${kind}.csv`);
  }

  async function doImport() {
    if (!importFile || importing) return;
    setImporting(true);
    try {
      const formData = new FormData();
      formData.append("kind", kind);
      formData.append("file", importFile);
      const res = await apiUpload<{ message?: string }>("/api/master/items/import", formData);
      notify.success(res.message || "Import master data selesai");
      setImportFile(null);
      void load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal mengimpor CSV");
    } finally {
      setImporting(false);
    }
  }

  return (
    <section className="glass-panel p-5 sm:p-6" aria-label="Master data">
      <h3 className="text-lg font-semibold text-slate-900">Master Data</h3>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
        Data acuan aplikasi — semuanya bisa ditambah, diubah, dinonaktifkan, dihapus, atau diimpor dari CSV.
        Status temuan &amp; followup di sini adalah daftar referensi tampilan; transisi status inti tetap mengikuti alur verifikasi.
      </p>

      <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Jenis master data">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            role="tab"
            aria-selected={kind === k.kind}
            onClick={() => setKind(k.kind)}
            className={`min-h-[40px] shrink-0 rounded-full px-3.5 py-1.5 text-sm font-bold transition-colors ${
              kind === k.kind ? "bg-brand text-white" : "border border-slate-900/10 bg-surface text-slate-600 hover:text-slate-900"
            }`}
          >
            {k.label}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="mt-4 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <label htmlFor="master-nama" className="field-label">Nama {label} *</label>
          <input id="master-nama" className="field" value={form.nama} maxLength={120} required onChange={(e) => setForm({ ...form, nama: e.target.value })} placeholder={`Nama ${label.toLowerCase()}`} />
        </div>
        <div>
          <label htmlFor="master-kode" className="field-label">Kode</label>
          <input id="master-kode" className="field" value={form.kode} maxLength={40} onChange={(e) => setForm({ ...form, kode: e.target.value })} placeholder="Opsional" />
        </div>
        <div>
          <label htmlFor="master-urut" className="field-label">Urutan</label>
          <input id="master-urut" className="field" type="number" min={0} max={9999} value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value })} />
        </div>
        <div>
          <span className="field-label">Status</span>
          <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
            Aktif
          </label>
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <label htmlFor="master-deskripsi" className="field-label">Deskripsi</label>
          <input id="master-deskripsi" className="field" value={form.deskripsi} maxLength={500} onChange={(e) => setForm({ ...form, deskripsi: e.target.value })} placeholder="Keterangan singkat (opsional)" />
        </div>
        <div className="flex items-end gap-2">
          <button type="submit" disabled={saving} className="btn-primary px-4">
            {saving ? "Menyimpan…" : editingId ? "Simpan Perubahan" : `Tambah ${label}`}
          </button>
          {editingId && (
            <button type="button" onClick={cancelEdit} className="btn-secondary px-4">
              Batal
            </button>
          )}
        </div>
      </form>

      <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-dashed border-teal-700/30 bg-teal-50/50 p-4">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="master-import-file" className="field-label">Import {label} dari CSV (kolom: nama,kode,deskripsi)</label>
          <input
            id="master-import-file"
            type="file"
            accept=".csv,text/csv"
            className="field"
            onChange={(e) => {
              const picked = e.target.files?.[0] || null;
              e.target.value = "";
              setImportFile(picked);
            }}
          />
          {importFile && <p className="mt-1 text-xs font-semibold text-slate-600">Terpilih: {importFile.name}</p>}
        </div>
        <button type="button" className="btn-secondary px-4" onClick={downloadTemplate}>
          Unduh Template CSV
        </button>
        <button type="button" className="btn-primary px-4" disabled={!importFile || importing} onClick={() => void doImport()}>
          {importing ? "Mengimpor…" : "Import CSV"}
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-500">{filtered.length} dari {items.length} {label.toLowerCase()}</p>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Cari ${label.toLowerCase()}…`}
          aria-label={`Cari ${label}`}
          className="field w-56 max-w-[72vw]"
        />
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 p-8 font-medium text-slate-600">
          <Spinner className="h-5 w-5 text-teal-700" />Memuat {label.toLowerCase()}…
        </div>
      ) : filtered.length === 0 ? (
        <p className="p-8 text-center text-sm italic text-slate-500">
          Belum ada {label.toLowerCase()}. Tambah manual atau import dari CSV.
        </p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
              <tr>
                <th scope="col" className="th">Nama</th>
                <th scope="col" className="th">Kode</th>
                <th scope="col" className="th">Deskripsi</th>
                <th scope="col" className="th">Status</th>
                <th scope="col" className="th text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/10">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-slate-900/5 transition-colors">
                  <td className="px-4 py-2.5 font-medium text-slate-800">{item.nama}</td>
                  <td className="px-4 py-2.5 text-slate-600">{item.kode || "—"}</td>
                  <td className="max-w-[260px] truncate px-4 py-2.5 text-slate-500" title={item.deskripsi || undefined}>{item.deskripsi || "—"}</td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-bold ${item.is_active === 1 ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-slate-100 text-slate-600"}`}>
                      {item.is_active === 1 ? "Aktif" : "Nonaktif"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <button type="button" onClick={() => startEdit(item)} className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-slate-700 hover:bg-slate-900/[0.06] lg:min-h-[32px]">
                        Edit
                      </button>
                      <button type="button" onClick={() => void toggleActive(item)} className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-teal-700 hover:bg-teal-50 lg:min-h-[32px]">
                        {item.is_active === 1 ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                      <button type="button" onClick={() => setDeleteTarget(item)} className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-red-700 hover:bg-red-50 lg:min-h-[32px]">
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

      <ConfirmDialog
        open={deleteTarget !== null}
        title={`Hapus ${label}`}
        message={deleteTarget ? `Hapus "${deleteTarget.nama}" secara permanen dari master data? Tindakan ini tidak dapat dibatalkan.` : ""}
        confirmLabel="Ya, Hapus"
        tone="danger"
        busy={deleting}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}
