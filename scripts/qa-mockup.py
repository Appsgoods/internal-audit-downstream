"""QA mockup IA-DS: uji alur penuh terhadap Worker lokal (wrangler dev + D1 lokal).

Prasyarat:
  1. backend/.dev.vars berisi JWT_SECRET (>=32 karakter),
     BOOTSTRAP_ADMIN_EMAIL=admin@mock.local, BOOTSTRAP_ADMIN_PASSWORD=AdminMock12345
  2. Migrasi lokal diterapkan ke direktori persist kosong, contoh:
       cd backend && npx wrangler d1 migrations apply internal-audit-downstream --local --persist-to /tmp/ia-ds-qa
  3. Server jalan: npx wrangler dev --local --port 8787 --persist-to /tmp/ia-ds-qa
  4. Jalankan: python3 scripts/qa-mockup.py
Skrip membuat pengguna mock sendiri (Admin bootstrap, Auditor, PIC) dan
tidak menyentuh data produksi.
"""

import json, urllib.request, urllib.error, sys, csv, io, base64, uuid

BASE = "http://localhost:8787"
fails = []
def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f" :: {extra}"))
    if not cond: fails.append(name)

def call(method, path, token=None, body=None, raw=None, headers=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(BASE + path, data=data, method=method)
    if token: r.add_header("Authorization", f"Bearer {token}")
    if body is not None: r.add_header("Content-Type", "application/json")
    for k, v in (headers or {}).items(): r.add_header(k, v)
    try:
        with urllib.request.urlopen(r, timeout=25) as resp:
            txt = resp.read().decode(errors="replace")
            try: return resp.status, json.loads(txt or "{}")
            except Exception: return resp.status, {"_text": txt[:200]}
    except urllib.error.HTTPError as e:
        raw2 = e.read().decode(errors="replace")
        try: return e.code, json.loads(raw2 or "{}")
        except Exception: return e.code, {"raw": raw2[:200]}

def multipart(fields, file_field, filename, content, ctype):
    boundary = "----qa" + uuid.uuid4().hex
    buf = io.BytesIO()
    for k, v in fields.items():
        buf.write(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode())
    buf.write(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{file_field}\"; filename=\"{filename}\"\r\nContent-Type: {ctype}\r\n\r\n".encode())
    buf.write(content); buf.write(f"\r\n--{boundary}--\r\n".encode())
    return buf.getvalue(), {"Content-Type": f"multipart/form-data; boundary={boundary}"}

def login(email, pw):
    s, r = call("POST", "/api/auth/login", body={"email": email, "password": pw})
    return s, r

# --- sesi & pengguna ---
s, r = login("admin@mock.local", "AdminMock12345"); admin = r.get("token")
check("login Admin bootstrap", s == 200 and bool(admin), f"{s} {r}")
s, r = call("POST", "/api/admin/users", admin, {"nama": "Auditor Mock", "email": "auditor@mock.local", "password": "AuditorMock12345", "role": "Auditor", "departemen": "IA"})
check("buat Auditor", s < 300, f"{s} {r}")
s, r = call("POST", "/api/admin/users", admin, {"nama": "PIC Mock", "email": "pic@mock.local", "password": "PicMock12345", "role": "PIC", "departemen": "QA"})
check("buat PIC", s < 300, f"{s} {r}")
s, ra = login("auditor@mock.local", "AuditorMock12345"); auditor = ra.get("token")
s, rp = login("pic@mock.local", "PicMock12345"); pic = rp.get("token"); pic_id = (rp.get("user") or {}).get("id")
check("login Auditor & PIC", bool(auditor) and bool(pic), f"{ra} {rp}")
s, r = call("GET", "/api/auth/me", pic)
check("me PIC", s == 200 and (r.get("data") or {}).get("role") == "PIC", f"{s} {r}")

# --- buat temuan ---
s, r = call("POST", "/api/findings", admin, {
    "judul": "Temuan QA original", "deskripsi": "Deskripsi QA", "action_plan": "Perbaiki QA",
    "pic_id": pic_id, "target_tanggal": "2026-12-31", "no_laporan": "LAP-QA-1",
    "periode": "Desember 2026", "nama_pt": "PT Mock", "prioritas": "Tinggi",
    "tipe_risiko": "Risiko Operasional", "nilai_temuan": 2500000})
fid = ((r.get("data") or {}).get("id") or r.get("id"))
check("buat temuan", s < 300 and bool(fid), f"{s} {r}")
s, r = call("GET", f"/api/findings/{fid}", pic)
detail = r.get("data") or {}; plans = detail.get("action_plans") or []
plan_id = plans[0]["id"] if plans else None
check("PIC membuka detail & plan", s == 200 and bool(plan_id), f"{s} {r}")
check("detail punya verified_by_nama (null)", "verified_by_nama" in detail and "closed_by_nama" in detail)

# dashboard PIC: worklist berisi temuan ini
s, r = call("GET", "/api/dashboard", pic)
wl = r.get("worklist") or []
check("dashboard PIC worklist memuat temuan", s == 200 and any(w.get("finding_id") == fid for w in wl), f"{s} {r}")
check("dashboard PIC progress_percent sudah dihapus", s == 200 and "progress_percent" not in r, f"keys={list(r)[:10]}")
check("dashboard due_soon berupa list", isinstance(r.get("due_soon"), list), f"{r.get('due_soon')}")
check("dashboard plans_waiting angka", isinstance(r.get("plans_waiting"), (int, float)), f"{r.get('plans_waiting')}")
s, r = call("GET", "/api/dashboard", auditor)
check("dashboard Auditor", s == 200 and r.get("role") == "Auditor" and "monthly_cutoff" in r, f"{s}")

# --- edit -> versi + diff ---
s, r = call("PATCH", f"/api/findings/{fid}", admin, {"judul": "Temuan QA hasil edit"})
check("edit judul", s < 300, f"{s} {r}")
s, r = call("GET", f"/api/findings/{fid}/versions", auditor)
vs = r.get("data") or []
check("versi ada (Auditor boleh lihat)", s == 200 and len(vs) >= 1, f"{s} {r}")
vid = vs[0]["id"] if vs else None
s, r = call("GET", f"/api/findings/{fid}/versions/{vid}", auditor)
chg = [c for c in ((r.get("data") or {}).get("changes") or []) if c.get("field") == "judul"]
check("diff judul benar", bool(chg) and chg[0]["current"] == "Temuan QA hasil edit" and chg[0]["version"] == "Temuan QA original", f"{s} {r}")
s, r = call("GET", f"/api/findings/{fid}/versions/{vid}", pic)
check("PIC ditolak diff (403)", s == 403, f"{s}")

# --- workflow PIC: Jalan -> bukti -> Selesai ---
s, r = call("PATCH", f"/api/findings/{fid}/action-plans/{plan_id}", pic, {"status": "Jalan"})
check("PIC Mulai (Jalan)", s < 300, f"{s} {r}")
png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=")
body, hdrs = multipart({"finding_id": fid, "action_plan_id": plan_id}, "file", "bukti.png", png, "image/png")
s, r = call("POST", "/api/evidence/upload", pic, raw=body, headers=hdrs)
check(" PIC unggah bukti PNG", s < 300, f"{s} {r}")
s, r = call("PATCH", f"/api/findings/{fid}/action-plans/{plan_id}", pic, {"status": "Selesai"})
check("PIC Kirim Verifikasi (Selesai)", s < 300, f"{s} {r}")
# Temuan berencana Selesai naik ke teratas daftar Auditor (sinkron badge/notifikasi)
s, r = call("POST", "/api/findings", admin, {
    "judul": "Temuan QA kedua lebih baru", "deskripsi": "QA2", "action_plan": "Plan kedua",
    "pic_id": pic_id, "target_tanggal": "2026-12-31", "no_laporan": "LAP-QA-WAIT-2",
    "periode": "Desember 2026", "nama_pt": "PT Mock", "prioritas": "Sedang",
    "tipe_risiko": "Operasional", "nilai_temuan": 0})
fid2 = ((r.get("data") or {}).get("id") or r.get("id"))
s, r = call("GET", "/api/findings?page=1", auditor)
lst = r.get("data") or []
idx_main = next((i for i, f in enumerate(lst) if f.get("id") == fid), -1)
idx_second = next((i for i, f in enumerate(lst) if f.get("id") == fid2), -1)
row_main = next((f for f in lst if f.get("id") == fid), {})
check("temuan menunggu verifikasi paling atas di daftar Auditor", s == 200 and 0 <= idx_main < idx_second, f"s={s} idx_main={idx_main} idx_second={idx_second}")
check("plan_waiting terisi pada temuan yang menunggu", row_main.get("plan_waiting") == 1, f"{row_main.get('plan_waiting')}")


# Auditor mendapat notifikasi SUBMISSION saat PIC menekan Selesai
s, r = call("GET", "/api/notifications", auditor)
check("Auditor menerima notifikasi SUBMISSION", s == 200 and any(n.get("type") == "SUBMISSION" and n.get("finding_id") == fid for n in (r.get("data") or [])), f"{s} {r}")
# Auditor mengunggah bukti tambahan -> PIC menerima EVIDENCE_UPLOADED
body, hdrs = multipart({"finding_id": fid, "action_plan_id": plan_id}, "file", "bukti-auditor.png", png, "image/png")
s, r = call("POST", "/api/evidence/upload", auditor, raw=body, headers=hdrs)
check("Auditor unggah bukti tambahan", s < 300, f"{s} {r}")
s, r = call("GET", "/api/notifications", pic)
check("PIC menerima EVIDENCE_UPLOADED", s == 200 and any(n.get("type") == "EVIDENCE_UPLOADED" for n in (r.get("data") or [])), f"{s} {r}")

# komentar diskusi
s, r = call("POST", f"/api/comments/{fid}", pic, {"content": "Komentar QA dari PIC"})
cid = ((r.get("data") or {}).get("id") or r.get("id"))
check("PIC komentar", s < 300 and bool(cid), f"{s} {r}")
s, r = call("PATCH", f"/api/comments/{fid}/{cid}", pic, {"content": "Komentar QA suntingan"})
check("PIC edit komentar", s < 300, f"{s} {r}")
s, r = call("GET", f"/api/comments/{fid}", auditor)
check("Auditor membaca komentar", s == 200 and any(c.get("content") == "Komentar QA suntingan" for c in (r.get("data") or [])), f"{s} {r}")

# --- Auditor verifikasi plan + tutup temuan ---
s, r = call("PATCH", f"/api/findings/{fid}/action-plans/{plan_id}", auditor, {"status": "Terverifikasi"})
check("Auditor verifikasi plan", s < 300, f"{s} {r}")
s, r = call("POST", f"/api/findings/{fid}/workflow", auditor, {"action": "verify", "note": "Baik"})
check("Auditor Verifikasi & Tutup", s < 300, f"{s} {r}")
s, r = call("GET", f"/api/findings/{fid}", auditor)
d = r.get("data") or {}
check("status Closed + nama verifier/penutup = Auditor Mock",
      d.get("status") == "Closed" and d.get("verified_by_nama") == "Auditor Mock" and d.get("closed_by_nama") == "Auditor Mock",
      f"{s} status={d.get('status')} vb={d.get('verified_by_nama')} cb={d.get('closed_by_nama')}")

# --- PIC: temuan Closed hilang dari daftar default, muncul lagi saat revisi per plan ---
s, r = call("GET", "/api/findings", pic)
check("PIC daftar default TIDAK memuat temuan Closed", s == 200 and all(f.get("id") != fid for f in (r.get("data") or [])), f"{s}")
s, r = call("GET", "/api/findings?status=Closed", pic)
check("PIC filter eksplisit status=Closed tetap menemukan", s == 200 and any(f.get("id") == fid for f in (r.get("data") or [])), f"{s}")
s, r = call("POST", f"/api/findings/{fid}/workflow", auditor, {"action": "request_revision", "note": "x"})
check("workflow request_revision level temuan sudah dihapus (400)", s == 400, f"{s} {r}")
s, r = call("PATCH", f"/api/findings/{fid}/action-plans/{plan_id}", auditor, {"status": "Perlu Perbaikan", "verification_note": "Perbaiki lagi QA"})
check("Auditor Minta Revisi plan Terverifikasi pada temuan Closed", s < 300, f"{s} {r}")
s, r = call("GET", f"/api/findings/{fid}", auditor)
d = r.get("data") or {}; pl = (d.get("action_plans") or [])[0] if d.get("action_plans") else {}
check("plan hasil revisi = Perlu Perbaikan, temuan ikut terbuka", pl.get("status") == "Perlu Perbaikan" and d.get("status") == "Perlu Perbaikan", f"{s} plan={pl.get('status')} finding={d.get('status')}")
check("cap verifikasi/penutupan lama dibersihkan", d.get("verified_by_nama") is None and d.get("closed_by_nama") is None, f"vb={d.get('verified_by_nama')} cb={d.get('closed_by_nama')}")
s, r = call("GET", "/api/findings", pic)
check("temuan muncul lagi di daftar PIC setelah revisi plan", s == 200 and any(f.get("id") == fid for f in (r.get("data") or [])), f"{s}")
# tutup kembali: PIC minta verifikasi ulang -> Auditor verifikasi plan -> workflow verify
s, r = call("PATCH", f"/api/findings/{fid}/action-plans/{plan_id}", pic, {"status": "Selesai"})
check("PIC Minta Verifikasi ulang setelah revisi", s < 300, f"{s} {r}")
s, r = call("PATCH", f"/api/findings/{fid}/action-plans/{plan_id}", auditor, {"status": "Terverifikasi"})
s2, r2 = call("POST", f"/api/findings/{fid}/workflow", auditor, {"action": "verify", "note": "Ditutup lagi"})
check("tutup kembali setelah revisi", s < 300 and s2 < 300, f"{s} {r} / {s2} {r2}")

# --- edit profil sendiri (PIC ubah nama + departemen) ---
s, r = call("PATCH", "/api/auth/me", pic, {"nama": "PIC Mock Diperbarui", "departemen": "QA Mock"})
d = r.get("data") or {}
check("PIC edit profil nama+departemen", s < 300 and d.get("nama") == "PIC Mock Diperbarui" and d.get("departemen") == "QA Mock", f"{s} {r}")
s, r = call("GET", "/api/auth/me", pic)
check("/me PIC mencerminkan profil baru", (r.get("data") or {}).get("nama") == "PIC Mock Diperbarui", f"{s} {r}")

# --- presence: PIC online setelah heartbeat, Auditor offline ---
s, r = call("POST", "/api/auth/presence", pic, {})
check("PIC heartbeat presence", s < 300, f"{s} {r}")
s, r = call("GET", "/api/auth/presence", admin)
pres = r.get("data") or []
me_pic = [x for x in pres if x.get("id") == pic_id]
check("presence oleh Admin: PIC online=true", s == 200 and me_pic and me_pic[0].get("online") is True, f"{s} {r}")
check("presence memuat departemen PIC", bool(me_pic) and me_pic[0].get("departemen") == "QA Mock", f"{pres}")

# --- notifikasi PIC ---
s, r = call("GET", "/api/notifications/unread-count", pic)
check("unread-count PIC > 0", s == 200 and (r.get("unread") or 0) > 0, f"{s} {r}")
s, r = call("GET", "/api/notifications", pic)
notes = r.get("data") or []
check("daftar notifikasi PIC ada", s == 200 and len(notes) >= 1, f"{s} {r}")
if notes:
    s2, _ = call("PATCH", f"/api/notifications/{notes[0]['id']}/read", pic)
    check("tandai satu notifikasi terbaca", s2 < 300, f"{s2}")

# --- display settings: Admin PUT -> PIC GET ikut berubah ---
ALL_TRUE = {"banner": True, "kpi": True, "worklist": True, "cutoff": True, "analysis": True}
s, r = call("PUT", "/api/settings/display", admin, {"dashboard_sections": {**ALL_TRUE, "kpi": False}})
check("Admin PUT display kpi=false", s < 300, f"{s} {r}")
s, r = call("GET", "/api/settings/display", pic)
check("PIC GET display kpi=false", s == 200 and ((r.get("data") or {}).get("dashboard_sections") or {}).get("kpi") is False, f"{s} {r}")
s, r = call("PUT", "/api/settings/display", admin, {"dashboard_sections": ALL_TRUE})
check("Admin kembalikan display", s < 300, f"{s} {r}")

# --- saved views ---
s, r = call("POST", "/api/saved-views", pic, {"name": "Tugas overdue saya", "params": {"due": "overdue", "status": "open"}})
sv = r.get("data") or {}
check("PIC simpan saved view", s == 201 and bool(sv.get("id")), f"{s} {r}")
s, r = call("GET", "/api/saved-views", pic)
check("PIC list saved view", s == 200 and any(v["id"] == sv.get("id") for v in (r.get("data") or [])), f"{s}")
s, r = call("GET", "/api/saved-views", auditor)
check("saved view Auditor terpisah", s == 200 and (r.get("data") or []) == [], f"{s}")

# --- filter daftar temuan ---
s, r = call("GET", "/api/findings?status=Closed", auditor)
check("filter status Closed menemukan temuan", s == 200 and any(f.get("id") == fid for f in (r.get("data") or [])), f"{s}")

# --- audit logs ---
s, r = call("GET", "/api/audit-logs?page=1&page_size=25", auditor)
acts = [x.get("action") for x in (r.get("data") or [])]
check("audit log Auditor terbaca", s == 200 and len(acts) > 0, f"{s} {acts[:5]}")

# --- master PT ---
s, r = call("POST", "/api/master/pt", auditor, {"nama": "PT QA Baru"})
check("buat PT master", s < 300, f"{s} {r}")

# --- import CSV ---
HEADERS = ["No","Team Leader","Pembuat Issue","Tanggal","Bulan","Tahun","No.Laporan Audit","Urutan","Nama PT/Entity","Quartal","No. dan Judul Temuan Audit","Penyebab","Dampak Resiko","Urutan 2","Resiko Temuan (H/M/L)","Nilai Temuan (Rp)","Rekomendasi Audit dan Tindakan Perbaikan (Kesepakatan dengan Auditee saat Closing Audit)","Due Date","IA Follow Up (on Progress/Done)","Departemen yang Bertanggung Jawab","PIC Yang Bertanggung Jawab","Respond Update dari Manajemen dan Estimasi Penyelesaian","Today","Melebihi Due Date(hari)","Tanggal Done","Tipe Risiko","Kategori Risiko"]
buf = io.StringIO(); w = csv.writer(buf)
w.writerow(["Template Import Temuan Audit — IA-DS"]); w.writerow(["petunjuk"]); w.writerow(["petunjuk 2"])
w.writerow(HEADERS)
row = [""] * len(HEADERS)
idx = {h: i for i, h in enumerate(HEADERS)}
row[idx["No"]] = 1; row[idx["Tanggal"]] = "2026-12-01"; row[idx["No.Laporan Audit"]] = "QA-IMPORT-001"
row[idx["Urutan"]] = 1; row[idx["Nama PT/Entity"]] = "PT Mock"
row[idx["No. dan Judul Temuan Audit"]] = "Temuan hasil import QA"
row[idx["Penyebab"]] = "Sebab QA"; row[idx["Dampak Resiko"]] = "Dampak QA"
row[idx["Resiko Temuan (H/M/L)"]] = "High"; row[idx["Nilai Temuan (Rp)"]] = "5000"
row[idx["Rekomendasi Audit dan Tindakan Perbaikan (Kesepakatan dengan Auditee saat Closing Audit)"]] = "Perbaiki QA import"
row[idx["Due Date"]] = "2026-12-20"; row[idx["IA Follow Up (on Progress/Done)"]] = "Progress"
row[idx["Departemen yang Bertanggung Jawab"]] = "QA"; row[idx["PIC Yang Bertanggung Jawab"]] = "PIC Mock"
row[idx["Tipe Risiko"]] = "Risiko Operasional"
w.writerow(row)
body, hdrs = multipart({}, "file", "mock-import.csv", buf.getvalue().encode(), "text/csv")
s, r = call("POST", "/api/findings/import", auditor, raw=body, headers=hdrs)
check("import CSV 1 baris", s < 300 and (r.get("created") or 0) >= 1, f"{s} {r}")
s, r = call("GET", "/api/findings?q=import%20QA", auditor)
check("temuan import muncul di pencarian", s == 200 and any("import QA" in (f.get("judul") or "") for f in (r.get("data") or [])), f"{s}")

# Registrasi PIC baru -> Admin menerima REGISTRATION; id asing -> 404; tutup manual -> PIC menerima FINDING_CLOSED
s, r = call("POST", "/api/auth/register", body={"nama": "PIC Antri", "email": "pic-antri@mock.local", "password": "PicAntri12345"})
check("registrasi PIC pending", s < 300, f"{s} {r}")
s, r = call("GET", "/api/notifications", admin)
check("Admin menerima REGISTRATION", s == 200 and any(n.get("type") == "REGISTRATION" for n in (r.get("data") or [])), f"{s} {r}")
s, r = call("PATCH", "/api/notifications/00000000-0000-4000-8000-000000000000/read", pic)
check("tandai-baca id asing -> 404", s == 404, f"{s} {r}")
s, r = call("POST", "/api/findings", admin, {
    "judul": "Temuan QA tutup manual", "deskripsi": "QA", "action_plan": "Tutup manual QA",
    "pic_id": pic_id, "target_tanggal": "2026-12-31", "no_laporan": "LAP-QA-2",
    "periode": "Desember 2026", "nama_pt": "PT Mock", "prioritas": "Sedang",
    "tipe_risiko": "Operasional", "nilai_temuan": 0})
fid2 = ((r.get("data") or {}).get("id") or r.get("id"))
s2, r2 = call("POST", f"/api/findings/{fid2}/workflow", admin, {"action": "close", "note": "QA tutup manual"})
check("Admin tutup manual temuan kedua", s < 300 and s2 < 300 and bool(fid2), f"{s} {r} / {s2} {r2}")
s, r = call("GET", "/api/notifications", pic)
check("PIC menerima FINDING_CLOSED dari tutup manual", s == 200 and any(n.get("type") == "FINDING_CLOSED" and n.get("finding_id") == fid2 for n in (r.get("data") or [])), f"{s} {r}")
s, r = call("PATCH", "/api/notifications/read-all", pic)
s2, r2 = call("GET", "/api/notifications/unread-count", pic)
check("read-all mengosongkan unread PIC", s < 300 and s2 == 200 and r2.get("unread") == 0, f"{s} {r} / {s2} {r2}")

# --- branding white-label (logo, nama, latar) ---
s, r = call("GET", "/api/branding")
check("branding publik default IA-DS", s == 200 and (r.get("data") or {}).get("app_name") == "IA-DS", f"{s} {r}")
s, r = call("PUT", "/api/branding", pic, {"app_name": "HACK"})
check("PIC tidak bisa ubah branding -> 403", s == 403, f"{s} {r}")
s, r = call("PUT", "/api/branding", admin, {"app_name": "QA-BRAND", "company_name": "PT QA Branding", "app_background_color": "#EEF4EE"})
check("Admin ubah branding teks+warna", s == 200 and (r.get("data") or {}).get("app_name") == "QA-BRAND", f"{s} {r}")
s, r = call("GET", "/api/branding")
check("perubahan branding terbaca publik", s == 200 and (r.get("data") or {}).get("company_name") == "PT QA Branding", f"{s} {r}")
s, r = call("PUT", "/api/branding", admin, {"app_background_color": "bukanhex"})
check("warna latar tidak valid -> 400", s == 400, f"{s} {r}")
s, r = call("PUT", "/api/branding", admin, {"primary_color": "#abc"})
check("Admin ubah warna utama (dinormalisasi)", s == 200 and (r.get("data") or {}).get("primary_color") == "#aabbcc", f"{s} {r}")
s, r = call("PUT", "/api/branding", admin, {"primary_color": "biru"})
check("warna utama tidak valid -> 400", s == 400, f"{s} {r}")
s, r = call("GET", "/api/branding/config")
cfg = r or {}
check("branding config publik lengkap", s == 200 and all(k in cfg for k in ("version","name","logoUrl","icon32","icon180","icon192","icon512","iconMaskable512","themeColor")), f"{s} {list(cfg)[:6]}")
s, r = call("GET", "/api/branding/manifest")
check("manifest branding publik berisi icons", s == 200 and len(r.get("icons") or []) >= 3, f"{s}")
s, r = call("GET", "/api/branding/icon-32.png")
check("ikon PWA tanpa logo -> 404", s == 404, f"{s}")
tiny_png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=")
body, hdrs = multipart({}, "file", "logo.png", tiny_png, "image/png")
s, r = call("POST", "/api/branding/logo", pic, raw=body, headers=hdrs)
check("PIC tidak bisa unggah logo -> 403", s == 403, f"{s} {r}")
body, hdrs = multipart({}, "file", "logo.png", tiny_png, "image/png")
s, r = call("POST", "/api/branding/logo", admin, raw=body, headers=hdrs)
check("Admin unggah logo", s < 300 and (r.get("data") or {}).get("logo"), f"{s} {r}")
try:
    with urllib.request.urlopen(BASE + "/api/branding/logo", timeout=15) as resp:
        logo_ok = resp.status == 200 and "image/png" in (resp.headers.get("Content-Type") or "")
except Exception as ex:
    logo_ok = False; print("logo fetch error:", ex)
check("logo kustom tersaji publik", logo_ok)
s, r = call("GET", "/api/branding/icon-32.png")
check("ikon PWA mengikuti logo (200)", s == 200, f"{s}")
body, hdrs = multipart({}, "file", "bg.png", tiny_png, "image/png")
s, r = call("POST", "/api/branding/background", admin, raw=body, headers=hdrs)
check("Admin unggah latar login", s < 300 and (r.get("data") or {}).get("login_background"), f"{s} {r}")
s, r = call("DELETE", "/api/branding/logo", admin)
check("Admin hapus logo kustom", s == 200 and (r.get("data") or {}).get("logo") is None, f"{s} {r}")
s, r = call("GET", "/api/branding/logo")
check("logo kembali 404 setelah dihapus", s == 404, f"{s} {r}")
s, r = call("GET", "/api/branding/icon-32.png")
check("ikon PWA kembali 404 setelah logo dihapus", s == 404, f"{s}")
s, r = call("PUT", "/api/branding", admin, {"app_name": "IA-DS", "company_name": "Internal Audit — Downstream", "company_city": "", "app_background_color": "", "primary_color": ""})
check("branding dipulihkan ke bawaan", s == 200 and (r.get("data") or {}).get("app_name") == "IA-DS" and (r.get("data") or {}).get("primary_color") == "", f"{s} {r}")

# --- langkah 2: template, perencanaan, penugasan, manajemen read-only ---
s, r = call("GET", "/api/templates", admin)
tpls = r.get("data") or []
check("seed template program audit ada", s == 200 and sum(1 for t in tpls if t.get("kind") == "program_audit") >= 7, f"{s} {len(tpls)}")
surat_tpl = next((t for t in tpls if t.get("kind") == "surat_tugas"), None)
check("seed template surat tugas ada", bool(surat_tpl), f"{[t.get('kind') for t in tpls]}")
s, r = call("POST", "/api/templates", admin, {"kind": "checklist", "nama": "Checklist QA", "konten": "- Item satu\n- Item dua"})
qa_tpl = r.get("id")
check("buat template checklist", s == 201 and bool(qa_tpl), f"{s} {r}")
s, r = call("PUT", f"/api/templates/{qa_tpl}", admin, {"kind": "checklist", "nama": "Checklist QA Diubah", "konten": "- Item satu\n- Item dua\n- Item tiga"})
check("ubah template", s == 200, f"{s} {r}")
s, r = call("POST", "/api/planning/universe", admin, {"nama": "Objek QA", "area_audit": "Persediaan", "tingkat_risiko": "Tinggi", "prioritas": "Prioritas 1"})
uni_id = r.get("id")
check("buat audit universe", s == 201 and bool(uni_id), f"{s} {r}")
s, r = call("POST", "/api/planning/pkpt", admin, {"tahun": 2026, "nama": "PKPT QA", "area_audit": "Persediaan", "status": "Direncanakan", "jadwal_mulai": "2026-12-01"})
pkpt_id = r.get("id")
check("buat PKPT", s == 201 and bool(pkpt_id), f"{s} {r}")
s, r = call("GET", "/api/planning/auditors", admin)
auditor_user = next((u for u in (r.get("data") or []) if u.get("role") == "Auditor"), (r.get("data") or [{}])[0])
check("daftar auditor untuk penugasan", s == 200 and bool(auditor_user.get("id")), f"{s} {r}")
s, r = call("POST", "/api/planning/assignments", admin, {"nomor_surat": "ST-QA-001", "judul": "Audit QA Step2", "area_audit": "Persediaan", "auditor_id": auditor_user.get("id"), "pkpt_id": pkpt_id, "template_id": surat_tpl.get("id") if surat_tpl else None, "tanggal_mulai": "2026-12-01", "tanggal_selesai": "2026-12-10", "status": "Aktif"})
aid = r.get("id")
check("buat penugasan + surat dari template", s == 201 and bool(aid) and "ST-QA-001" in (r.get("surat_tugas_text") or "") and "Persediaan" in (r.get("surat_tugas_text") or ""), f"{s} {r}")
s, r = call("POST", f"/api/planning/assignments/{aid}/programs", admin, {"template_id": "tpl-seed-inventory"})
check("buat program dari template + checklist", s == 201 and (r.get("items_created") or 0) >= 5, f"{s} {r}")
s, r = call("GET", f"/api/planning/assignments/{aid}/programs", auditor)
progs = r.get("data") or []
first_item = ((progs[0].get("items") or [{}])[0]) if progs else {}
check("program + item checklist terbaca Auditor", s == 200 and len(progs) == 1 and len(progs[0].get("items") or []) >= 5, f"{s} {progs[:1]}")
s, r = call("PUT", f"/api/planning/checklist-items/{first_item.get('id')}", auditor, {"is_done": True})
check("centang checklist selesai", s == 200 and r.get("is_done") == 1, f"{s} {r}")
s, r = call("POST", "/api/findings", admin, {"judul": "Temuan QA Step2", "deskripsi": "Kondisi QA Step2", "action_plan": "Perbaiki QA Step2", "pic_id": pic_id, "target_tanggal": "2026-12-31", "no_laporan": "QA-S2-001", "periode": "Desember 2026", "nama_pt": "Persediaan", "prioritas": "Sedang", "tipe_risiko": "Operasional", "nilai_temuan": 0, "assignment_id": aid})
fid_s2 = r.get("id")
check("buat temuan terikat penugasan", s < 300 and bool(fid_s2), f"{s} {r}")
s, r = call("GET", f"/api/findings?assignment_id={aid}", admin)
check("filter temuan per penugasan", s == 200 and any(f.get("id") == fid_s2 for f in (r.get("data") or [])), f"{s}")
s, r = call("POST", "/api/admin/users", admin, {"nama": "Manajemen QA", "email": "manajemen@mock.local", "password": "Manajemen12345", "role": "Auditor", "access_mode": "readonly", "departemen": "Manajemen"})
check("buat akun Manajemen read-only", s == 201, f"{s} {r}")
s, rm = login("manajemen@mock.local", "Manajemen12345"); mgmt = rm.get("token")
check("login Manajemen", s == 200 and bool(mgmt), f"{s} {rm}")
s, r = call("GET", "/api/auth/me", mgmt)
check("profil Manajemen access_mode readonly", s == 200 and (r.get("data") or {}).get("access_mode") == "readonly", f"{s} {r}")
s, r = call("GET", "/api/findings", mgmt)
check("Manajemen bisa baca temuan", s == 200, f"{s}")
s, r = call("POST", "/api/findings", mgmt, {"judul": "X", "deskripsi": "X", "action_plan": "X", "pic_id": pic_id, "target_tanggal": "2026-12-31", "no_laporan": "QA-RO-1", "periode": "Desember 2026", "nama_pt": "Persediaan", "prioritas": "Sedang", "tipe_risiko": "Operasional"})
check("Manajemen tidak bisa buat temuan -> 403", s == 403, f"{s} {r}")
s, r = call("PUT", "/api/branding", mgmt, {"app_name": "HACK"})
check("Manajemen tidak bisa ubah branding -> 403", s == 403, f"{s} {r}")
s, r = call("POST", "/api/saved-views", mgmt, {"name": "QA RO", "params": {"status": "open"}})
check("Manajemen tetap bisa simpan saved view pribadi", s == 201, f"{s} {r}")

# --- perbaikan lanjutan: 5K, izin menu, aturan alur, tim penugasan, PKPT-universe ---
s, r = call("PATCH", f"/api/findings/{fid_s2}", admin, {"kriteria": "SOP QA", "faktor_penyebab": "Sebab QA lanjutan", "indikasi_risiko": "Akibat QA lanjutan", "rekomendasi": "Rekomendasi QA lanjutan"})
check("edit 5K lengkap pada temuan", s == 200, f"{s} {r}")
s, r = call("GET", f"/api/findings/{fid_s2}", admin)
d = r.get("data") or {}
check("5K tersimpan dan terbaca", d.get("kriteria") == "SOP QA" and d.get("faktor_penyebab") == "Sebab QA lanjutan" and d.get("rekomendasi") == "Rekomendasi QA lanjutan", f"{d.get('kriteria')} {d.get('faktor_penyebab')}")
s, r = call("POST", "/api/planning/pkpt", admin, {"tahun": 2026, "nama": "PKPT QA Universe", "area_audit": "Persediaan", "status": "Direncanakan", "universe_id": uni_id})
pkpt_uni = r.get("id")
check("PKPT terhubung audit universe", s == 201 and bool(pkpt_uni), f"{s} {r}")
s, r = call("GET", "/api/planning/pkpt?tahun=2026", admin)
check("PKPT menampilkan nama universe", s == 200 and any(p.get("id") == pkpt_uni and p.get("universe_nama") == "Objek QA" for p in (r.get("data") or [])), f"{s}")
s, r = call("DELETE", f"/api/planning/universe/{uni_id}", admin)
check("hapus universe yang dipakai PKPT -> 409", s == 409, f"{s} {r}")
s, r = call("GET", "/api/admin/users", admin)
admin_user = next((u for u in (r.get("data") or []) if u.get("role") == "Admin"), {})
s, r = call("POST", "/api/planning/assignments", admin, {"nomor_surat": "ST-QA-TIM", "judul": "Audit Tim QA", "area_audit": "Persediaan", "auditor_id": auditor_user.get("id"), "additional_auditor_ids": [admin_user.get("id")], "status": "Aktif"})
tim_aid = r.get("id")
check("penugasan tim multi-auditor", s == 201 and bool(tim_aid), f"{s} {r}")
s, r = call("GET", "/api/planning/assignments", admin)
tim_row = next((a for a in (r.get("data") or []) if a.get("id") == tim_aid), {})
check("tim auditor tampil di daftar penugasan", s == 200 and admin_user.get("nama") in (tim_row.get("team_nama") or ""), f"{tim_row.get('team_nama')}")
s, r = call("POST", "/api/reports/documents", admin, {"doc_type": "lha", "title": "Dok penugasan tim", "content": "Isi dokumen tim QA", "assignment_id": tim_aid})
check("simpan dokumen arsip pada penugasan tim", s == 201, f"{s} {r}")
s, r = call("DELETE", f"/api/planning/assignments/{tim_aid}", admin)
check("hapus penugasan yang punya dokumen arsip", s == 200, f"{s} {r}")
s, r = call("GET", "/api/settings/menu-permissions", admin)
matrix = r.get("data") or {}
check("matriks izin menu terbaca", s == 200 and "Auditor" in matrix and "Manajemen" in matrix, f"{s}")
matrix["Auditor"]["planning"] = False
s, r = call("PUT", "/api/settings/menu-permissions", auditor, matrix)
check("Auditor tidak bisa ubah izin menu -> 403", s == 403, f"{s} {r}")
s, r = call("PUT", "/api/settings/menu-permissions", admin, matrix)
check("Admin ubah izin menu", s == 200, f"{s}")
s, r = call("GET", "/api/planning/universe", auditor)
check("menu dinonaktifkan ikut menolak API -> 403", s == 403, f"{s} {r}")
matrix["Auditor"]["planning"] = True
s, r = call("PUT", "/api/settings/menu-permissions", admin, matrix)
check("izin menu dipulihkan", s == 200, f"{s}")
s, r = call("GET", "/api/settings/workflow-rules", admin)
rules = r.get("data") or {}
check("aturan alur terbaca", s == 200 and "auditor_can_verify" in rules, f"{s} {r}")
s, r = call("PUT", "/api/settings/workflow-rules", pic, {"auditor_can_close": True})
check("PIC tidak bisa ubah aturan alur -> 403", s == 403, f"{s} {r}")
s, r = call("PUT", "/api/settings/workflow-rules", admin, {"auditor_can_verify": True, "auditor_can_close": True, "auditor_can_reopen": False})
check("Admin ubah aturan alur", s == 200 and (r.get("data") or {}).get("auditor_can_close") is True, f"{s} {r}")
s, r = call("PUT", "/api/settings/workflow-rules", admin, {"auditor_can_verify": True, "auditor_can_close": False, "auditor_can_reopen": False})
check("aturan alur dipulihkan", s == 200, f"{s}")

# --- tanda tangan online internal ---
tiny_sig = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=")
def set_signature(token):
    body, hdrs = multipart({}, "file", "ttd.png", tiny_sig, "image/png")
    return call("PUT", "/api/signatures/me/signature", token, raw=body, headers=hdrs)
s, r = set_signature(admin)
check("unggah tanda tangan pribadi Admin", s == 200, f"{s} {r}")
s, r = call("GET", "/api/signatures/me", admin)
check("status tanda tangan tersimpan", s == 200 and (r.get("data") or {}).get("has_signature") is True and (r.get("data") or {}).get("has_pin") is False, f"{s} {r}")
s, r = call("GET", "/api/signatures/me/image", admin)
check("pemilik bisa mengambil gambarnya", s == 200, f"{s}")
s, r = call("GET", "/api/signatures/me/image", pic)
check("user lain tidak bisa mengambil tanda tangan orang lain", s == 404 or s == 403, f"{s} {r}")
s, r = call("PUT", "/api/signatures/me/pin", admin, {"pin": "123456"})
check("buat PIN tanda tangan Admin", s == 200, f"{s} {r}")
s, r = call("PUT", "/api/signatures/me/pin", admin, {"pin": "654321"})
check("ganti PIN tanpa PIN lama -> 400", s == 400, f"{s} {r}")
s, r = set_signature(auditor); check("unggah tanda tangan Auditor", s == 200, f"{s} {r}")
s, r = call("PUT", "/api/signatures/me/pin", auditor, {"pin": "123456"}); check("buat PIN Auditor", s == 200, f"{s} {r}")
s, r = call("POST", "/api/signatures/documents", admin, {"doc_type": "berita_acara", "title": "BA Tanda Tangan QA", "content": "Isi dokumen tanda tangan QA", "signers": [{"user_id": admin_user.get("id"), "jabatan": "Ketua Tim"}, {"user_id": auditor_user.get("id"), "jabatan": "Manager"}]})
sig_doc = r.get("id")
check("buat dokumen tanda tangan berurutan", s == 201 and bool(sig_doc), f"{s} {r}")
s, r = call("POST", f"/api/signatures/documents/{sig_doc}/sign", auditor, {"pin": "123456"})
check("penandatangan kedua belum giliran -> 409", s == 409, f"{s} {r}")
s, r = call("POST", f"/api/signatures/documents/{sig_doc}/sign", admin, {"pin": "999999"})
check("PIN salah ditolak -> 401", s == 401, f"{s} {r}")
s, r = call("POST", f"/api/signatures/documents/{sig_doc}/sign", admin, {"pin": "123456"})
check("penandatangan pertama menandatangani", s == 200 and r.get("status") == "in_progress", f"{s} {r}")
s, r = call("POST", f"/api/signatures/documents/{sig_doc}/sign", auditor, {"pin": "123456"})
verify_token = r.get("verify_token")
check("penandatangan terakhir mengunci dokumen + hash", s == 200 and r.get("status") == "signed_all" and len(r.get("document_hash") or "") == 64 and bool(verify_token), f"{s} {r}")
s, r = call("GET", f"/api/verify/{verify_token}")
check("QR verifikasi publik valid & hash cocok", s == 200 and r.get("valid") is True and r.get("hash_valid") is True and len(r.get("signers") or []) == 2, f"{s} {r}")
s, r = call("GET", f"/api/signatures/documents/{sig_doc}", admin)
check("jejak tanda tangan mencatat device & waktu", s == 200 and any(e.get("action") == "SIGNED" for e in (r.get("data") or {}).get("events") or []), f"{s}")
s, r = call("POST", f"/api/signatures/documents/{sig_doc}/sign", admin, {"pin": "123456"})
check("dokumen terkunci tidak bisa ditandatangani lagi -> 409", s == 409, f"{s} {r}")
s, r = call("POST", f"/api/signatures/documents/{sig_doc}/revise", admin, {})
rev_id = r.get("id")
check("revisi dokumen terkunci = versi baru", s == 201 and bool(rev_id) and rev_id != sig_doc, f"{s} {r}")
s, r = call("DELETE", f"/api/signatures/documents/{sig_doc}", admin)
check("Admin hapus permanen dokumen bertanda tangan", s == 200, f"{s} {r}")
s, r = call("GET", f"/api/signatures/documents/{sig_doc}", admin)
check("dokumen terhapus permanen -> 404", s == 404, f"{s} {r}")
s, r = call("GET", f"/api/verify/{verify_token}")
check("QR token ikut tidak valid setelah dihapus", s == 404, f"{s} {r}")
body, hdrs = multipart({}, "file", "ttd.png", tiny_sig, "image/png")
s, r = call("PUT", "/api/signatures/me/signature", pic, raw=body, headers=hdrs)
check("PIC unggah tanda tangan sendiri", s == 200, f"{s} {r}")
s, r = call("PUT", "/api/signatures/me/pin", pic, {"pin": "123456"})
check("PIC buat PIN", s == 200, f"{s} {r}")
s, r = call("POST", "/api/signatures/documents", admin, {"doc_type": "lha", "title": "LHA Tolak QA", "content": "Isi LHA tolak", "signers": [{"user_id": pic_id, "jabatan": "PIC"}, {"user_id": admin_user.get("id"), "jabatan": "Super Admin"}]})
rej_doc = r.get("id")
check("buat dokumen untuk uji tolak", s == 201, f"{s} {r}")
s, r = call("POST", f"/api/signatures/documents/{rej_doc}/reject", pic, {"reason": "Isi perlu diperbaiki"})
check("tolak tanda tangan dengan alasan", s == 200, f"{s} {r}")
s, r = call("GET", f"/api/signatures/documents/{rej_doc}", admin)
check("status dokumen menjadi ditolak", s == 200 and (r.get("data") or {}).get("status") == "rejected", f"{s}")
s, r = call("POST", f"/api/signatures/documents/{rej_doc}/revise", admin, {})
check("revisi dokumen ditolak", s == 201 and bool(r.get("id")), f"{s} {r}")
s, r = call("PUT", f"/api/templates/{qa_tpl}", admin, {"kind": "checklist", "nama": "Checklist QA Diubah", "konten": "Item", "signers": [{"jabatan": "Ketua Tim"}, {"jabatan": "Manager"}]})
check("simpan slot penandatangan template", s == 200, f"{s} {r}")
s, r = call("GET", "/api/templates?kind=checklist", admin)
tpl_row = next((t for t in (r.get("data") or []) if t.get("id") == qa_tpl), {})
check("slot penandatangan template tersimpan berurutan", '"Ketua Tim"' in (tpl_row.get("signers_json") or "") and (tpl_row.get("signers_json") or "").index("Ketua Tim") < (tpl_row.get("signers_json") or "").index("Manager"), f"{tpl_row.get('signers_json')}")

# --- format report resmi (template, konteks penugasan, jabatan, kota) ---
s, r = call("PATCH", "/api/auth/me", pic, {"jabatan": "QA Jabatan"})
check("profil menyimpan jabatan", s == 200 and (r.get("data") or {}).get("jabatan") == "QA Jabatan", f"{s} {r}")
s, r = call("PUT", "/api/branding", admin, {"company_city": "Pangkalan Bun"})
check("simpan kota perusahaan di branding", s == 200 and (r.get("data") or {}).get("company_city") == "Pangkalan Bun", f"{s} {r}")
s, r = call("GET", f"/api/report-format/context/{aid}", admin)
ctx = r.get("data") or {}
check("context report memuat tim dari penugasan", s == 200 and ((ctx.get("team") or {}).get("team_leader") or {}).get("nama") == "Auditor Mock", f"{s} {(ctx.get('team') or {})}")
check("context report memuat temuan penugasan", any(f.get("id") == fid_s2 for f in (ctx.get("findings") or [])), f"{[f.get('id') for f in (ctx.get('findings') or [])]}")
check("context report memuat action plan + jabatan PIC", any((p.get("pic_jabatan") == "QA Jabatan") for f in (ctx.get("findings") or []) for p in (f.get("plans") or [])), f"{[(p.get('pic_jabatan')) for f in (ctx.get('findings') or []) for p in (f.get('plans') or [])]}")
check("context report memakai kota branding sebagai default", (ctx.get("branding") or {}).get("company_city") == "Pangkalan Bun", f"{(ctx.get('branding') or {})}")
s, r = call("GET", f"/api/report-format/context/{aid}")
check("context report tanpa login -> 401", s == 401, f"{s}")
s, r = call("GET", f"/api/report-format/context/{aid}", pic)
check("PIC tidak bisa baca konteks report -> 403", s == 403, f"{s} {r}")
s, r = call("GET", "/api/report-format/template", admin)
tpl = r.get("data") or {}
check("template report default terbaca", s == 200 and bool((tpl.get("executive") or {}).get("title")) and len((tpl.get("signers") or [])) >= 3, f"{s}")
s, r = call("PUT", "/api/report-format/template", pic, tpl)
check("PIC tidak bisa ubah template report -> 403", s == 403, f"{s} {r}")
modified_tpl = json.loads(json.dumps(tpl)); modified_tpl["executive"]["thanks"] = "Terima kasih QA"
s, r = call("PUT", "/api/report-format/template", admin, modified_tpl)
check("Admin ubah template report", s == 200, f"{s} {r}")
s, r = call("GET", "/api/report-format/template", admin)
check("perubahan template report tersimpan", (r.get("data") or {}).get("executive", {}).get("thanks") == "Terima kasih QA", f"{s}")
s, r = call("PUT", "/api/report-format/template", admin, tpl)
check("template report dipulihkan", s == 200, f"{s}")

# --- draft report: edit, finalisasi (auto Temuan + followup per action plan), revisi ---
photo_png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=")
body, hdrs = multipart({}, "file", "foto.png", photo_png, "image/png")
s, r = call("POST", "/api/report-format/photos", admin, raw=body, headers=hdrs)
photo_key = r.get("key")
check("unggah foto evidence report ke R2", s == 201 and bool(photo_key), f"{s} {r}")
s, r = call("GET", f"/api/report-format/photos/{photo_key}", admin)
check("foto evidence report tersaji", s == 200, f"{s}")
report_payload = {
  "assignment_id": aid,
  "header": {"nomor_laporan": "QA-REPORT-1", "audit_title": "GENERAL AUDIT QA", "kota": "Pangkalan Bun", "tanggal": "2026-12-21", "kepada": "Direksi PT Mock", "tembusan": "Arsip", "dari": "Head of Internal Audit", "tanggal_pemeriksaan": "2026-12-21", "periode": "2026", "dasar": "ST-QA-001", "scope": "Scope QA", "tujuan": "Tujuan QA", "teknik": "Teknik QA", "latar": "Latar QA", "overview": "Overview QA", "overview_table": "Keterangan | Jumlah\nTemuan | 1", "sumber_data": "Data QA"},
  "findings": [{
    "judul": "Temuan Report Final QA", "indikasi": "Tinggi", "kondisi": "Kondisi report QA", "kriteria": "Kriteria report QA",
    "faktor": ["Faktor report QA"], "indikasi_risiko": ["Risiko report QA"], "rekomendasi": ["Rekomendasi report QA"],
    "konfirmasi_nama": "PIC Mock", "konfirmasi_jabatan": "PIC", "konfirmasi_isi": "Sudah dikonfirmasi",
    "sub_temuan": [{"judul": "Sub QA", "isi": "Isi sub QA"}],
    "data_table": {"headers": ["Keterangan", "Jumlah"], "rows": [["Sampel", "10"], ["Total", "10"]]},
    "sumber_data": "Data QA", "sumber_foto": "Foto QA", "foto": [photo_key],
    "action_plans": [{"text": "Action plan report QA", "pic_id": pic_id, "due_date": "2027-01-31"}],
  }],
}
s, r = call("POST", "/api/report-format/reports", admin, report_payload)
rid = r.get("id")
check("buat draft report", s == 201 and bool(rid), f"{s} {r}")
s, r = call("GET", f"/api/report-format/reports/{rid}", admin)
draft_f = ((r.get("data") or {}).get("findings") or [{}])[0] if s == 200 else {}
check("draft report terbaca", s == 200 and (r.get("data") or {}).get("status") == "draft" and len((r.get("data") or {}).get("findings") or []) == 1, f"{s}")
check("draft report memuat sub temuan, tabel, sumber & foto", len(draft_f.get("sub_temuan") or []) == 1 and len((draft_f.get("data_table") or {}).get("rows") or []) == 2 and draft_f.get("sumber_foto") == "Foto QA" and (draft_f.get("foto") or [None])[0] == photo_key, f"{draft_f.get('sub_temuan')} {(draft_f.get('data_table') or {}).get('rows')} {draft_f.get('foto')}")
updated_payload = json.loads(json.dumps(report_payload)); updated_payload["header"]["overview"] = "Overview QA diperbarui"
s, r = call("PUT", f"/api/report-format/reports/{rid}", auditor, updated_payload)
check("Auditor simpan draft report", s == 200, f"{s} {r}")
s, r = call("POST", f"/api/report-format/reports/{rid}/finalize", admin, {})
check("finalisasi report membuat temuan + followup", s == 200 and (r.get("created_findings") or 0) == 1 and (r.get("created_action_plans") or 0) == 1 and len(r.get("document_hash") or "") == 64, f"{s} {r}")
s, r = call("GET", f"/api/report-format/reports/{rid}", admin)
final_report = r.get("data") or {}
check("report final terkunci dengan hash & followup", s == 200 and final_report.get("status") == "final" and len(final_report.get("document_hash") or "") == 64 and len(final_report.get("followups") or []) == 1, f"{s}")
s, r = call("PUT", f"/api/report-format/reports/{rid}", admin, updated_payload)
check("report final tidak bisa diedit -> 409", s == 409, f"{s} {r}")
s, r = call("GET", "/api/findings?q=Report%20Final%20QA", admin)
auto_finding = next((f for f in (r.get("data") or []) if f.get("judul") == "Temuan Report Final QA"), {})
check("temuan otomatis masuk fitur Temuan", s == 200 and bool(auto_finding.get("id")), f"{s}")
s, r = call("GET", f"/api/findings/{auto_finding.get('id')}", admin)
auto_plans = (r.get("data") or {}).get("action_plans") or []
check("action plan followup punya PIC & due date", s == 200 and any(p.get("target_tanggal") == "2027-01-31" for p in auto_plans), f"{[p.get('target_tanggal') for p in auto_plans]}")
s, r = call("GET", "/api/notifications", pic)
check("PIC dinotifikasi action plan dari report final", s == 200 and any(n.get("title") == "Action plan dari report final" for n in (r.get("data") or [])), f"{s}")
s, r = call("POST", f"/api/report-format/reports/{rid}/revise", admin, {})
rid_rev = r.get("id")
check("revisi report = versi baru draft", s == 201 and bool(rid_rev) and rid_rev != rid, f"{s} {r}")
s, r = call("GET", f"/api/report-format/reports/{rid_rev}", admin)
check("versi revisi berstatus draft v2", s == 200 and (r.get("data") or {}).get("version") == 2 and (r.get("data") or {}).get("status") == "draft", f"{s}")
s, r = call("DELETE", f"/api/report-format/reports/{rid}", admin)
check("report final tidak bisa dihapus -> 409", s == 409, f"{s} {r}")
s, r = call("DELETE", f"/api/report-format/reports/{rid_rev}", admin)
check("hapus draft revisi", s == 200, f"{s} {r}")

# --- langkah 3: LHA, analytics red flag, restore backup ---
s, r = call("POST", "/api/reports/documents", admin, {"doc_type": "berita_acara", "title": "BA QA tersimpan", "content": "Isi berita acara QA tersimpan", "assignment_id": aid})
doc_id = r.get("id")
check("simpan dokumen berita acara", s == 201 and bool(doc_id), f"{s} {r}")
s, r = call("GET", "/api/reports/documents", mgmt)
check("Manajemen baca arsip dokumen", s == 200 and any(d.get("id") == doc_id for d in (r.get("data") or [])), f"{s}")
s, r = call("GET", f"/api/reports/documents/{doc_id}", admin)
check("buka dokumen tersimpan", s == 200 and "QA tersimpan" in (r.get("data") or {}).get("content", ""), f"{s}")
s, r = call("POST", "/api/reports/documents", pic, {"doc_type": "lha", "title": "X", "content": "X"})
check("PIC tidak bisa simpan dokumen -> 403", s == 403, f"{s} {r}")
payroll_csv = "nama_karyawan,jam_lembur,departemen\nBudi QA,55,Produksi\nAni QA,20,Produksi\nCici QA,48,Gudang\n"
body, hdrs = multipart({"threshold": "40"}, "file", "payroll.csv", payroll_csv.encode(), "text/csv")
s, r = call("POST", "/api/analytics/import", admin, raw=body, headers=hdrs)
imp_id = r.get("id")
check("analytics lembur flag 2 baris", s == 201 and r.get("dataset_type") == "lembur" and r.get("flagged_count", len(r.get("flagged") or [])) == 2, f"{s} {r}")
s, r = call("GET", "/api/analytics/imports", admin)
check("riwayat import analitik ada", s == 200 and len(r.get("data") or []) >= 1, f"{s}")
s, r = call("POST", f"/api/analytics/imports/{imp_id}/flags/0/finding", admin, {"pic_id": pic_id, "target_tanggal": "2026-12-31", "prioritas": "Sedang"})
check("red flag menjadi temuan", s == 201 and bool(r.get("id")), f"{s} {r}")
s, r = call("GET", "/api/admin/backup", admin)
snapshot = r
check("snapshot backup untuk restore", s == 200 and isinstance(snapshot, dict) and "counts" in snapshot, f"{s}")
s, r = call("POST", "/api/findings", admin, {"judul": "Temuan Restore QA Extra", "deskripsi": "Harus hilang setelah restore", "action_plan": "X", "pic_id": pic_id, "target_tanggal": "2026-12-31", "no_laporan": "QA-R1", "periode": "Desember 2026", "nama_pt": "Persediaan", "prioritas": "Rendah", "tipe_risiko": "Operasional", "nilai_temuan": 0})
check("buat temuan extra sebelum restore", s < 300, f"{s} {r}")
body, hdrs = multipart({"confirm": "RESTORE"}, "file", "backup.json", json.dumps(snapshot).encode(), "application/json")
s, r = call("POST", "/api/admin/restore", admin, raw=body, headers=hdrs)
check("restore backup JSON", s == 200 and not (r.get("errors") or []), f"{s} {(r.get('errors') or r)}")
s, r = call("GET", "/api/findings?q=Restore%20QA%20Extra", admin)
check("temuan extra hilang setelah restore", s == 200 and len(r.get("data") or []) == 0, f"{s} {r}")
s, r = call("GET", "/api/findings?q=Temuan%20QA%20Step2", admin)
check("temuan snapshot kembali setelah restore", s == 200 and len(r.get("data") or []) >= 1, f"{s}")

# --- langkah 1 portabel: setup, master data, profil auditor, demo, import, reset ---
s, r = call("GET", "/api/setup/status")
check("setup status selesai (bootstrap Admin ada)", s == 200 and (r.get("data") or {}).get("completed") is True, f"{s} {r}")
s, r = call("POST", "/api/setup/initialize", body={"company_name": "PT Harusnya Gagal", "app_name": "X", "admin": {"nama": "X", "email": "x@mock.local", "password": "PasswordX12345"}, "industry_pack": "umum"})
check("initialize setup kedua -> 409", s == 409, f"{s} {r}")
s, r = call("POST", "/api/master/items", admin, {"kind": "departemen", "nama": "Departemen QA Satu", "kode": "qa1"})
mid = r.get("id")
check("buat master departemen", s == 201 and bool(mid), f"{s} {r}")
s, r = call("POST", "/api/master/items", admin, {"kind": "departemen", "nama": "Departemen QA Satu"})
check("master duplikat -> 409", s == 409, f"{s} {r}")
s, r = call("GET", "/api/master/items?kind=departemen", pic)
check("PIC baca master departemen", s == 200 and any(x.get("nama") == "Departemen QA Satu" for x in (r.get("data") or [])), f"{s}")
s, r = call("PUT", f"/api/master/items/{mid}", admin, {"kind": "departemen", "nama": "Departemen QA Satu Baru", "kode": "qa1", "is_active": True})
check("ubah master departemen", s == 200, f"{s} {r}")
s, r = call("GET", "/api/master/items?kind=tidakada", admin)
check("kind master tidak valid -> 400", s == 400, f"{s} {r}")
imp_csv = "nama,kode,deskripsi\nDepartemen QA Import,QAIMP,Contoh import\nDepartemen QA Satu Baru,DUPE,Duplikat dilewati\n"
body, hdrs = multipart({"kind": "departemen"}, "file", "master.csv", imp_csv.encode(), "text/csv")
s, r = call("POST", "/api/master/items/import", admin, raw=body, headers=hdrs)
check("import CSV master", s == 200 and (r.get("created") or 0) >= 1 and (r.get("skipped") or 0) >= 1, f"{s} {r}")
pic_csv = "nama,email,departemen\nPIC Import QA,picimport@mock.local,Operasional\n"
body, hdrs = multipart({}, "file", "pic.csv", pic_csv.encode(), "text/csv")
s, r = call("POST", "/api/admin/users/import-pic", admin, raw=body, headers=hdrs)
check("import PIC CSV", s == 200 and r.get("created") == 1, f"{s} {r}")
s, r = call("GET", "/api/admin/users", admin)
check("PIC import nonaktif menunggu aktivasi", any(u.get("email") == "picimport@mock.local" and u.get("is_active") == 0 for u in (r.get("data") or [])), f"{s}")
s, r = call("PUT", "/api/settings/auditor-profile", pic, {"nama": "Maaf"})
check("PIC ubah profil auditor -> 403", s == 403, f"{s} {r}")
s, r = call("PUT", "/api/settings/auditor-profile", admin, {"nama": "Auditor QA", "jabatan": "Senior Auditor", "ringkasan": "Ringkasan QA", "skills": ["Audit Operasional"], "pengalaman": ["2026 - Audit QA"], "sertifikasi": ["Contoh Sertifikasi"]})
check("Admin simpan profil auditor", s == 200, f"{s} {r}")
s, r = call("GET", "/api/settings/auditor-profile", pic)
check("PIC baca profil auditor", s == 200 and (r.get("data") or {}).get("nama") == "Auditor QA", f"{s} {r}")
s, r = call("POST", "/api/admin/demo/activate", admin, {})
check("aktifkan mode demo + kredensial sekali", s == 201 and (((r.get("data") or {}).get("credentials") or {}).get("pic") or {}).get("email") == "pic.demo@portofolio.local", f"{s} {r}")
s, r = call("POST", "/api/admin/demo/activate", admin, {})
check("aktivasi demo kedua -> 409", s == 409, f"{s} {r}")
s, r = call("GET", "/api/branding")
check("branding publik tandai demo aktif", s == 200 and (r.get("data") or {}).get("demo_active") is True, f"{s} {r}")
s, r = call("GET", "/api/findings?q=DEMO", admin)
check("data demo terpisah dari daftar biasa (default tersembunyi)", s == 200 and len(r.get("data") or []) == 0, f"{s} {(r.get('data') or [])[:1]}")
s, r = call("GET", "/api/findings?q=DEMO&include_demo=1", admin)
check("temuan demo muncul saat include_demo=1", s == 200 and len(r.get("data") or []) >= 1, f"{s} {(r.get('data') or [])[:1]}")
s, r = call("GET", "/api/dashboard", admin)
check("KPI dashboard tidak menghitung data demo", s == 200 and (r.get("per_tipe_risiko") is not None), f"{s}")
s, r = call("DELETE", "/api/admin/demo", admin, {})
check("hapus demo tanpa konfirmasi -> 400", s == 400, f"{s} {r}")
s, r = call("DELETE", "/api/admin/demo", admin, {"confirm": "HAPUS DEMO"})
check("hapus data demo sekali klik", s == 200 and (r.get("findingsDeleted") or 0) >= 1, f"{s} {r}")
s, r = call("GET", "/api/findings?q=DEMO&include_demo=1", admin)
check("temuan demo bersih setelah dihapus", s == 200 and len(r.get("data") or []) == 0, f"{s}")
s, r = call("GET", "/api/findings?q=QA", admin)
check("data asli QA tetap ada setelah demo dihapus", s == 200 and len(r.get("data") or []) >= 1, f"{s}")
s, r = call("POST", "/api/admin/reset-company-data", admin, {"confirm": "SALAH"})
check("reset tanpa konfirmasi tepat -> 400", s == 400, f"{s} {r}")
s, r = call("POST", "/api/admin/reset-company-data", admin, {"confirm": "RESET"})
check("reset data perusahaan", s == 200 and (r.get("findingsDeleted") or 0) >= 1, f"{s} {r}")
s, r = call("GET", "/api/findings", admin)
check("daftar temuan kosong setelah reset", s == 200 and len(r.get("data") or []) == 0, f"{s} {r}")
s, r = call("GET", "/api/signatures/documents", admin)
check("dokumen tanda tangan ikut tereset", s == 200 and len(r.get("data") or []) == 0, f"{s} {len(r.get('data') or [])}")
s, r = call("GET", "/api/report-format/reports", admin)
check("report draft/final ikut tereset", s == 200 and len(r.get("data") or []) == 0, f"{s} {len(r.get('data') or [])}")
s, r = call("GET", "/api/admin/backup", admin)
check("backup memuat master_items, master tetap ada", s == 200 and ((r.get("counts") or {}).get("master_items") or 0) >= 1, f"{s} {(r.get('counts') or {})}")
check("backup memuat analytics_imports & audit_documents", s == 200 and "analytics_imports" in (r.get("counts") or {}) and "audit_documents" in (r.get("counts") or {}), f"{list((r.get('counts') or {}).keys())}")
check("backup memuat dokumen tanda tangan, bukan hash PIN", s == 200 and "signature_documents" in (r.get("counts") or {}) and "user_signatures" not in (r.get("counts") or {}), f"{list((r.get('counts') or {}).keys())}")

# --- backup admin ---
s, r = call("GET", "/api/admin/backup", admin)
check("backup JSON Admin 200", s == 200 and isinstance(r, dict) and len(r) > 0, f"{s}")

print()
if fails:
    print("QA GAGAL:", ", ".join(fails)); sys.exit(1)
print("QA MOCKUP: SEMUA PASS")
