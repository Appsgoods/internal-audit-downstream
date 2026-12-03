// Detail temuan — termasuk action plan (read only di Langkah 1)
import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import Header from '../components/Header';
import { api } from '../lib/api';

export default function FindingDetail() {
  const { id } = useParams();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api(`/api/findings/${id}`)
      .then(setData)
      .catch(e => setErr(e.message));
  }, [id]);

  return (
    <div>
      <Header />
      <main className="max-w-3xl mx-auto p-4 space-y-3">
        <Link to="/findings" className="text-sm text-teal-700">← Kembali</Link>
        {err && <div className="card text-red-600">{err}</div>}
        {!data && !err && <div className="card text-slate-500">Memuat...</div>}
        {data && (
          <>
            <div className="card">
              <div className="text-xs text-slate-500">{data.finding.nomor}</div>
              <h1 className="text-xl font-bold">{data.finding.judul}</h1>
              <div className="flex gap-2 mt-2 text-xs">
                <span className="px-2 py-1 rounded bg-slate-100">{data.finding.status}</span>
                <span className="px-2 py-1 rounded bg-slate-100">{data.finding.prioritas}</span>
              </div>
              <div className="mt-3 space-y-2 text-sm">
                <div><span className="font-medium">Deskripsi:</span> {data.finding.deskripsi || '-'}</div>
                {data.finding.faktor_penyebab && <div><span className="font-medium">Faktor Penyebab:</span> {data.finding.faktor_penyebab}</div>}
                {data.finding.indikasi_risiko && <div><span className="font-medium">Indikasi Risiko:</span> {data.finding.indikasi_risiko}</div>}
                {data.finding.rekomendasi && <div><span className="font-medium">Rekomendasi:</span> {data.finding.rekomendasi}</div>}
                <div className="text-xs text-slate-500">Dibuat oleh: {data.finding.creator_nama} pada {data.finding.created_at}</div>
              </div>
            </div>

            <div className="card">
              <h2 className="font-semibold mb-2">Action Plan ({data.action_plans.length})</h2>
              {data.action_plans.length === 0 && (
                <div className="text-sm text-slate-500">Belum ada action plan</div>
              )}
              <div className="space-y-2">
                {data.action_plans.map((ap: any) => (
                  <div key={ap.id} className="border border-slate-200 rounded-lg p-3">
                    <div className="font-medium text-sm">{ap.tindakan}</div>
                    <div className="text-xs text-slate-600 mt-1">
                      PIC: {ap.pic_nama} • Jenis: {ap.jenis} • Target: {ap.target_tanggal}
                    </div>
                    <div className="mt-1">
                      <span className="text-xs px-2 py-1 rounded bg-slate-100">{ap.status}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 text-xs text-slate-500">
                Komen, upload bukti, dan verifikasi aktif di Langkah 2.
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
