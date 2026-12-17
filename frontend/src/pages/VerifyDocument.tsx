import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { Spinner } from "../components/icons";

type VerifyData = {
  valid: boolean;
  hash_valid?: boolean;
  company_name?: string;
  app_name?: string;
  document?: {
    doc_type_label: string;
    title: string;
    version: number;
    locked_at?: string | null;
    document_hash: string;
  };
  signers?: Array<{ nama: string; jabatan: string | null; urutan: number; status: string; signed_at: string | null }>;
  message?: string;
};

function formatTanggal(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "-" : d.toLocaleString("id-ID");
}

/**
 * Halaman verifikasi publik (dibuka dari QR pada dokumen bertanda tangan).
 * Tidak menampilkan isi dokumen atau data pribadi selain nama/jabatan
 * penandatangan yang memang tercantum pada dokumen.
 */
export default function VerifyDocument() {
  const { token } = useParams();
  const [data, setData] = useState<VerifyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!token) {
      setError("Token verifikasi tidak ada pada tautan");
      setLoading(false);
      return;
    }
    api<VerifyData>(`/api/verify/${encodeURIComponent(token)}`)
      .then((res) => { if (active) setData(res); })
      .catch((e) => {
        if (active) {
          setData((e as any)?.data ?? null);
          setError(e instanceof Error ? e.message : "Dokumen tidak ditemukan atau belum ditandatangani lengkap");
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  return (
    <div className="app-mesh flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-2xl">
        <div className="rounded-[2rem] border border-slate-200/80 bg-surface/85 p-6 shadow-card backdrop-blur-xl sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-700">Verifikasi Dokumen</p>
              <h1 className="mt-1 truncate text-xl font-bold text-slate-900">{data?.company_name || data?.app_name || "Internal Audit"}</h1>
            </div>
            <span className="shrink-0 rounded-full border border-slate-900/10 bg-slate-900/[0.04] px-3 py-1 text-xs font-bold text-slate-600">QR Internal</span>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 p-10 font-medium text-slate-600">
              <Spinner className="h-5 w-5 text-teal-700" />Memeriksa dokumen…
            </div>
          ) : error || !data?.valid ? (
            <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm leading-relaxed text-red-900">
              <p className="font-bold">Dokumen tidak dapat diverifikasi.</p>
              <p className="mt-1">{error || data?.message || "Token tidak cocok dengan dokumen yang terkunci."}</p>
            </div>
          ) : (
            <>
              <div className={`mt-5 rounded-xl border p-4 ${data.hash_valid ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}>
                <p className={`text-sm font-bold ${data.hash_valid ? "text-emerald-900" : "text-red-900"}`}>
                  {data.hash_valid ? "Dokumen valid dan utuh (hash cocok)." : "Hash tidak cocok — dokumen mungkin telah diubah!"}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Hash disimpan saat dokumen dikunci dan dihitung ulang saat halaman ini dibuka.
                </p>
              </div>

              <dl className="mt-5 space-y-3 text-sm">
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Dokumen</dt>
                  <dd className="text-slate-900">{data.document?.doc_type_label} — {data.document?.title} (versi {data.document?.version})</dd>
                </div>
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Dikunci pada</dt>
                  <dd className="text-slate-800">{formatTanggal(data.document?.locked_at)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Hash SHA-256</dt>
                  <dd className="break-all font-mono text-xs text-slate-700">{data.document?.document_hash}</dd>
                </div>
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Penandatangan</dt>
                  <dd>
                    <ol className="mt-1 space-y-1.5">
                      {(data.signers ?? []).map((s) => (
                        <li key={`${s.urutan}-${s.nama}`} className="rounded-lg border border-slate-900/10 bg-surface px-3 py-2">
                          <span className="font-semibold text-slate-900">{s.urutan}. {s.nama}</span>
                          <span className="text-slate-600"> · {s.jabatan || "Penandatangan"}</span>
                          <span className="block text-xs text-slate-500">Ditandatangani {formatTanggal(s.signed_at)}</span>
                        </li>
                      ))}
                    </ol>
                  </dd>
                </div>
              </dl>
            </>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/[0.08] pt-4 text-xs text-slate-500">
            <span>Verifikasi publik tidak menampilkan isi dokumen.</span>
            <Link to="/login" className="inline-flex min-h-[44px] items-center font-bold text-teal-700 hover:underline">Kembali ke halaman masuk</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
