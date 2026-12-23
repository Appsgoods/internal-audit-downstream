-- Normalisasi status laporan lama ke status alur saat ini.
UPDATE audit_reports SET status = 'approved' WHERE status = 'final';
UPDATE audit_reports SET status = 'archived' WHERE status = 'superseded';
