-- Like komentar laporan (ikon thumbs-up pada thread komentar editor report).
CREATE TABLE IF NOT EXISTS report_comment_likes (
  comment_id TEXT NOT NULL REFERENCES report_comments(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (comment_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_report_comment_likes_comment
  ON report_comment_likes(comment_id);
