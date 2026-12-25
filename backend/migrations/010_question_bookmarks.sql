-- 010: a student's saved questions. Only the question id is stored: the stem and options are read from the question bank when listed,
-- and answer keys are never part of this table or its API.
CREATE TABLE IF NOT EXISTS question_bookmarks (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id BIGINT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, question_id)
);
CREATE INDEX IF NOT EXISTS question_bookmarks_user_created_idx ON question_bookmarks(user_id, created_at DESC);
