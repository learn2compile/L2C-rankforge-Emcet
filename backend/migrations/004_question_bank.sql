-- Question bank. Content is loaded by src/scripts/import-questions.mjs from validated files; nothing is seeded here.
-- The answer key lives in its own table so that no student-facing query can return it by accident.

CREATE TABLE IF NOT EXISTS questions (
  id BIGSERIAL PRIMARY KEY,
  external_id VARCHAR(64) NOT NULL UNIQUE,            -- stable id from the content file; re-import updates in place
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE RESTRICT,
  stem TEXT NOT NULL,                                 -- may contain LaTeX; rendered by the client
  difficulty VARCHAR(8) CHECK (difficulty IN ('easy', 'medium', 'hard')),
  source_kind VARCHAR(20) NOT NULL CHECK (source_kind IN ('previous_year', 'rankforge_original')),
  source_exam VARCHAR(2) CHECK (source_exam IN ('AP', 'TS')),
  source_year SMALLINT,
  source_note TEXT,
  review_status VARCHAR(10) NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'verified', 'retired')),
  content_version INTEGER NOT NULL DEFAULT 1,         -- bumped whenever stem, options or key change
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT previous_year_has_source CHECK (source_kind <> 'previous_year' OR (source_exam IS NOT NULL AND source_year IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS questions_topic_status_idx ON questions(topic_id, review_status);

CREATE TABLE IF NOT EXISTS question_options (
  question_id BIGINT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  position SMALLINT NOT NULL CHECK (position >= 1),
  body TEXT NOT NULL,
  PRIMARY KEY (question_id, position)
);

CREATE TABLE IF NOT EXISTS question_answer_keys (
  question_id BIGINT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  correct_position SMALLINT NOT NULL,
  explanation TEXT,
  FOREIGN KEY (question_id, correct_position) REFERENCES question_options(question_id, position) DEFERRABLE INITIALLY DEFERRED
);
