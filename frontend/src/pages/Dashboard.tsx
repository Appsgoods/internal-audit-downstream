import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { DashboardData, User } from "../types";

const STATUS_ORDER = ["Open", "In Progress", "Menunggu Verifikasi", "Closed"];

export default function Dashboard({ user }: { user: User }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function load() {
    setLoading(true);
    setError(null);
    api<DashboardData>("/api/dashboard")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat"))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
  }, []);

  if (loading) return <div className="p-4 text-slate-600">Memuat…</div>;

  if (error) {
    return (
      <div className="p-4 bg-red-50 text-red-700 rounded">
        {error}
        <button onClick={load} className="ml-3 underline">
          Coba lagi
        </button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Halo, {user.nama}</h2>
        <p className="text-sm text-slate-600">
          Login sebagai {user.role} — total {data.total_findings} temuan terlihat
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {STATUS_ORDER.map((s) => (
          <div key={s} className="bg-white p-4 rounded shadow">
            <div className="text-sm text-slate-600">{s}</div>
            <div className="text-2xl font-bold">{data.findings[s] ?? 0}</div>
          </div>
        ))}
      </div>

      {user.role !== "PIC" && (
        <div>
          <h3 className="font-semibold mb-2">Action Plan</h3>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {Object.entries(data.action_plans).map(([k, v]) => (
              <div key={k} className="bg-white p-3 rounded shadow">
                <div className="text-xs text-slate-600">{k}</div>
                <div className="text-xl font-bold">{v}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {data.total_findings === 0 && (
        <div className="bg-white p-6 rounded shadow text-center text-slate-600">
          Belum ada temuan.
        </div>
      )}
    </div>
  );
}
