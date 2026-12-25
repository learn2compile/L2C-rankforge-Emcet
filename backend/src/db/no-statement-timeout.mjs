// Import this FIRST in one-off scripts (migrations, bulk imports): they may legitimately run long statements.
// The web server never imports it, so requests keep the 15 s limit from pool.mjs.
process.env.DB_STATEMENT_TIMEOUT_MS ??= '0';
