-- 007: practice engine. The server picks the questions, stores the student's answers and grades them at submit time.
-- Answer keys stay in question_answer_keys; nothing here stores or returns a key before submission.

CREATE TABLE IF NOT EXISTS practice_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
  topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  difficulty VARCHAR(8) CHECK (difficulty IN ('easy', 'medium', 'hard')),
  includes_demo BOOLEAN NOT NULL DEFAULT FALSE,
  total_questions SMALLINT NOT NULL CHECK (total_questions BETWEEN 1 AND 50),
  status VARCHAR(12) NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  correct_count SMALLINT,
  incorrect_count SMALLINT,
  unanswered_count SMALLINT,
  score_percent NUMERIC(5,2),
  time_spent_sec INTEGER,
  xp_awarded INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT practice_submitted_has_result CHECK (status <> 'submitted' OR (submitted_at IS NOT NULL AND correct_count IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS practice_sessions_user_started_idx ON practice_sessions(user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS practice_session_questions (
  session_id UUID NOT NULL REFERENCES practice_sessions(id) ON DELETE CASCADE,
  position SMALLINT NOT NULL CHECK (position >= 1),
  question_id BIGINT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
  content_version INTEGER NOT NULL,           -- version of the question the student saw
  selected_position SMALLINT,                 -- the student's choice; NULL means unanswered
  is_correct BOOLEAN,                         -- filled by the server at submit time only
  answered_at TIMESTAMPTZ,
  PRIMARY KEY (session_id, position),
  UNIQUE (session_id, question_id)
);
CREATE INDEX IF NOT EXISTS practice_session_questions_question_idx ON practice_session_questions(question_id);
