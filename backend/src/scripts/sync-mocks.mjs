import '../db/no-statement-timeout.mjs';
import { readFile } from 'node:fs/promises';
import { validateMocks } from '../services/mock-tests.logic.mjs';

const file = process.argv.find((arg) => arg.endsWith('.json')) ?? 'content/mocks/mocks.json';
const validateOnly = process.argv.includes('--validate-only');
try {
  const { errors, mocks } = validateMocks(JSON.parse(await readFile(file, 'utf8')));
  if (errors.length) { errors.forEach((e) => console.error(`  - ${e}`)); console.error(`Mock file ${file} is not valid. Nothing was changed.`); process.exit(1); }
  if (validateOnly) { console.log(`OK: ${mocks.length} mock definition(s) in ${file} are valid. Nothing was changed.`); process.exit(0); }
  const { syncMocks } = await import('../services/mock-tests.sync.mjs');
  const { pool } = await import('../db/pool.mjs');
  const result = await syncMocks(mocks);
  console.log(`Mocks synced: ${result.created} created, ${result.updated} updated.`);
  await pool.end();
} catch (error) {
  console.error(error.code === '42P01' ? 'The mock-test tables do not exist yet. Run "npm run db:migrate" first.' : `Mock sync failed: ${error.message}`);
  process.exit(1);
}
