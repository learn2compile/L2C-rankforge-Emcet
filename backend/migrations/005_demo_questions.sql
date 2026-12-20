-- Allow clearly labelled demo questions (development content). They are never counted as verified practice content.
ALTER TABLE questions DROP CONSTRAINT IF EXISTS questions_source_kind_check;
ALTER TABLE questions ADD CONSTRAINT questions_source_kind_check CHECK (source_kind IN ('previous_year', 'rankforge_original', 'demo'));
