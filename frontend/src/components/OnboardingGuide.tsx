import { useEffect, useRef, useState } from "react";
import AppIcon, { type IconName } from "./icons";
import { useFocusTrap } from "../lib/focusTrap";
import type { User } from "../types";

type GuideStep = {
  icon: IconName;
  title: string;
  body: string;
  bullets: string[];
  tip?: string;
};

/**
 * Panduan first-open (_tampilan sekali per pengguna_).
 * Versi dinaikkan bila isi panduan berubah besar agar tampil lagi ke semua user.
 */
export const ONBOARDING_VERSION = "v1";

function storageKey(user: User): string {
  return `ia_ds_guide_${ONBOARDING_VERSION}_${user.role}_${user.id}`;
}

export function hasSeenOnboarding(user: User): boolean {
  try {
    return localStorage.getItem(storageKey(user)) === "done";
  } catch {
    return true; // penyimpanan tidak tersedia -> jangan ganggu pengguna
  }
}

export function markOnboardingSeen(user: User): void {
  try {
    localStorage.setItem(storageKey(user), "done");
  } catch {
    /* abaikan: panduan akan muncul lagi lain kali */
  }
}

function picSteps(firstName: string): GuideStep[] {
  return [
    {
      icon: "check",
      title: `Selamat datang, ${firstName}`,
      body: "IA-DS adalah aplikasi untuk menindaklanjuti temuan audit yang ditugaskan kepada Anda. Tugas Anda di sini sederhana: kerjakan tindakan perbaikannya, unggah buktinya, lalu kirim untuk diperiksa auditor.",
      bullets: [
        "Panduan singkat ini hanya muncul sekali, saat Anda pertama kali masuk.",
        "Butuh mengingat lagi? Klik tombol Panduan di kanan atas kapan saja.",
        "Semua aktivitas Anda tercatat otomatis di jejak audit sistem.",
      ],
      tip: "Anda tidak membuat temuan. Temuan dibuat auditor, lalu ditugaskan kepada PIC.",
    },
    {
      icon: "grid",
      title: "Dashboard adalah papan tugas Anda",
      body: "Kartu angka di atas bisa diklik dan langsung membuka daftar temuan sesuai kartu itu. Di bawahnya ada Worklist Saya — daftar tindakan Anda yang paling mendesak, diurutkan prioritasnya.",
      bullets: [
        "Overdue artinya tindakan sudah lewat target tanggal — kerjakan yang itu dulu.",
        "Tanda seperti +7 hari berarti sudah lewat target selama 7 hari.",
        "Banner kuning di atas muncul bila ada tindakan Anda yang overdue.",
      ],
      tip: "Mulai hari Anda dari Worklist Saya, bukan dari daftar temuan panjang.",
    },
    {
      icon: "list",
      title: "Menu Temuan hanya berisi tugas Anda",
      body: "Halaman Temuan hanya menampilkan temuan yang ditugaskan kepada Anda. Cari berdasarkan No. Laporan, judul, atau nama PT, saring dengan filter Status, lalu klik Detail untuk membuka satu temuan secara lengkap.",
      bullets: [
        "Open = temuan baru masuk. In Progress = sedang Anda kerjakan.",
        "Menunggu Verifikasi = sudah Anda kirim, menunggu diperiksa auditor.",
        "Perlu Perbaikan = auditor meminta perbaikan. Baca catatannya di halaman Detail.",
        "Closed = selesai dan sudah ditutup secara resmi.",
      ],
    },
    {
      icon: "clock",
      title: "Kerjakan action plan Anda dengan urutan ini",
      body: "Di halaman Detail, cari bagian PIC, Tindak Lanjut & Bukti. Hanya action plan atas nama Anda yang bisa Anda ubah — yang atas nama PIC lain tidak bisa.",
      bullets: [
        "Langkah 1 — Klik Mulai / Proses (status berubah menjadi Jalan).",
        "Langkah 2 — Unggah bukti pekerjaannya.",
        "Langkah 3 — Klik Kirim Verifikasi bila tindakan sudah benar-benar selesai.",
        "Urutan statusnya: Belum Jalan → Jalan → Selesai (terkirim) → Terverifikasi.",
      ],
      tip: "Baca dulu Deskripsi Temuan dan Rekomendasi di bagian Ringkasan sebelum bertindak.",
    },
    {
      icon: "upload",
      title: "Bukti yang baik menentukan hasil verifikasi",
      body: "Bukti adalah penentu utama lolos atau tidaknya verifikasi. Unggah berkas yang membuktikan tindakan benar-benar selesai, bukan sekadar rencana.",
      bullets: [
        "Format yang diterima: PDF, Word, Excel, PowerPoint, atau gambar — maksimal 10 MB, serta video MP4/WebM/MOV dan rekaman audio MP3/WAV/M4A/OGG sampai 100 MB.",
        "Contoh bukti yang kuat: dokumen yang sudah terbit, foto sesudah perbaikan, tangkapan layar sistem.",
        "Klik Buka pada berkas untuk memeriksanya sebelum mengirim.",
        "Jangan klik Kirim Verifikasi sebelum bukti terunggah.",
      ],
    },
    {
      icon: "bell",
      title: "Setelah dikirim, pantau hasilnya",
      body: "Auditor akan memeriksa bukti Anda, lalu status dan catatan pada action plan Anda berubah. Ikon lonceng di kanan atas memberi tahu tugas baru dan hasil verifikasi.",
      bullets: [
        "Terverifikasi = tindakan selesai, tinggal menunggu temuan menjadi Closed.",
        "Perlu Perbaikan = baca Catatan auditor, lengkapi bukti, lalu kirim ulang.",
        "Gunakan kolom Diskusi di halaman Detail untuk bertanya atau menjelaskan.",
      ],
      tip: "Selesai — selamat bekerja. Tombol Panduan di atas selalu ada bila Anda lupa.",
    },
  ];
}

function auditorSteps(firstName: string): GuideStep[] {
  const steps: GuideStep[] = [
    {
      icon: "shieldCheck",
      title: `Selamat datang, ${firstName}`,
      body: "Sebagai Auditor, alur Anda di IA-DS adalah: buat temuan → tetapkan PIC dan target tanggal → periksa bukti tindak lanjut → verifikasi atau kembalikan → temuan ditutup. Panduan singkat ini menjelaskan tiap langkahnya.",
      bullets: [
        "PIC hanya melihat temuan yang ditugaskan kepadanya, bukan seluruh temuan.",
        "Setiap perubahan tercatat di Jejak Audit dan Riwayat Aktivitas temuan.",
        "Panduan ini tampil sekali; buka lagi kapan pun lewat tombol Panduan di atas.",
      ],
    },
    {
      icon: "grid",
      title: "Dashboard adalah alat pemantauan Anda",
      body: "Kartu KPI bisa diklik untuk langsung membuka daftar temuan sesuai kartu tersebut. Angka di sini adalah angka Anda — jumlah yang sama dengan isi daftar, bukan hiasan.",
      bullets: [
        "Banner kuning menunjukkan tindakan yang overdue; klik Lihat untuk menagihnya.",
        "Worklist Prioritas menampilkan nama PIC agar Anda mudah menindaklanjuti yang tersendat.",
        "Laporan Snapshot Cut-off adalah potret akhir bulan dan tidak berubah mengikuti status sesudahnya. Klik bulan atau angka untuk melihat data sumbernya.",
        "Analisis & Distribusi (bagian bawah, tertutup) berisi distribusi, tren penyelesaian, dan kinerja PIC. Tombol Unduh PPT Eksekutif menyiapkan materi rapat komite.",
      ],
    },
    {
      icon: "plus",
      title: "Buat temuan: manual atau import massal",
      body: "Cara manual: menu Temuan → Tambah Temuan. Cara massal untuk banyak temuan sekaligus: menu Import Temuan dari berkas Excel/CSV.",
      bullets: [
        "Isi wajib: No. Laporan, Periode, PT, Judul, Deskripsi, Rekomendasi, PIC, dan Target Tanggal.",
        "Prioritas Tinggi = segera ditindaklanjuti. Sedang = sesuai target yang disepakati. Rendah = siklus perbaikan berikutnya.",
        "Satu temuan baru otomatis mendapat satu action plan untuk satu PIC. Tambah atau pecah action plan di halaman Detail bila penanggung jawabnya banyak.",
      ],
      tip: "Pastikan PIC dan target tanggal benar sebelum Simpan — keduanya melekat pada action plan.",
    },
    {
      icon: "list",
      title: "Halaman Detail adalah ruang kerja satu temuan",
      body: "Klik Detail pada daftar untuk membuka temuan secara utuh. Chip bagian di atas detail melompat langsung ke Ringkasan, Verifikasi, Action Plan, Riwayat, Versi, dan Diskusi.",
      bullets: [
        "Progress verifikasi menunjukkan berapa action plan sudah Terverifikasi dari seluruhnya.",
        "Klik Buka pada bukti untuk memeriksanya; gambar tampil sebagai thumbnail.",
        "Salin Tautan membagikan tautan langsung ke temuan ini. Cetak membuat versi kertasnya.",
        "Riwayat Versi (khusus non-PIC) menyimpan snapshot setiap kali temuan diubah.",
      ],
    },
    {
      icon: "check",
      title: "Verifikasi bukti, jangan asal klik",
      body: "Bila PIC mengirim tindak lanjut (status Selesai), tombol Verifikasi dan Kembalikan muncul pada action plan tersebut. Periksa buktinya terlebih dahulu sebelum memutuskan.",
      bullets: [
        "Verifikasi hanya bila bukti sesuai tindakan, lengkap, dan jelas terbaca.",
        "Bila belum cukup, klik Kembalikan dan tulis catatan perbaikan yang spesifik: apa yang kurang, apa yang harus dilengkapi.",
        "Catatan yang jelas membuat PIC bisa langsung memperbaiki tanpa bolak-balik diskusi.",
        "Anda tidak dapat memverifikasi action plan atas nama Anda sendiri.",
      ],
    },
    {
      icon: "lock",
      title: "Menutup temuan adalah langkah terakhir",
      body: "Temuan dinyatakan selesai lewat tombol Verifikasi & Tutup pada panel Verifikasi Temuan di halaman Detail.",
      bullets: [
        "Tombol itu aktif hanya setelah semua action plan berstatus Terverifikasi.",
        "Minta Revisi digunakan untuk mengubah isi temuan dan mengembalikan action plan yang sedang menunggu verifikasi.",
        "Admin memiliki tombol Tutup Manual sebagai jalan terakhir bila memang diperlukan.",
      ],
      tip: "Bila satu action plan masih diperbaiki PIC, temuan memang belum boleh ditutup.",
    },
    {
      icon: "history",
      title: "Jejak audit, ekspor, dan notifikasi",
      body: "Menu Jejak Audit merekam siapa melakukan apa dan kapan — termasuk No. Laporan dan judul temuan terkait — untuk kebutuhan pemeriksaan internal dan eksternal.",
      bullets: [
        "Cari jejak berdasarkan No. Laporan, judul, nama pengguna, atau jenis aksi.",
        "Ikon lonceng di atas memberi tahu pengiriman tindak lanjut baru dari PIC.",
        "Pada halaman Temuan, Unduh CSV mengikuti filter aktif untuk rekap cepat. Unduh Action Plan dan Unduh Overdue khusus untuk rekap tindak lanjut.",
      ],
    },
  ];
  return steps;
}

const ADMIN_STEP: GuideStep = {
  icon: "sliders",
  title: "Khusus Admin: kelola sistem",
  body: "Menu Admin adalah ruang kendali Anda: pengguna, data master PT, penetapan PIC massal, backup bukti, dan zona berbahaya.",
  bullets: [
    "Setujui pendaftaran PIC baru, aktifkan/nonaktifkan pengguna, dan atur peran mereka.",
    "Penetapan PIC Massal: tugaskan PIC untuk temuan hasil import berlabel Belum Ditentukan.",
    "Backup & Penyimpanan Bukti: unduh ZIP berisi bukti terlebih dahulu, baru berkas terpilih boleh dihapus.",
    "Zona Berbahaya menghapus semua temuan secara massal — gunakan hanya bila sangat yakin.",
  ],
};

export default function OnboardingGuide({ user, onClose }: { user: User; onClose: () => void }) {
  const firstName = user.nama.split(/\s+/).filter(Boolean)[0] ?? user.nama;
  const steps = [
    ...(user.role === "PIC" ? picSteps(firstName) : auditorSteps(firstName)),
    ...(user.role === "Admin" ? [ADMIN_STEP] : []),
  ];
  const isPic = user.role === "PIC";
  const [index, setIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(true, dialogRef);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const step = steps[index];
  const isFirst = index === 0;
  const isLast = index === steps.length - 1;

  return (
    <div className="fixed inset-0 z-[140] flex items-end justify-center p-0 print:hidden sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-desc"
        className="animate-fadeIn relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-surface shadow-pop sm:rounded-3xl"
      >
        {/* Kepala */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-teal-400/40 bg-teal-400/10 px-2.5 py-1 text-xs font-bold text-teal-200">
              {isPic ? "Panduan PIC" : user.role === "Admin" ? "Panduan Auditor & Admin" : "Panduan Auditor"}
            </span>
            <span className="text-xs font-semibold text-slate-400 tabular-nums">
              Langkah {index + 1} dari {steps.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 transition-colors hover:bg-white/10"
          >
            <AppIcon name="x" className="h-5 w-5" />
          </button>
        </div>

        {/* Kemajuan */}
        <div className="h-1 bg-white/[0.06]" aria-hidden="true">
          <div
            className="h-full bg-teal-400 transition-all duration-300"
            style={{ width: `${((index + 1) / steps.length) * 100}%` }}
          />
        </div>

        {/* Isi langkah */}
        <div className="overflow-y-auto px-5 py-6 sm:px-6" key={index}>
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-teal-400/30 bg-teal-400/10 text-teal-200">
            <AppIcon name={step.icon} className="h-6 w-6" />
          </div>
          <h2 id="onboarding-title" className="text-xl font-bold leading-snug text-white">
            {step.title}
          </h2>
          <p id="onboarding-desc" className="mt-2 text-sm leading-relaxed text-slate-300">
            {step.body}
          </p>
          <ul className="mt-4 space-y-2.5">
            {step.bullets.map((b) => (
              <li key={b} className="flex gap-2.5 text-sm leading-relaxed text-slate-200">
                <AppIcon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
          {step.tip && (
            <div className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3.5 text-sm leading-relaxed text-amber-100">
              <strong className="font-bold">Ingat: </strong>
              {step.tip}
            </div>
          )}
        </div>

        {/* Titik navigasi */}
        <div className="flex items-center justify-center gap-1 px-5 pt-1" aria-label="Pilih langkah panduan">
          {steps.map((s, i) => (
            <button
              key={s.title}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Ke langkah ${i + 1}: ${s.title}`}
              aria-current={i === index ? "step" : undefined}
              className="flex h-8 w-8 items-center justify-center rounded-full"
            >
              <span
                className={`block rounded-full transition-all ${
                  i === index ? "h-2.5 w-6 bg-teal-300" : i < index ? "h-2.5 w-2.5 bg-teal-500/60" : "h-2.5 w-2.5 bg-white/20"
                }`}
              />
            </button>
          ))}
        </div>

        {/* Kaki / tombol aksi */}
        <div className="flex items-center gap-2 border-t border-white/[0.06] bg-black/20 px-5 py-4 sm:px-6">
          {!isLast ? (
            <button type="button" onClick={onClose} className="btn-ghost px-3">
              Lewati panduan
            </button>
          ) : (
            <span className="flex-1 text-xs leading-relaxed text-slate-400">
              Panduan ini hanya muncul sekali. Klik <strong className="text-slate-200">Panduan</strong> di atas untuk melihatnya lagi.
            </span>
          )}
          <div className="ml-auto flex gap-2">
            {!isFirst && (
              <button type="button" onClick={() => setIndex((i) => Math.max(0, i - 1))} className="btn-secondary px-4">
                Kembali
              </button>
            )}
            {isLast ? (
              <button type="button" onClick={onClose} className="btn-primary px-5">
                <AppIcon name="check" className="h-4 w-4" />
                {isPic ? "Mulai, saya paham" : "Selesai, saya paham"}
              </button>
            ) : (
              <button type="button" onClick={() => setIndex((i) => Math.min(steps.length - 1, i + 1))} className="btn-primary px-5">
                Lanjut
                <AppIcon name="arrowRight" className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
