UPDATE audit_logs
SET details = 'Membuat tindak lanjut untuk temuan "' || (
  SELECT f.judul
  FROM action_plans ap
  JOIN findings f ON f.id = ap.finding_id
  WHERE audit_logs.details = 'Membuat Action Plan ' || ap.id || ' untuk temuan ' || f.id
) || '"'
WHERE action = 'CREATE_ACTION_PLAN'
  AND EXISTS (
    SELECT 1
    FROM action_plans ap
    JOIN findings f ON f.id = ap.finding_id
    WHERE audit_logs.details = 'Membuat Action Plan ' || ap.id || ' untuk temuan ' || f.id
  );

UPDATE audit_logs
SET details = 'Memperbarui tindak lanjut "' || (
  SELECT ap.tindakan || '" pada temuan "' || f.judul || '": ' ||
         substr(audit_logs.details, length('Memperbarui Action Plan ' || ap.id || ': ') + 1)
  FROM action_plans ap
  JOIN findings f ON f.id = ap.finding_id
  WHERE audit_logs.details LIKE 'Memperbarui Action Plan ' || ap.id || ': %'
)
WHERE action = 'UPDATE_ACTION_PLAN'
  AND EXISTS (
    SELECT 1
    FROM action_plans ap
    JOIN findings f ON f.id = ap.finding_id
    WHERE audit_logs.details LIKE 'Memperbarui Action Plan ' || ap.id || ': %'
  );

UPDATE audit_logs
SET details = 'Membatalkan tindak lanjut "' || (
  SELECT ap.tindakan || '" pada temuan "' || f.judul
  FROM action_plans ap
  JOIN findings f ON f.id = ap.finding_id
  WHERE audit_logs.details = 'Membatalkan tindak lanjut ' || ap.id
) || '"'
WHERE action = 'ARCHIVE_ACTION_PLAN'
  AND EXISTS (
    SELECT 1
    FROM action_plans ap
    JOIN findings f ON f.id = ap.finding_id
    WHERE audit_logs.details = 'Membatalkan tindak lanjut ' || ap.id
  );

UPDATE audit_logs
SET details = 'Mengunggah bukti untuk temuan "' || (
  SELECT f.judul
  FROM action_plans ap
  JOIN findings f ON f.id = ap.finding_id
  WHERE audit_logs.details = 'Mengunggah bukti untuk Action Plan ' || ap.id
) || '"'
WHERE action = 'UPLOAD_EVIDENCE'
  AND EXISTS (
    SELECT 1
    FROM action_plans ap
    JOIN findings f ON f.id = ap.finding_id
    WHERE audit_logs.details = 'Mengunggah bukti untuk Action Plan ' || ap.id
  );

UPDATE audit_logs
SET details = 'Menambahkan komentar pada tindak lanjut "' || (
  SELECT ap.tindakan || '" untuk temuan "' || f.judul
  FROM action_plans ap
  JOIN findings f ON f.id = ap.finding_id
  WHERE audit_logs.details = 'Menambahkan komentar pada Action Plan ' || ap.id
) || '"'
WHERE action = 'CREATE_COMMENT'
  AND EXISTS (
    SELECT 1
    FROM action_plans ap
    JOIN findings f ON f.id = ap.finding_id
    WHERE audit_logs.details = 'Menambahkan komentar pada Action Plan ' || ap.id
  );

UPDATE audit_logs
SET details = 'Menambahkan komentar pada temuan "' || (
  SELECT f.judul FROM findings f
  WHERE audit_logs.details = 'Menambahkan komentar pada temuan ' || f.id
) || '"'
WHERE action = 'CREATE_COMMENT'
  AND EXISTS (
    SELECT 1 FROM findings f
    WHERE audit_logs.details = 'Menambahkan komentar pada temuan ' || f.id
  );

UPDATE audit_logs
SET details = 'Mengedit temuan "' || (
  SELECT f.judul FROM findings f
  WHERE audit_logs.details = 'Mengedit temuan ID: ' || f.id
) || '"'
WHERE action = 'EDIT_FINDING'
  AND EXISTS (
    SELECT 1 FROM findings f
    WHERE audit_logs.details = 'Mengedit temuan ID: ' || f.id
  );

UPDATE audit_logs
SET details = 'Mengarsipkan temuan "' || (
  SELECT f.judul || '" (' || f.nomor || ')'
  FROM findings f
  WHERE audit_logs.details = 'Mengarsipkan temuan ' || f.nomor || ' (' || f.id || ')'
)
WHERE action = 'ARCHIVE_FINDING'
  AND EXISTS (
    SELECT 1 FROM findings f
    WHERE audit_logs.details = 'Mengarsipkan temuan ' || f.nomor || ' (' || f.id || ')'
  );
