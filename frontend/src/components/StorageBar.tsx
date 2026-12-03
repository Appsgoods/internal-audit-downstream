// Bar storage — placeholder, aktif penuh di Langkah 4
export default function StorageBar() {
  return (
    <div className="card">
      <div className="text-sm font-medium mb-2">Storage (R2 + D1)</div>
      <div className="w-full bg-slate-200 rounded-full h-3">
        <div className="bg-teal-500 h-3 rounded-full" style={{ width: '0%' }}></div>
      </div>
      <div className="text-xs text-slate-500 mt-1">0 MB dari 10 GB — aktif di Langkah 4</div>
    </div>
  );
}
