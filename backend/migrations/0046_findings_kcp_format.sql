-- Fase 2: Tambah field format KCP ke findings
ALTER TABLE findings ADD COLUMN point_no INTEGER;
ALTER TABLE findings ADD COLUMN narrative TEXT;
ALTER TABLE findings ADD COLUMN cause_bullets_json TEXT;
ALTER TABLE findings ADD COLUMN risk_bullets_json TEXT;
ALTER TABLE findings ADD COLUMN recommendation_narrative TEXT;
ALTER TABLE findings ADD COLUMN detail_tables_json TEXT;
