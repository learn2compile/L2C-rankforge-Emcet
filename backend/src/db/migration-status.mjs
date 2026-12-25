import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.mjs';

const dir = fileURLToPath(new URL('../../migrations/', import.meta.url));

// Compares the migration files shipped with the code to what the database has recorded.
export async function getMigrationStatus() {
  const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort();
  let applied = [];
  try { applied = (await pool.query('SELECT name FROM schema_migrations')).rows.map((row) => row.name); } catch { /* table missing means nothing is applied */ }
  const done = new Set(applied);
  return { total: files.length, applied: files.filter((file) => done.has(file)).length, pending: files.filter((file) => !done.has(file)) };
}
