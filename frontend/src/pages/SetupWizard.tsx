import { FormEvent, useState } from "react";
import { api, setToken } from "../lib/api";
import { notify } from "../lib/toast";
import { Spinner } from "../components/icons";
import type { User } from "../types";

const PACKS = [
  { id: "umum", label: "Umum", desc: "Titik awal netral: operasional, keuangan, SDM, TI, kepatuhan." },
  { id: "manufaktur", label: "Manufaktur / Pabrik", desc: "Produksi, gudang, pengadaan, mutu produk, keselamatan kerja." },
  { id: "retail", label: "Retail / Trading", desc: "Toko dan cabang, pergudangan, program sales, dan piutang." },
  { id: "jasa", label: "Jasa / Layanan", desc: "Operasional layanan, kontrak, perpajakan, dan keamanan data." },
] as const;

const STEPS = ["Profil Perusahaan", "Akun Super Admin", "Template Industri"];

/**
 * Setup Wizard untuk deploy pertama yang kosong: isi profil perusahaan,
 * buat Super Admin pertama, pilih paket industri awal. Semua isian bisa
 * diubah lagi kapan pun dari Pengaturan Admin — tidak ada yang terkunci.
 */
export default function SetupWizard({ onDone }: { onDone: (u: User) => void }) {
  const [step, setStep] = useState(0);
  const [companyName, setCompanyName] = useState("");
  const [appName, setAppName] = useState("IA-DS");
  const [appSubtitle, setAppSubtitle] = useState("Internal Audit");
  const [footerText, setFooterText] = useState("IA-DS v1.0.0 · Edisi 2026");
  const [adminNama, setAdminNama] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState("");
  const [pack, setPack] = useState<(typeof PACKS)[number]["id"]>("umum");
  const [busy, setBusy] = useState(false);

  function validateStep1(): boolean {
    if (!appName.trim()) {
      notify.error("Nama aplikasi wajib diisi");
      return false;
    }
    return true;
  }

  function validateStep2(): boolean {
    if (!adminNama.trim()) {
      notify.error("Nama Super Admin wajib diisi");
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail.trim())) {
      notify.error("Format email Super Admin tidak valid");
      return false;
    }
    if (adminPassword.length < 10) {
      notify.error("Password Super Admin minimal 10 karakter");
      return false;
    }
    if (adminPassword !== adminPasswordConfirm) {
      notify.error("Konfirmasi password tidak sama");
      return false;
    }
    return true;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step === 0 && !validateStep1()) return;
    if (step === 1 && !validateStep2()) return;
    if (step < 2) {
      setStep(step + 1);
      return;
    }
    setBusy(true);
    try {
      const res = await api<{ token: string; user: User; seeded_items?: number }>("/api/setup/initialize", {
        method: "POST",
        body: JSON.stringify({
          company_name: companyName,
          app_name: appName,
          app_subtitle: appSubtitle,
          footer_text: footerText,
          industry_pack: pack,
          admin: { nama: adminNama, email: adminEmail, password: adminPassword },
        }),
      });
      setToken(res.token);
      notify.success(`Setup selesai${res.seeded_items ? ` — ${res.seeded_items} item master awal dibuat` : ""}. Selamat datang!`);
      onDone(res.user);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyelesaikan setup");
    } finally {
      setBusy(false);
    }
  }

  const inputClass = "field";

  return (
    <div className="app-mesh relative flex min-h-screen items-center justify-center px-4 py-10">
      <div className="relative w-full max-w-2xl">
        <div className="overflow-hidden rounded-[2rem] border border-slate-200/80 bg-surface/80 p-6 shadow-card backdrop-blur-xl sm:p-8">
          <div className="flex items-center gap-3">
            <img src="/assets/system-icon.svg" alt="" className="h-11 w-11 shrink-0 object-contain" />
            <div className="min-w-0">
              <div className="truncate text-lg font-bold leading-tight text-slate-900">{appName || "Nama Aplikasi"}</div>
              <div className="truncate text-xs font-bold uppercase tracking-[0.22em] text-teal-700">{appSubtitle}</div>
            </div>
            <span className="ml-auto rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">
              Setup Pertama
            </span>
          </div>

          <h1 className="mt-6 text-[1.7rem] font-extrabold leading-tight tracking-tight text-slate-900">
            Selamat datang. Siapkan aplikasi audit Anda.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Langkah 1–3 berikut hanya tampil sekali saat pertama deploy. Semuanya bisa diubah lagi
            kapan pun dari Pengaturan Admin — tidak ada nama perusahaan, logo, atau struktur yang terkunci di kode.
          </p>

          <ol className="mt-6 flex flex-wrap gap-2" aria-label="Langkah setup">
            {STEPS.map((label, i) => (
              <li
                key={label}
                className={`inline-flex min-h-[36px] items-center gap-2 rounded-full px-3 py-1 text-xs font-bold ${
                  i === step
                    ? "bg-teal-700 text-white"
                    : i < step
                      ? "bg-teal-50 text-teal-800 border border-teal-200"
                      : "bg-slate-900/[0.04] text-slate-500 border border-slate-900/10"
                }`}
                aria-current={i === step ? "step" : undefined}
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-[11px]">{i + 1}</span>
                {label}
              </li>
            ))}
          </ol>

          <form onSubmit={submit} className="mt-6 space-y-4">
            {step === 0 && (
              <>
                <div>
                  <label htmlFor="setup-company" className="field-label">Nama Perusahaan</label>
                  <input id="setup-company" className={inputClass} value={companyName} maxLength={120} onChange={(e) => setCompanyName(e.target.value)} placeholder="Contoh: PT Nama Perusahaan Anda" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="setup-app" className="field-label">Nama Aplikasi *</label>
                    <input id="setup-app" className={inputClass} value={appName} maxLength={60} required onChange={(e) => setAppName(e.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="setup-subtitle" className="field-label">Sub-judul Aplikasi</label>
                    <input id="setup-subtitle" className={inputClass} value={appSubtitle} maxLength={80} onChange={(e) => setAppSubtitle(e.target.value)} />
                  </div>
                </div>
                <div>
                  <label htmlFor="setup-footer" className="field-label">Teks Footer</label>
                  <input id="setup-footer" className={inputClass} value={footerText} maxLength={160} onChange={(e) => setFooterText(e.target.value)} />
                </div>
                <p className="text-xs leading-relaxed text-slate-500">
                  Logo perusahaan, warna tema, dan latar belakang diatur setelah masuk dari Admin → Branding &amp; Tampilan Perusahaan.
                </p>
              </>
            )}

            {step === 1 && (
              <>
                <div>
                  <label htmlFor="setup-admin-nama" className="field-label">Nama Lengkap Super Admin *</label>
                  <input id="setup-admin-nama" className={inputClass} value={adminNama} required maxLength={120} onChange={(e) => setAdminNama(e.target.value)} autoComplete="name" placeholder="Nama pemilik aplikasi / auditor utama" />
                </div>
                <div>
                  <label htmlFor="setup-admin-email" className="field-label">Email Super Admin *</label>
                  <input id="setup-admin-email" className={inputClass} type="email" value={adminEmail} required onChange={(e) => setAdminEmail(e.target.value)} autoComplete="email" placeholder="email@perusahaan.com" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="setup-admin-pw" className="field-label">Password *</label>
                    <input id="setup-admin-pw" className={inputClass} type="password" value={adminPassword} required minLength={10} onChange={(e) => setAdminPassword(e.target.value)} autoComplete="new-password" placeholder="Minimal 10 karakter" />
                  </div>
                  <div>
                    <label htmlFor="setup-admin-pw2" className="field-label">Konfirmasi Password *</label>
                    <input id="setup-admin-pw2" className={inputClass} type="password" value={adminPasswordConfirm} required minLength={10} onChange={(e) => setAdminPasswordConfirm(e.target.value)} autoComplete="new-password" />
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-slate-500">
                  Akun ini menjadi Super Admin (pemilik aplikasi): akses penuh ke pengguna, master data, branding, dan pengaturan.
                </p>
              </>
            )}

            {step === 2 && (
              <>
                <p className="text-sm text-slate-600">Pilih titik awal master data. Isinya hanya contoh awal — seluruhnya bisa ditambah, diubah, atau dihapus dari Admin → Master Data.</p>
                <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Paket industri">
                  {PACKS.map((p) => (
                    <label
                      key={p.id}
                      className={`cursor-pointer rounded-2xl border p-4 transition-colors ${
                        pack === p.id ? "border-teal-600 bg-teal-50" : "border-slate-900/10 bg-surface hover:border-teal-600/40"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input type="radio" name="pack" value={p.id} checked={pack === p.id} onChange={() => setPack(p.id)} className="h-4 w-4 accent-teal-700" />
                        <span className="text-sm font-bold text-slate-900">{p.label}</span>
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-slate-500">{p.desc}</span>
                    </label>
                  ))}
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-2">
              {step > 0 && (
                <button type="button" className="btn-secondary px-5" disabled={busy} onClick={() => setStep(step - 1)}>
                  Kembali
                </button>
              )}
              <button type="submit" className="btn-primary flex-1" disabled={busy}>
                {busy && <Spinner className="h-4 w-4" />}
                {busy ? "Menyelesaikan setup…" : step < 2 ? "Lanjutkan" : "Selesaikan Setup & Masuk sebagai Super Admin"}
              </button>
            </div>
          </form>
        </div>
        <p className="mt-5 text-center text-xs text-slate-500">
          Setup hanya berjalan saat database masih kosong. Setelah selesai, halaman ini tidak akan tampil lagi.
        </p>
      </div>
    </div>
  );
}
