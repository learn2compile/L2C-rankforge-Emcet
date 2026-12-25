-- 012: mock-test engine. Definitions come from content/mocks/mocks.json (synced by `npm run mocks:sync`).
-- An attempt copies the scoring policy, duration and blueprint it started with, so later edits never change a past result.
-- The server owns the clock (deadline_at), the question choice and the grading. Answer keys never appear before submission.

CREATE TABLE IF NOT EXISTS mock_test_definitions (
  id SERIAL PRIMARY KEY,
  code VARCHAR(60) NOT NULL UNIQUE,
  title VARCHAR(160) NOT NULL,
  exam VARCHAR(4) NOT NULL CHECK (exam IN ('AP', 'TS', 'ANY')),
  duration_minutes SMALLINT NOT NULL CHECK (duration_minutes BETWEEN 5 AND 300),
  marks_correct NUMERIC(5,2) NOT NULL DEFAULT 1 CHECK (marks_correct > 0),
  marks_incorrect NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (marks_incorrect >= 0),   -- amount subtracted for a wrong answer
  sections JSONB NOT NULL,                      -- [{ "subject": "math", "questions": 80 }, ...]
  is_official_pattern BOOLEAN NOT NULL DEFAULT FALSE,  -- full-length paper in the published exam pattern
  allow_demo BOOLEAN NOT NULL DEFAULT FALSE,    -- may use demo (sample) questions; never offered in production
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  policy_version SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mock_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  definition_id INTEGER NOT NULL REFERENCES mock_test_definitions(id) ON DELETE RESTRICT,
  policy JSONB NOT NULL,                        -- snapshot: title, duration, marks, sections, policy_version
  includes_demo BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(12) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deadline_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  auto_submitted BOOLEAN NOT NULL DEFAULT FALSE, -- true when the server closed it because time ran out
  total_questions SMALLINT NOT NULL,
  correct_count SMALLINT,
  incorrect_count SMALLINT,
  unanswered_count SMALLINT,
  score NUMERIC(7,2),
  max_score NUMERIC(7,2),
  time_spent_sec INTEGER,
  xp_awarded INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT mock_submitted_has_result CHECK (status <> 'submitted' OR (submitted_at IS NOT NULL AND score IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS mock_attempts_user_started_idx ON mock_attempts(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS mock_attempts_open_deadline_idx ON mock_attempts(deadline_at) WHERE status = 'in_progress';
-- One open attempt per student per test: starting again resumes it.
CREATE UNIQUE INDEX IF NOT EXISTS mock_attempts_one_open ON mock_attempts(user_id, definition_id) WHERE status = 'in_progress';

CREATE TABLE IF NOT EXISTS mock_attempt_questions (
  attempt_id UUID NOT NULL REFERENCES mock_attempts(id) ON DELETE CASCADE,
  position SMALLINT NOT NULL CHECK (position >= 1),
  subject_id INTEGER NOT NULL REFERENCES subjects(id),
  question_id BIGINT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
  content_version INTEGER NOT NULL,
  selected_position SMALLINT,
  marked_for_review BOOLEAN NOT NULL DEFAULT FALSE,
  is_correct BOOLEAN,                           -- filled by the server at submit time only
  answered_at TIMESTAMPTZ,
  PRIMARY KEY (attempt_id, position),
  UNIQUE (attempt_id, question_id)
);
CREATE INDEX IF NOT EXISTS mock_attempt_questions_question_idx ON mock_attempt_questions(question_id);
