import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useBranding } from "../lib/branding";
import type { AuditorProfile as AuditorProfileData } from "../types";
import { Spinner } from "../components/icons";

/**
 * Halaman Profil Auditor: portofolio pemilik aplikasi untuk ditunjukkan
 * saat demo/interview. Isinya diatur Super Admin di Admin → Profil Auditor
 * dan bisa dikosongkan kapan pun.
 */
export default function AuditorProfile() {
  const { branding, logoUrl } = useBranding();
  const [profile, setProfile] = useState<AuditorProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ data: AuditorProfileData }>("/api/settings/auditor-profile")
      .then((res) => setProfile(res.data))
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat profil auditor"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 p-10 font-medium text-slate-600">
        <Spinner className="h-5 w-5 text-teal-700" />Memuat profil auditor…
      </div>
    );
  }
  if (error) {
    return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">{error}</div>;
  }

  const nama = profile?.nama?.trim() || "Auditor";
  const initials = nama.split(/\s+/).filter(Boolean).map((s) => s[0]).slice(0, 2).join("").toUpperCase() || "AU";
  const hasContent = Boolean(profile && (profile.nama || profile.jabatan || profile.ringkasan || profile.skills.length || profile.pengalaman.length || profile.sertifikasi.length));

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel overflow-hidden rounded-xl">
        <div className="relative overflow-hidden border-b border-slate-200/80 bg-deep px-6 py-8 text-white">
          <img src={logoUrl} alt="" className="absolute right-6 top-6 h-12 w-12 object-contain opacity-90" onError={(e) => { e.currentTarget.style.display = "none"; }} />
          <span className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-xl font-semibold text-blue-200">
            {initials}
          </span>
          <h2 className="relative mt-4 text-2xl font-semibold leading-tight">{nama}</h2>
          {profile?.jabatan && <p className="relative mt-1 text-xs font-medium uppercase tracking-[0.16em] text-blue-300">{profile.jabatan}</p>}
          {profile?.ringkasan && <p className="relative mt-3 max-w-2xl text-sm leading-relaxed text-slate-200">{profile.ringkasan}</p>}
          <p className="relative mt-4 text-xs text-slate-400">
            {branding.app_name} — {branding.company_name || branding.app_subtitle}
          </p>
        </div>

        <div className="grid gap-6 p-6 md:grid-cols-3">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-teal-700">Skill Audit</h3>
            {profile && profile.skills.length ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {profile.skills.map((s) => (
                  <span key={s} className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800">{s}</span>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm italic text-slate-500">Belum diisi.</p>
            )}
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-teal-700">Sertifikasi</h3>
            {profile && profile.sertifikasi.length ? (
              <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
                {profile.sertifikasi.map((s) => <li key={s}>• {s}</li>)}
              </ul>
            ) : (
              <p className="mt-2 text-sm italic text-slate-500">Belum diisi.</p>
            )}
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-teal-700">Pengalaman</h3>
            {profile && profile.pengalaman.length ? (
              <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
                {profile.pengalaman.map((s) => <li key={s}>• {s}</li>)}
              </ul>
            ) : (
              <p className="mt-2 text-sm italic text-slate-500">Belum diisi.</p>
            )}
          </div>
        </div>

        {!hasContent && (
          <p className="border-t border-slate-900/[0.08] bg-slate-900/[0.03] px-6 py-3 text-xs text-slate-500">
            Profil ini masih kosong. Super Admin dapat mengisinya di Admin → Profil Auditor (Portofolio).
          </p>
        )}
      </section>
    </div>
  );
}
