import { FormEvent, useEffect, useRef, useState } from "react";
import { useBranding } from "../lib/branding";
import { notify } from "../lib/toast";
import ConfirmDialog from "./ConfirmDialog";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const LOGO_MAX_BYTES = 2 * 1024 * 1024;
const BACKGROUND_MAX_BYTES = 5 * 1024 * 1024;

type ImageKindKey = "logo" | "login" | "app";

const IMAGE_KINDS: Record<ImageKindKey, {
  label: string;
  help: string;
  maxBytes: number;
  previewClass: string;
  logosPreview?: boolean;
}> = {
  logo: {
    label: "Logo Perusahaan",
    help: "PNG, JPG, atau WebP, maks. 2MB. Tampil di sidebar, halaman login, dan favicon.",
    maxBytes: LOGO_MAX_BYTES,
    previewClass: "h-20 w-auto max-w-full object-contain",
    logosPreview: true,
  },
  login: {
    label: "Latar Belakang Login",
    help: "PNG, JPG, atau WebP, maks. 5MB. Mengganti foto pabrik bawaan di panel login.",
    maxBytes: BACKGROUND_MAX_BYTES,
    previewClass: "h-full w-full object-cover",
  },
  app: {
    label: "Latar Belakang Aplikasi",
    help: "PNG, JPG, atau WebP, maks. 5MB. Tampil jelas di halaman menu/fitur; tidak tampil saat detail temuan terbuka.",
    maxBytes: BACKGROUND_MAX_BYTES,
    previewClass: "h-full w-full object-cover",
  },
};

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(bytes < 1024 * 1024 ? 0 : 1)} ${bytes < 1024 * 1024 ? "KB" : "MB"}`;
}

/**
 * Panel white-label untuk Super Admin: logo, nama perusahaan/aplikasi, teks
 * login & footer, warna latar, serta gambar latar login/aplikasi. Semua
 * perubahan disimpan di server dan berlaku untuk semua pengguna.
 */
export default function BrandingSettings() {
  const {
    branding, loaded,
    logoUrl, hasCustomLogo,
    loginBackgroundUrl, hasCustomLoginBackground,
    appBackgroundUrl, hasCustomAppBackground,
    updateBranding, uploadLogo, removeLogo,
    uploadLoginBackground, removeLoginBackground,
    uploadAppBackground, removeAppBackground,
  } = useBranding();

  const [companyName, setCompanyName] = useState(branding.company_name);
  const [companyCity, setCompanyCity] = useState(branding.company_city || "");
  const [appName, setAppName] = useState(branding.app_name);
  const [appSubtitle, setAppSubtitle] = useState(branding.app_subtitle);
  const [loginTitle, setLoginTitle] = useState(branding.login_title);
  const [loginTitleHighlight, setLoginTitleHighlight] = useState(branding.login_title_highlight);
  const [loginDescription, setLoginDescription] = useState(branding.login_description);
  const [footerText, setFooterText] = useState(branding.footer_text);
  const [useCustomColor, setUseCustomColor] = useState(false);
  const [colorValue, setColorValue] = useState("#eaeff1");
  const [primaryColor, setPrimaryColor] = useState("");
  const [savingText, setSavingText] = useState(false);

  const [pending, setPending] = useState<Record<ImageKindKey, File | null>>({ logo: null, login: null, app: null });
  const [previews, setPreviews] = useState<Record<ImageKindKey, string | null>>({ logo: null, login: null, app: null });
  const [uploadingKind, setUploadingKind] = useState<ImageKindKey | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ImageKindKey | null>(null);
  const [removing, setRemoving] = useState(false);
  const [previewLogoError, setPreviewLogoError] = useState(false);

  // Isi formulir dari branding server tepat satu kali (setelah muat pertama),
  // supaya polling berkala tidak menimpa ketikan Admin yang belum disimpan.
  const initializedRef = useRef(false);
  useEffect(() => {
    if (!loaded || initializedRef.current) return;
    initializedRef.current = true;
    setCompanyName(branding.company_name);
    setCompanyCity(branding.company_city || "");
    setAppName(branding.app_name);
    setAppSubtitle(branding.app_subtitle);
    setLoginTitle(branding.login_title);
    setLoginTitleHighlight(branding.login_title_highlight);
    setLoginDescription(branding.login_description);
    setFooterText(branding.footer_text);
    if (branding.app_background_color) {
      setUseCustomColor(true);
      setColorValue(branding.app_background_color);
    }
    setPrimaryColor(branding.primary_color || "");
    // Hanya pada muat pertama; nilai sesudahnya mengikuti balasan simpan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  useEffect(() => { setPreviewLogoError(false); }, [logoUrl, previews.logo]);

  const uploadFns: Record<ImageKindKey, (file: File) => Promise<unknown>> = {
    logo: uploadLogo,
    login: uploadLoginBackground,
    app: uploadAppBackground,
  };
  const removeFns: Record<ImageKindKey, () => Promise<unknown>> = {
    logo: removeLogo,
    login: removeLoginBackground,
    app: removeAppBackground,
  };
  const customFlags: Record<ImageKindKey, boolean> = {
    logo: hasCustomLogo,
    login: hasCustomLoginBackground,
    app: hasCustomAppBackground,
  };
  const currentUrls: Record<ImageKindKey, string | null> = {
    logo: logoUrl,
    login: loginBackgroundUrl,
    app: appBackgroundUrl,
  };

  function pickImage(kind: ImageKindKey, file: File | null) {
    if (previews[kind]) URL.revokeObjectURL(previews[kind] as string);
    if (!file) {
      setPreviews((prev) => ({ ...prev, [kind]: null }));
      setPending((prev) => ({ ...prev, [kind]: null }));
      return;
    }
    const cfg = IMAGE_KINDS[kind];
    if (!IMAGE_TYPES.includes(file.type)) {
      notify.error(`${cfg.label} hanya menerima gambar PNG, JPG, atau WebP`);
      setPreviews((prev) => ({ ...prev, [kind]: null }));
      setPending((prev) => ({ ...prev, [kind]: null }));
      return;
    }
    if (file.size > cfg.maxBytes) {
      notify.error(`Ukuran ${cfg.label.toLowerCase()} maksimal ${Math.round(cfg.maxBytes / (1024 * 1024))}MB`);
      setPreviews((prev) => ({ ...prev, [kind]: null }));
      setPending((prev) => ({ ...prev, [kind]: null }));
      return;
    }
    setPreviews((prev) => ({ ...prev, [kind]: URL.createObjectURL(file) }));
    setPending((prev) => ({ ...prev, [kind]: file }));
  }

  async function uploadImage(kind: ImageKindKey) {
    const file = pending[kind];
    if (!file || uploadingKind) return;
    setUploadingKind(kind);
    try {
      await uploadFns[kind](file);
      notify.success(`${IMAGE_KINDS[kind].label} berhasil disimpan untuk semua pengguna`);
      if (previews[kind]) URL.revokeObjectURL(previews[kind] as string);
      setPreviews((prev) => ({ ...prev, [kind]: null }));
      setPending((prev) => ({ ...prev, [kind]: null }));
    } catch (e) {
      notify.error(e instanceof Error ? e.message : `Gagal mengunggah ${IMAGE_KINDS[kind].label.toLowerCase()}`);
    } finally {
      setUploadingKind(null);
    }
  }

  async function confirmRemove() {
    if (!removeTarget || removing) return;
    setRemoving(true);
    try {
      await removeFns[removeTarget]();
      notify.success(`${IMAGE_KINDS[removeTarget].label} kustom dihapus; tampilan bawaan dipakai kembali`);
      setRemoveTarget(null);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menghapus gambar branding");
    } finally {
      setRemoving(false);
    }
  }

  async function saveText(e: FormEvent) {
    e.preventDefault();
    if (!appName.trim()) {
      notify.error("Nama aplikasi wajib diisi");
      return;
    }
    if (useCustomColor && !/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(colorValue.trim())) {
      notify.error("Warna latar aplikasi harus berupa kode hex, contoh: #EAEFF1");
      return;
    }
    if (primaryColor.trim() && !/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(primaryColor.trim())) {
      notify.error("Warna utama harus berupa kode hex, contoh: #1D4ED8");
      return;
    }
    setSavingText(true);
    try {
      await updateBranding({
        company_name: companyName,
        company_city: companyCity,
        app_name: appName,
        app_subtitle: appSubtitle,
        login_title: loginTitle,
        login_title_highlight: loginTitleHighlight,
        login_description: loginDescription,
        footer_text: footerText,
        app_background_color: useCustomColor ? colorValue : "",
        primary_color: primaryColor.trim(),
      });
      notify.success("Branding berhasil disimpan untuk semua pengguna");
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan branding");
    } finally {
      setSavingText(false);
    }
  }

  const formInitials = appName.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "IA";
  const previewLogoSrc = previews.logo || logoUrl;
  const previewAppBg = previews.app || appBackgroundUrl;

  return (
    <section className="glass-panel rounded-xl p-5" aria-label="Branding dan tampilan perusahaan">
      <h3 className="text-slate-900 font-bold">Branding &amp; Tampilan Perusahaan</h3>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
        Atur logo, nama perusahaan, nama aplikasi, dan latar belakang untuk perusahaan ini.
        Perubahan berlaku untuk semua pengguna (Admin, Auditor, PIC) dan langsung tampil
        tanpa login ulang (maksimal 30 detik). Kosongkan isian teks bila ingin menyembunyikannya.
      </p>

      <form onSubmit={saveText} className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="brand-company" className="field-label">Nama Perusahaan</label>
            <input id="brand-company" className="field" value={companyName} maxLength={120} onChange={(e) => setCompanyName(e.target.value)} placeholder="Contoh: PT Maju Bersama Indonesia" />
          </div>
          <div>
            <label htmlFor="brand-city" className="field-label">Kota Perusahaan (untuk dokumen resmi)</label>
            <input id="brand-city" className="field" value={companyCity} maxLength={120} onChange={(e) => setCompanyCity(e.target.value)} placeholder="Contoh: Pangkalan Bun" />
          </div>
          <div>
            <label htmlFor="brand-app" className="field-label">Nama Aplikasi *</label>
            <input id="brand-app" className="field" value={appName} maxLength={60} required onChange={(e) => setAppName(e.target.value)} placeholder="Contoh: IA-DS" />
          </div>
          <div>
            <label htmlFor="brand-subtitle" className="field-label">Sub-judul Aplikasi</label>
            <input id="brand-subtitle" className="field" value={appSubtitle} maxLength={80} onChange={(e) => setAppSubtitle(e.target.value)} placeholder="Contoh: Internal Audit" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="brand-footer" className="field-label">Teks Footer (sidebar &amp; login)</label>
            <input id="brand-footer" className="field" value={footerText} maxLength={160} onChange={(e) => setFooterText(e.target.value)} placeholder="Contoh: IA-DS v1.0.0 · Edisi 2026" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="brand-login-title" className="field-label">Judul Login</label>
            <input id="brand-login-title" className="field" value={loginTitle} maxLength={160} onChange={(e) => setLoginTitle(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="brand-login-highlight" className="field-label">Frasa Sorotan Judul Login</label>
            <input id="brand-login-highlight" className="field" value={loginTitleHighlight} maxLength={80} onChange={(e) => setLoginTitleHighlight(e.target.value)} placeholder="Bagian judul yang berwarna gradien, contoh: satu tempat." />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="brand-login-desc" className="field-label">Deskripsi Login</label>
            <textarea id="brand-login-desc" className="field" rows={3} value={loginDescription} maxLength={300} onChange={(e) => setLoginDescription(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <span className="field-label">Warna Latar Aplikasi</span>
            <label className="flex min-h-[44px] items-center gap-2.5 text-sm font-semibold text-slate-700">
              <input
                type="checkbox"
                className="h-4 w-4 accent-teal-700"
                checked={useCustomColor}
                onChange={(e) => setUseCustomColor(e.target.checked)}
              />
              Gunakan warna kustom (kosongkan centang untuk bawaan)
            </label>
            <div className="flex items-center gap-3">
              <input
                id="brand-bg-color"
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(colorValue) ? colorValue : "#eaeff1"}
                disabled={!useCustomColor}
                onChange={(e) => setColorValue(e.target.value)}
                className="h-11 w-16 shrink-0 cursor-pointer rounded-xl border border-slate-900/15 bg-surface p-1 disabled:opacity-40"
                aria-label="Pilih warna latar aplikasi"
              />
              <input
                className="field max-w-[160px]"
                value={colorValue}
                disabled={!useCustomColor}
                maxLength={7}
                onChange={(e) => setColorValue(e.target.value)}
                placeholder="#EAEFF1"
                aria-label="Kode hex warna latar aplikasi"
              />
            </div>
          </div>
          <div className="sm:col-span-2">
            <span className="field-label">Warna Utama (Brand)</span>
            <div className="flex flex-wrap items-center gap-3">
              <input
                id="brand-primary-color"
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(primaryColor) ? primaryColor : "#1d4ed8"}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="h-11 w-16 shrink-0 cursor-pointer rounded-xl border border-slate-900/15 bg-surface p-1"
                aria-label="Pilih warna utama"
              />
              <input
                className="field max-w-[160px]"
                value={primaryColor}
                maxLength={7}
                onChange={(e) => setPrimaryColor(e.target.value)}
                placeholder="#1D4ED8"
                aria-label="Kode hex warna utama"
              />
              <button type="button" className="btn-secondary px-3" onClick={() => setPrimaryColor("")}>
                Pakai Bawaan (Navy/Biru)
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Warna tombol utama, tautan, sorotan, dan aksen. Kosongkan untuk navy/biru bawaan.
            </p>
          </div>
          <button type="submit" disabled={savingText} className="btn-primary sm:col-span-2">
            {savingText ? "Menyimpan…" : "Simpan Branding"}
          </button>
        </div>

        <div aria-label="Pratinjau branding">
          <p className="field-label">Pratinjau</p>
          <div className="overflow-hidden rounded-xl border border-slate-900/10 bg-deep p-4 text-slate-200">
            <div className="flex items-center gap-2.5">
              {previewLogoError ? (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-sm font-bold text-teal-300">{formInitials}</span>
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 p-1">
                  <img src={previewLogoSrc} alt="" className="h-full w-full object-contain" onError={() => setPreviewLogoError(true)} />
                </span>
              )}
              <span className="min-w-0">
                <span className="block truncate text-base font-semibold leading-tight text-white">{appName || "Nama Aplikasi"}</span>
                <span className="block truncate text-2xs font-medium uppercase tracking-[0.18em] leading-tight text-slate-400">{appSubtitle}</span>
              </span>
            </div>
            <div className="mt-4 space-y-1">
              <div
                className="rounded-md px-2 py-1.5 text-[11px] font-medium text-white"
                style={{ backgroundColor: "rgba(255,255,255,0.08)", borderLeft: `2px solid ${primaryColor || "#1d4ed8"}` }}
              >
                Dashboard
              </div>
              <div className="rounded-md px-2 py-1.5 text-[11px] text-slate-400">Temuan</div>
              <span
                className="mt-2 inline-flex h-7 items-center rounded-md px-2.5 text-[11px] font-semibold text-white"
                style={{ backgroundColor: primaryColor || "#1d4ed8" }}
              >
                Tombol Utama
              </span>
            </div>
            <p className="mt-4 border-t border-white/10 pt-3 text-[10px] leading-relaxed text-slate-400">
              <span className="font-bold text-slate-300">{footerText}</span>
              <span className="block text-slate-500">{companyName}</span>
            </p>
          </div>
          <div
            className="mt-3 flex h-24 items-end rounded-xl border border-slate-900/10 p-3"
            style={
              previewAppBg
                ? { backgroundImage: `linear-gradient(rgba(255,255,255,0.32), rgba(255,255,255,0.32)), url("${previewAppBg}")`, backgroundSize: "cover", backgroundPosition: "center" }
                : useCustomColor
                  ? { backgroundColor: colorValue }
                  : undefined
            }
          >
            <span className="rounded-lg bg-white/85 px-2 py-1 text-xs font-semibold text-slate-700">Latar aplikasi — menu/fitur saja</span>
          </div>
        </div>
      </form>

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {(Object.keys(IMAGE_KINDS) as ImageKindKey[]).map((kind) => {
          const cfg = IMAGE_KINDS[kind];
          const src = previews[kind] || currentUrls[kind];
          return (
            <div key={kind} className="rounded-xl border border-slate-900/10 bg-slate-900/[0.02] p-4">
              <h4 className="text-sm font-bold text-slate-900">{cfg.label}</h4>
              <div className="mt-2 flex h-28 items-center justify-center overflow-hidden rounded-lg border border-slate-900/10 bg-slate-900/[0.04]">
                {src ? (
                  <img key={src} src={src} alt="" className={cfg.previewClass} onError={(e) => { e.currentTarget.style.opacity = "0.35"; }} />
                ) : (
                  <span className="px-3 text-center text-xs italic text-slate-500">Tidak ada gambar kustom — memakai bawaan</span>
                )}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">{cfg.help}</p>
              <p className="mt-1 text-xs font-semibold text-slate-600">
                {pending[kind]
                  ? `Terpilih: ${pending[kind]?.name} (${formatBytes(pending[kind]?.size || 0)})`
                  : customFlags[kind]
                    ? "Status: gambar kustom aktif"
                    : "Status: gambar bawaan"}
              </p>
              <label htmlFor={`brand-file-${kind}`} className="field-label mt-3">Pilih {cfg.label.toLowerCase()}</label>
              <input
                id={`brand-file-${kind}`}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="field"
                disabled={uploadingKind !== null}
                onChange={(e) => {
                  const picked = e.target.files?.[0] || null;
                  // Kosongkan nilai input agar memilih berkas yang sama lagi
                  // (mis. setelah gagal unggah) tetap memicu onChange.
                  e.target.value = "";
                  pickImage(kind, picked);
                }}
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary px-4"
                  disabled={!pending[kind] || uploadingKind !== null}
                  onClick={() => void uploadImage(kind)}
                >
                  {uploadingKind === kind ? "Mengunggah…" : `Unggah ${cfg.logosPreview ? "Logo" : "Gambar"}`}
                </button>
                {customFlags[kind] && (
                  <button
                    type="button"
                    className="btn-secondary px-4"
                    disabled={uploadingKind !== null}
                    onClick={() => setRemoveTarget(kind)}
                  >
                    Hapus (Pakai Bawaan)
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={removeTarget !== null}
        title={`Hapus ${removeTarget ? IMAGE_KINDS[removeTarget].label : ""} Kustom`}
        message={`Gambar kustom akan dihapus dari penyimpanan dan tampilan bawaan dipakai kembali untuk semua pengguna. Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel="Ya, Hapus"
        tone="danger"
        busy={removing}
        onCancel={() => { if (!removing) setRemoveTarget(null); }}
        onConfirm={() => void confirmRemove()}
      />
    </section>
  );
}
