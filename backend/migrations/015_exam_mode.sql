-- 015: exam-style attempts. "Visited" tells "not visited" from "not answered" in the question palette;
-- window events record when a student left the exam window (they are shown to the student, never used to auto-submit).
ALTER TABLE mock_attempt_questions ADD COLUMN IF NOT EXISTS visited BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE mock_attempt_questions SET visited = TRUE WHERE selected_position IS NOT NULL OR marked_for_review;

CREATE TABLE IF NOT EXISTS mock_attempt_events (
  id BIGSERIAL PRIMARY KEY,
  attempt_id UUID NOT NULL REFERENCES mock_attempts(id) ON DELETE CASCADE,
  kind VARCHAR(24) NOT NULL CHECK (kind IN ('tab_hidden', 'window_blur', 'fullscreen_exit')),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mock_attempt_events_attempt_idx ON mock_attempt_events(attempt_id);
