import { Link } from "react-router-dom";
import type { User } from "../types";

type GuideStep = {
  title: string;
  description: string;
};

const PIC_STEPS: GuideStep[] = [
  {
    title: "Cari temuan yang ditugaskan kepada Anda",
    description:
      "Buka Daftar Temuan, lalu pilih baris temuan untuk melihat deskripsi, rekomendasi auditor, PIC, dan tanggal target. Anda juga bisa membuka temuan dari notifikasi.",
  },
  {
    title: "Mulai dan kerjakan tindak lanjut",
    description:
      "Baca tindakan yang diminta dan mulai pekerjaan dengan memilih “Mulai tindak lanjut”. Status berubah menjadi sedang dikerjakan. Jika perlu klarifikasi, tulis komentar pada temuan atau tindak lanjut yang sesuai.",
  },
  {
    title: "Lampirkan bukti pekerjaan",
    description:
      "Pada tindak lanjut yang sesuai, pilih “Tambah bukti”. Format yang didukung adalah PDF, JPG, dan PNG, dengan ukuran maksimal 10 MB per file. Pastikan bukti jelas dan mendukung tindakan yang sudah dilakukan.",
  },
  {
    title: "Kirim hasil untuk diperiksa",
    description:
      "Setelah ada minimal satu bukti, pilih “Kirim ke auditor”. Status akan menunggu pemeriksaan. Jika auditor meminta perbaikan, baca catatannya, lanjutkan pekerjaan, tambahkan bukti bila perlu, lalu kirim kembali.",
  },
];

const AUDITOR_STEPS: GuideStep[] = [
  {
    title: "Pantau pekerjaan dari Dashboard",
    description:
      "Gunakan ringkasan seperti “Belum selesai”, “Lewat tenggat”, dan “Menunggu pemeriksaan” untuk menemukan pekerjaan yang perlu ditindaklanjuti. Pilih kartu untuk membuka daftar temuan terkait.",
  },
  {
    title: "Buat temuan dan tetapkan PIC",
    description:
      "Di Daftar Temuan, pilih “Tambah Temuan”. Isi informasi laporan, perusahaan, judul, deskripsi, rekomendasi, risiko, dan prioritas; lalu pilih PIC serta tanggal target sebelum menyimpan.",
  },
  {
    title: "Tinjau hasil dan bukti",
    description:
      "Buka temuan berstatus menunggu pemeriksaan. Baca tindakan PIC, tanggal target, dan bukti yang dilampirkan melalui “Buka File”. Gunakan komentar untuk meminta penjelasan atau mendiskusikan tindak lanjut.",
  },
  {
    title: "Setujui atau minta perbaikan",
    description:
      "Jika hasil dan buktinya memadai, pilih “Setujui hasil”. Jika belum, tulis catatan perbaikan yang spesifik sebelum memilih “Minta perbaikan”. PIC dapat memperbarui tindak lanjut lalu mengirimnya kembali.",
  },
];

function StepList({ steps }: { steps: GuideStep[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((step, index) => (
        <li key={step.title} className="flex gap-4 rounded-xl border border-white/[0.07] bg-black/20 p-4">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-teal-300/20 bg-teal-300/[0.08] text-sm font-bold text-teal-200">
            {index + 1}
          </span>
          <div>
            <h4 className="font-semibold text-white">{step.title}</h4>
            <p className="mt-1 text-sm leading-6 text-slate-400">{step.description}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function GuideSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="glass-panel rounded-2xl p-5 sm:p-6">
      <h3 className="mb-4 text-lg font-bold text-white">{title}</h3>
      {children}
    </section>
  );
}

export default function Guide({ user }: { user: User }) {
  const showPicGuide = user.role === "PIC" || user.role === "Admin";
  const showAuditorGuide = user.role === "Auditor" || user.role === "Admin";

  return (
    <div className="mx-auto max-w-5xl space-y-5 animate-fadeIn">
      <section className="relative overflow-hidden rounded-3xl border border-teal-300/15 bg-gradient-to-br from-[#0d1f2d] via-[#103744] to-[#0f766e]/70 p-6 shadow-[0_18px_50px_rgba(0,0,0,0.25)] sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-20 h-64 w-64 rounded-full bg-teal-300/10 blur-3xl" />
        <div className="relative">
          <p className="text-[10px] font-bold uppercase tracking-[.22em] text-teal-200">Panduan penggunaan IA-DS</p>
          <h2 className="mt-2 text-2xl font-black tracking-tight text-white sm:text-3xl">
            {user.role === "PIC" ? "Panduan untuk PIC" : user.role === "Auditor" ? "Panduan untuk Auditor" : "Panduan PIC & Auditor"}
          </h2>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">
            Ikuti langkah sesuai peran Anda untuk menemukan temuan, mengelola tindak lanjut, berbagi bukti, dan memastikan hasil pemeriksaan tercatat dengan jelas.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link to="/findings" className="rounded-xl bg-teal-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-teal-400">
              Buka daftar temuan
            </Link>
            <Link to="/" className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2.5 text-sm font-semibold text-slate-100 transition hover:bg-white/10">
              Kembali ke Dashboard
            </Link>
          </div>
        </div>
      </section>

      <GuideSection title="Mulai dari sini">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-white/[0.07] bg-black/20 p-4">
            <p className="text-sm font-bold text-white">1. Buka temuan</p>
            <p className="mt-1 text-sm leading-5 text-slate-400">Pilih menu Temuan. Klik baris temuan di mana saja untuk membuka detailnya.</p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-black/20 p-4">
            <p className="text-sm font-bold text-white">2. Baca status</p>
            <p className="mt-1 text-sm leading-5 text-slate-400">Status memberi tahu siapa yang perlu bertindak berikutnya.</p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-black/20 p-4">
            <p className="text-sm font-bold text-white">3. Catat komunikasi</p>
            <p className="mt-1 text-sm leading-5 text-slate-400">Gunakan komentar di dalam detail agar diskusi terkait temuan tetap mudah ditelusuri.</p>
          </div>
        </div>
      </GuideSection>

      {showPicGuide && (
        <GuideSection title="Alur kerja PIC">
          <StepList steps={PIC_STEPS} />
        </GuideSection>
      )}

      {showAuditorGuide && (
        <GuideSection title="Alur kerja Auditor">
          <StepList steps={AUDITOR_STEPS} />
        </GuideSection>
      )}

      <GuideSection title="Arti status tindak lanjut">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["Belum dimulai", "PIC belum memulai pekerjaan."],
            ["Sedang dikerjakan", "PIC sedang menindaklanjuti."],
            ["Menunggu pemeriksaan", "PIC sudah mengirim hasil; auditor perlu memeriksa."],
            ["Perlu perbaikan", "Auditor memberi catatan dan PIC perlu menindaklanjuti."],
            ["Selesai diverifikasi", "Auditor sudah menyetujui hasil tindak lanjut."],
          ].map(([label, description]) => (
            <div key={label} className="rounded-xl border border-white/[0.07] bg-black/20 p-4">
              <p className="text-sm font-semibold text-teal-100">{label}</p>
              <p className="mt-1 text-sm leading-5 text-slate-400">{description}</p>
            </div>
          ))}
        </div>
      </GuideSection>

      <section className="rounded-2xl border border-amber-300/15 bg-amber-300/[0.05] p-5">
        <h3 className="font-bold text-amber-100">Agar tindak lanjut berjalan lancar</h3>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-5 text-slate-300">
          <li>PIC: lampirkan bukti yang relevan sebelum mengirim hasil untuk diperiksa.</li>
          <li>Auditor: tulis catatan perbaikan yang spesifik agar PIC tahu tindakan berikutnya.</li>
          <li>Keduanya: periksa notifikasi dan gunakan komentar untuk klarifikasi yang terkait dengan temuan.</li>
          <li>Jika perubahan atau daftar tidak tampil, coba muat ulang halaman. Bila masalah berlanjut, sampaikan judul temuan dan pesan error kepada Admin.</li>
        </ul>
      </section>
    </div>
  );
}
