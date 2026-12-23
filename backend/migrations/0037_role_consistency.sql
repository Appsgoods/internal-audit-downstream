-- Konsistensi peran: canonical_role selalu diturunkan dari role + job_level.
-- Trigger menjaga update langsung di D1 (bukan hanya lewat API admin).
UPDATE users SET canonical_role = CASE
  WHEN role = 'PIC' OR job_level = 'pic' THEN 'auditee_pic'
  WHEN job_level = 'admin' THEN 'admin'
  WHEN job_level = 'manager' THEN 'manager'
  WHEN job_level = 'supervisor' THEN 'supervisor'
  WHEN role = 'Admin' THEN 'manager'
  ELSE 'staff_auditor'
END;

CREATE TRIGGER IF NOT EXISTS users_canonical_role_sync
AFTER UPDATE OF role, job_level ON users
FOR EACH ROW
BEGIN
  UPDATE users SET canonical_role = CASE
    WHEN NEW.role = 'PIC' OR NEW.job_level = 'pic' THEN 'auditee_pic'
    WHEN NEW.job_level = 'admin' THEN 'admin'
    WHEN NEW.job_level = 'manager' THEN 'manager'
    WHEN NEW.job_level = 'supervisor' THEN 'supervisor'
    WHEN NEW.role = 'Admin' THEN 'manager'
    ELSE 'staff_auditor'
  END
  WHERE id = NEW.id;
END;
