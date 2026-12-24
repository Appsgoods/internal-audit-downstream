-- Fase 1: Tambah field metadata plant & template baku ke audit_assignments
ALTER TABLE audit_assignments ADD COLUMN group_name TEXT DEFAULT 'CITRA BORNEO INDAH GROUP';
ALTER TABLE audit_assignments ADD COLUMN pt_name TEXT;
ALTER TABLE audit_assignments ADD COLUMN pt_code TEXT;
ALTER TABLE audit_assignments ADD COLUMN plant_name TEXT;
ALTER TABLE audit_assignments ADD COLUMN plant_code TEXT;
ALTER TABLE audit_assignments ADD COLUMN audit_kind TEXT DEFAULT 'GENERAL AUDIT';
ALTER TABLE audit_assignments ADD COLUMN report_no TEXT;
ALTER TABLE audit_assignments ADD COLUMN scope_items_json TEXT;
ALTER TABLE audit_assignments ADD COLUMN purpose_items_json TEXT;
ALTER TABLE audit_assignments ADD COLUMN technique_items_json TEXT;
ALTER TABLE audit_assignments ADD COLUMN background_narrative TEXT;
ALTER TABLE audit_assignments ADD COLUMN overview_narrative TEXT;
ALTER TABLE audit_assignments ADD COLUMN overview_tables_json TEXT;
ALTER TABLE audit_assignments ADD COLUMN tembusan_json TEXT;
