-- Optimasi query berdasarkan D1 insights 7 hari (avgRowsRead tinggi,
-- queryEfficiency rendah). Index komposit mengikuti pola WHERE/JOIN/
-- ORDER BY/GROUP BY yang nyata; bukan index berlebihan pada semua kolom.

-- Daftar Temuan: tiga subquery hitung plan per temuan (total/terverifikasi/
-- menunggu) + EXISTS scope PIC memakai finding_id + archived_at + status.
CREATE INDEX IF NOT EXISTS action_plans_finding_active_status_idx
  ON action_plans(finding_id, archived_at, status);

-- Worklist, overdue, agregasi status plan, dan due-soon:
-- filter archived_at + status, urut/saring target_tanggal.
CREATE INDEX IF NOT EXISTS action_plans_active_status_due_idx
  ON action_plans(archived_at, status, target_tanggal);

-- Top PIC dan scope "plan milik saya": filter archived_at + pic_id.
CREATE INDEX IF NOT EXISTS action_plans_active_pic_status_idx
  ON action_plans(archived_at, pic_id, status, target_tanggal);

-- (Diskusi terakhir sudah dilayani comments_visible_idx(finding_id, deleted_at, created_at).)

-- Dedup notifikasi jatuh tempo/overdue oleh cron harian.
CREATE INDEX IF NOT EXISTS notifications_user_plan_type_idx
  ON notifications(user_id, action_plan_id, type, created_at);

-- Agregasi Dashboard per dimensi: semuanya memfilter archived_at + is_demo.
CREATE INDEX IF NOT EXISTS findings_active_status_priority_idx
  ON findings(archived_at, is_demo, status, prioritas);
CREATE INDEX IF NOT EXISTS findings_active_area_idx
  ON findings(archived_at, is_demo, nama_pt);
CREATE INDEX IF NOT EXISTS findings_active_risktype_idx
  ON findings(archived_at, is_demo, tipe_risiko);
CREATE INDEX IF NOT EXISTS findings_active_risklevel_idx
  ON findings(archived_at, is_demo, risk_level);
CREATE INDEX IF NOT EXISTS findings_active_closed_idx
  ON findings(archived_at, closed_at);
-- Urutan default daftar temuan (created_at DESC) sekaligus filter aktif/non-demo.
CREATE INDEX IF NOT EXISTS findings_active_created_idx
  ON findings(archived_at, is_demo, created_at);
