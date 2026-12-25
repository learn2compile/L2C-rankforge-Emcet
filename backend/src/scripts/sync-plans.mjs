import '../db/no-statement-timeout.mjs';
import { readFile } from 'node:fs/promises';
import { validatePlans } from '../services/payments/plans.logic.mjs';

const file = process.argv.find((arg) => arg.endsWith('.json')) ?? 'content/plans/plans.json';
const validateOnly = process.argv.includes('--validate-only');

try {
  const { errors, plans } = validatePlans(JSON.parse(await readFile(file, 'utf8')));
  if (errors.length) { errors.forEach((e) => console.error(`  - ${e}`)); console.error(`Plan file ${file} is not valid. Nothing was changed.`); process.exit(1); }
  if (validateOnly) { console.log(`OK: ${plans.length} plan(s) in ${file} are valid (${plans.filter((p) => p.isActive).length} active). Nothing was changed.`); process.exit(0); }
  const { syncPlans } = await import('../services/payments/plans.service.mjs');
  const { pool } = await import('../db/pool.mjs');
  const result = await syncPlans(plans);
  console.log(`Plans synced: ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged.`);
  await pool.end();
} catch (error) {
  console.error(error.code === '42P01' ? 'The payment tables do not exist yet. Run "npm run db:migrate" first.' : `Plan sync failed: ${error.message}`);
  process.exit(1);
}
