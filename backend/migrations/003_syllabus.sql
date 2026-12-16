-- Syllabus structure (subject -> chapter -> topic) and per-student topic progress.
-- STARTER SEED ONLY: chapter grouping is a placeholder until the official AP/TS syllabus content is loaded.

CREATE TABLE IF NOT EXISTS chapters (
  id SERIAL PRIMARY KEY,
  subject_id SMALLINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  position SMALLINT NOT NULL,
  UNIQUE (subject_id, name)
);

ALTER TABLE topics ADD COLUMN IF NOT EXISTS chapter_id INTEGER REFERENCES chapters(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS topics_chapter_idx ON topics(chapter_id);

CREATE TABLE IF NOT EXISTS topic_progress (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  status VARCHAR(12) NOT NULL CHECK (status IN ('in_progress', 'completed')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, topic_id)
);

INSERT INTO chapters(subject_id, name, position)
SELECT s.id, v.name, v.position FROM (VALUES
  ('math','Calculus',1), ('math','Algebra',2), ('math','Trigonometry',3),
  ('physics','Mechanics',1), ('physics','Current electricity',2), ('physics','Optics',3), ('physics','Thermal physics',4),
  ('chemistry','Atomic structure and bonding',1), ('chemistry','Periodic properties',2), ('chemistry','Equilibrium',3), ('chemistry','Organic chemistry',4)
) AS v(subject, name, position) JOIN subjects s ON s.code = v.subject
ON CONFLICT (subject_id, name) DO NOTHING;

UPDATE topics t SET chapter_id = c.id FROM chapters c, subjects s, (VALUES
  ('math','Integration','Calculus'), ('math','Differentiation','Calculus'),
  ('math','Quadratic equations','Algebra'), ('math','Matrices and determinants','Algebra'),
  ('math','Trigonometry','Trigonometry'),
  ('physics','Laws of motion','Mechanics'), ('physics','Work, energy and power','Mechanics'),
  ('physics','Current electricity','Current electricity'), ('physics','Ray optics','Optics'), ('physics','Thermodynamics','Thermal physics'),
  ('chemistry','Atomic structure','Atomic structure and bonding'), ('chemistry','Chemical bonding','Atomic structure and bonding'),
  ('chemistry','Periodic table and periodicity','Periodic properties'), ('chemistry','Chemical equilibrium','Equilibrium'), ('chemistry','Organic basics','Organic chemistry')
) AS m(subject, topic, chapter)
WHERE s.code = m.subject AND t.subject_id = s.id AND t.name = m.topic AND c.subject_id = s.id AND c.name = m.chapter AND t.chapter_id IS NULL;
