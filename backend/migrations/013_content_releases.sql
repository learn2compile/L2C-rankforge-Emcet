-- 013: content releases. A release is a folder of JSON files (see content/rankforge-content/documentation/).
-- Chapters and topics can be switched off instead of deleted, questions remember which release and chapter they came from,
-- and a mock test can name its exact questions.

ALTER TABLE chapters ADD COLUMN IF NOT EXISTS code VARCHAR(8);
ALTER TABLE chapters ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
CREATE UNIQUE INDEX IF NOT EXISTS chapters_subject_code_key ON chapters(subject_id, code) WHERE code IS NOT NULL;

ALTER TABLE topics ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE questions ADD COLUMN IF NOT EXISTS title VARCHAR(200);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS content_release VARCHAR(80);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS chapter_code VARCHAR(8);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS verification_status VARCHAR(12);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS content_status VARCHAR(12);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS question_origin VARCHAR(12);
ALTER TABLE questions ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX IF NOT EXISTS questions_release_idx ON questions(content_release) WHERE content_release IS NOT NULL;

CREATE TABLE IF NOT EXISTS content_releases (
  id SERIAL PRIMARY KEY,
  release_id VARCHAR(80) NOT NULL,
  content_status VARCHAR(12) NOT NULL,
  academic_approval_status VARCHAR(16) NOT NULL,
  syllabus_version VARCHAR(80),
  question_count INTEGER NOT NULL,
  chapter_count INTEGER NOT NULL,
  created_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  retired_count INTEGER NOT NULL DEFAULT 0,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Mock tests that name their exact questions: { "math": ["rf-...", ...], "physics": [...] }. NULL means "pick at random".
ALTER TABLE mock_test_definitions ADD COLUMN IF NOT EXISTS fixed_questions JSONB;
