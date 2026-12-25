-- 014: details a content release can carry for a mock test (instructions shown before the start, its type and release).
ALTER TABLE mock_test_definitions ADD COLUMN IF NOT EXISTS instructions JSONB;
ALTER TABLE mock_test_definitions ADD COLUMN IF NOT EXISTS test_type VARCHAR(30);
ALTER TABLE mock_test_definitions ADD COLUMN IF NOT EXISTS content_release VARCHAR(80);
