import '../db/no-statement-timeout.mjs';
// Usage: node --env-file=.env src/scripts/import-questions.mjs <file-or-folder>... [--validate-only] [--dry-run] [--allow-demo]
//        node --env-file=.env src/scripts/import-questions.mjs --remove-demo
// Reads every *.json file (a folder means all *.json files in it), validates ALL of them first, then imports in one
// transaction. Nothing is written if any question in any file is invalid. --validate-only needs no database.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { validateQuestionFile } from '../services/question-import.logic.mjs';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const paths = args.filter((a) => !a.startsWith('--'));
const known = new Set(['--validate-only', '--dry-run', '--allow-demo', '--remove-demo']);
const unknown = [...flags].filter((f) => !known.has(f));
if (unknown.length || (!paths.length && !flags.has('--remove-demo'))) {
  console.error('Usage: import-questions.mjs <file-or-folder>... [--validate-only] [--dry-run] [--allow-demo]\n       import-questions.mjs --remove-demo');
  process.exit(2);
}

async function listFiles(target) {
  const info = await stat(target);
  if (!info.isDirectory()) return [target];
  return (await readdir(target)).filter((name) => name.toLowerCase().endsWith('.json')).sort().map((name) => join(target, name));
}

try {
  if (flags.has('--remove-demo')) {
    const { removeDemoQuestions } = await import('../services/question-import.service.mjs');
    console.log(`Removed ${await removeDemoQuestions()} demo question(s).`);
  } else {
    const files = (await Promise.all(paths.map(listFiles))).flat();
    if (!files.length) throw new Error('No .json files found.');
    const allowDemo = process.env.NODE_ENV !== 'production' || flags.has('--allow-demo');
    const questions = []; const problems = []; const owner = new Map();
    for (const file of files) {
      let parsed;
      try { parsed = JSON.parse(await readFile(file, 'utf8')); } catch (error) { problems.push(`${file}: not valid JSON (${error.message})`); continue; }
      const result = validateQuestionFile(parsed, { allowDemo });
      problems.push(...result.errors.map((message) => `${file}: ${message}`));
      for (const q of result.questions) {
        if (owner.has(q.externalId)) problems.push(`${file}: externalId ${q.externalId} is already used in ${owner.get(q.externalId)}.`);
        else owner.set(q.externalId, file);
        questions.push(q);
      }
    }
    if (problems.length) {
      console.error(`${problems.length} problem(s) found. Nothing was imported:`);
      for (const message of problems) console.error(` - ${message}`);
      process.exitCode = 1;
    } else if (flags.has('--validate-only')) {
      console.log(`OK: ${questions.length} question(s) in ${files.length} file(s) are valid. Nothing was imported.`);
    } else {
      const { importQuestions } = await import('../services/question-import.service.mjs');
      const dry = flags.has('--dry-run');
      const r = await importQuestions(questions, { dryRun: dry });
      console.log(`${dry ? 'Dry run (nothing saved)' : 'Imported'}: ${r.created} created, ${r.updated} updated, ${r.unchanged} unchanged.`);
    }
  }
} catch (error) {
  console.error(`Import failed: ${error.message}`);
  if (error.code === '42P01') console.error('The database does not have the RankForge tables yet. Run "npm run db:migrate" first, then try again.');
  process.exitCode = 1;
} finally {
  if (!flags.has('--validate-only')) { const { pool } = await import('../db/pool.mjs'); await pool.end(); }
}
