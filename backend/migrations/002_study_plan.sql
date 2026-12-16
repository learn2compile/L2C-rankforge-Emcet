-- Study plan foundation: profile, syllabus seed, daily missions, XP ledger, daily activity.

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  exam VARCHAR(2) NOT NULL DEFAULT 'AP' CHECK (exam IN ('AP', 'TS')),
  target_year SMALLINT NOT NULL DEFAULT 2027,
  daily_minutes_goal SMALLINT NOT NULL DEFAULT 180 CHECK (daily_minutes_goal BETWEEN 15 AND 600),
  daily_questions_goal SMALLINT NOT NULL DEFAULT 60 CHECK (daily_questions_goal BETWEEN 5 AND 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subjects (
  id SMALLSERIAL PRIMARY KEY,
  code VARCHAR(16) NOT NULL UNIQUE,
  name VARCHAR(60) NOT NULL,
  position SMALLINT NOT NULL
);

-- STARTER SEED ONLY: replace with the official AP/TS EAPCET syllabus through a CMS/admin tool.
CREATE TABLE IF NOT EXISTS topics (
  id SERIAL PRIMARY KEY,
  subject_id SMALLINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  position SMALLINT NOT NULL,
  mission_title VARCHAR(160) NOT NULL,
  mission_description VARCHAR(400) NOT NULL,
  minutes SMALLINT NOT NULL DEFAULT 30,
  questions SMALLINT NOT NULL DEFAULT 15,
  xp SMALLINT NOT NULL DEFAULT 35,
  UNIQUE (subject_id, name)
);

CREATE TABLE IF NOT EXISTS study_missions (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_date DATE NOT NULL,
  kind VARCHAR(8) NOT NULL DEFAULT 'daily' CHECK (kind IN ('daily', 'bonus')),
  subject_id SMALLINT REFERENCES subjects(id),
  topic_id INTEGER REFERENCES topics(id),
  title VARCHAR(160) NOT NULL,
  description VARCHAR(400) NOT NULL DEFAULT '',
  duration_min SMALLINT NOT NULL,
  question_target SMALLINT NOT NULL,
  xp SMALLINT NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'started', 'completed')),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS study_missions_daily_unique ON study_missions(user_id, plan_date, subject_id) WHERE kind = 'daily';
CREATE INDEX IF NOT EXISTS study_missions_user_date_idx ON study_missions(user_id, plan_date);

-- Append-only XP ledger. The unique key makes awards idempotent (no double XP on retries).
CREATE TABLE IF NOT EXISTS xp_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(24) NOT NULL,
  ref VARCHAR(64) NOT NULL,
  xp INTEGER NOT NULL CHECK (xp >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, kind, ref)
);

-- Per-day rollup (IST calendar day). Drives goals, the weekly strip and streaks.
CREATE TABLE IF NOT EXISTS study_activity (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_date DATE NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 0 CHECK (minutes >= 0),
  questions INTEGER NOT NULL DEFAULT 0 CHECK (questions >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, activity_date)
);

INSERT INTO subjects(code, name, position) VALUES ('math', 'Mathematics', 1), ('physics', 'Physics', 2), ('chemistry', 'Chemistry', 3)
ON CONFLICT (code) DO NOTHING;

INSERT INTO topics(subject_id, name, position, mission_title, mission_description, minutes, questions, xp)
SELECT s.id, v.name, v.position, v.title, v.descr, v.minutes, v.questions, v.xp
FROM (VALUES
  ('math','Integration',1,'Master Integration Basics','Revise standard integration formulas and solve practice questions.',40,20,50),
  ('math','Quadratic equations',2,'Revise Quadratic Equations','Refresh key formulas and solve a few worked examples.',30,15,35),
  ('math','Matrices and determinants',3,'Work Through Matrices','Practise determinants, inverses and properties of matrices.',35,15,40),
  ('math','Trigonometry',4,'Sharpen Trigonometry','Review identities and solve standard equation types.',35,15,40),
  ('math','Differentiation',5,'Understand Differentiation','Revise rules of differentiation and applications.',40,20,50),
  ('physics','Current electricity',1,'Understand Current Electricity','Review Ohm''s law, resistance and circuit fundamentals.',35,15,40),
  ('physics','Laws of motion',2,'Build Confidence in Laws of Motion','Solve force, friction and free-body diagram questions.',35,15,40),
  ('physics','Work, energy and power',3,'Practise Work, Energy and Power','Revise the work-energy theorem and conservation of energy.',30,15,35),
  ('physics','Ray optics',4,'Explore Ray Optics','Practise mirror and lens formulae with ray diagrams.',30,15,35),
  ('physics','Thermodynamics',5,'Review Thermodynamics','Revise laws of thermodynamics and standard processes.',35,15,40),
  ('chemistry','Chemical bonding',1,'Revise Chemical Bonding','Practice important concepts, structures and bonding questions.',30,15,35),
  ('chemistry','Atomic structure',2,'Revise Atomic Structure','Review quantum numbers, orbitals and electronic configuration.',30,15,35),
  ('chemistry','Periodic table and periodicity',3,'Learn Periodic Trends','Revisit periodic properties and their exceptions.',25,15,30),
  ('chemistry','Chemical equilibrium',4,'Understand Chemical Equilibrium','Practise Kc, Kp and Le Chatelier problems.',35,15,40),
  ('chemistry','Organic basics',5,'Start Organic Chemistry Basics','Review nomenclature, isomerism and reaction mechanisms.',35,15,40)
) AS v(subject, name, position, title, descr, minutes, questions, xp)
JOIN subjects s ON s.code = v.subject
ON CONFLICT (subject_id, name) DO NOTHING;
