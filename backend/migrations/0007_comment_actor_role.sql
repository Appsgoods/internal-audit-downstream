ALTER TABLE comments ADD COLUMN user_role TEXT;

UPDATE comments
SET user_role = (SELECT role FROM users WHERE users.id = comments.user_id)
WHERE user_role IS NULL;
