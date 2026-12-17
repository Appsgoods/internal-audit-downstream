import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import { MENU_LABELS, type MenuKey, type MenuMatrix, type PermissionRole } from "../lib/menuPermissions";

const ROLES: PermissionRole[] = ["Auditor", "PIC", "Manajemen"];
const MENU_KEYS = Object.keys(MENU_LABELS) as MenuKey[];

/** Matriks izin akses per menu untuk Auditor, PIC, dan Manajemen (read-only). */
export function MenuPermissionCard() {
  const [matrix, setMatrix] = useState<MenuMatrix | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<{ data: MenuMatrix }>("/api/settings/menu-permissions")
      .then((res) => setMatrix(res.data))
      .catch((e) => notify.error(e instanceof Error ? e.message : "Gagal memuat izin menu"))
      .finally(() => setLoading(false));
  }, []);

  async function save() {
    if (!matrix || saving) return;
    setSaving(true);
    try {
      const res = await api<{ data: MenuMatrix }>("/api/settings/menu-permissions", { method: "PUT", body: JSON.stringify(matrix) });
      if (res.data) setMatrix(res.data);
      notify.success("Izin menu disimpan untuk semua pengguna");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan izin menu");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="glass-panel rounded-xl p-5" aria-label="Izin akses per menu">
      <h3 className="text-slate-900 font-bold">Izin Akses per Menu</h3>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
        Atur menu yang boleh dibuka tiap peran. Server ikut menolak akses API menu yang dimatikan,
        bukan hanya menyembunyikan menunya. Super Admin (Admin) selalu akses penuh.
      </p>
      {loading ? (
        <p className="mt-3 text-sm text-slate-500">Memuat…</p>
      ) : matrix ? (
        <>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                <tr>
                  <th scope="col" className="th">Menu</th>
                  {ROLES.map((role) => <th key={role} scope="col" className="th text-center">{role}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10">
                {MENU_KEYS.map((key) => (
                  <tr key={key} className="hover:bg-slate-900/5">
                    <td className="px-4 py-2 font-medium text-slate-800">{MENU_LABELS[key]}</td>
                    {ROLES.map((role) => (
                      <td key={role} className="px-4 py-2 text-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-teal-700"
                          aria-label={`${MENU_LABELS[key]} untuk ${role}`}
                          disabled={key === "admin"}
                          checked={matrix[role]?.[key] ?? false}
                          onChange={(e) => setMatrix({ ...matrix, [role]: { ...matrix[role], [key]: e.target.checked } })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn-primary mt-4 px-4" disabled={saving} onClick={() => void save()}>
            {saving ? "Menyimpan…" : "Simpan Izin Menu"}
          </button>
        </>
      ) : null}
    </section>
  );
}

type WorkflowRules = { auditor_can_verify: boolean; auditor_can_close: boolean; auditor_can_reopen: boolean };

const WORKFLOW_LABELS: Array<{ key: keyof WorkflowRules; label: string; help: string }> = [
  { key: "auditor_can_verify", label: "Auditor boleh memverifikasi & menutup temuan", help: "Bila dimatikan, hanya Super Admin yang bisa memverifikasi." },
  { key: "auditor_can_close", label: "Auditor boleh menutup temuan manual", help: "Penutupan manual tanpa verifikasi penuh action plan." },
  { key: "auditor_can_reopen", label: "Auditor boleh membuka kembali temuan Closed", help: "Membuka kembali temuan untuk pemeriksaan ulang." },
];

/** Aturan transisi alur kerja temuan (verify/close/reopen) yang bisa diedit Admin. */
export function WorkflowRulesCard() {
  const [rules, setRules] = useState<WorkflowRules | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<{ data: WorkflowRules }>("/api/settings/workflow-rules")
      .then((res) => setRules(res.data))
      .catch(() => setRules(null));
  }, []);

  async function save() {
    if (!rules || saving) return;
    setSaving(true);
    try {
      const res = await api<{ data: WorkflowRules }>("/api/settings/workflow-rules", { method: "PUT", body: JSON.stringify(rules) });
      if (res.data) setRules(res.data);
      notify.success("Aturan alur kerja disimpan");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan aturan alur kerja");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="glass-panel rounded-xl p-5" aria-label="Aturan alur kerja">
      <h3 className="text-slate-900 font-bold">Aturan Alur Kerja Temuan</h3>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
        Siapa yang boleh memverifikasi, menutup, atau membuka kembali temuan. PIC tetap hanya dapat mengirim tindak lanjut
        untuk action plan miliknya; perubahan di sini langsung berlaku di server.
      </p>
      {rules ? (
        <div className="mt-4 space-y-2">
          {WORKFLOW_LABELS.map((item) => (
            <label key={item.key} className="flex items-start gap-3 rounded-xl border border-slate-900/10 bg-surface p-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-teal-700"
                checked={rules[item.key]}
                onChange={(e) => setRules({ ...rules, [item.key]: e.target.checked })}
              />
              <span>
                <span className="block text-sm font-semibold text-slate-800">{item.label}</span>
                <span className="block text-xs leading-relaxed text-slate-500">{item.help}</span>
              </span>
            </label>
          ))}
          <button type="button" className="btn-primary px-4" disabled={saving} onClick={() => void save()}>
            {saving ? "Menyimpan…" : "Simpan Aturan Alur"}
          </button>
        </div>
      ) : (
        <p className="mt-3 text-sm text-slate-500">Memuat…</p>
      )}
    </section>
  );
}
