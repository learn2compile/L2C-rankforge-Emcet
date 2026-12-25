import '../db/no-statement-timeout.mjs';
// Usage: node --env-file=.env src/scripts/content-release.mjs validate|import [--dir <folder>] [--dry-run] [--allow-development]
// The folder defaults to $CONTENT_DIR, then content/rankforge-content. "validate" needs no database.
const args = process.argv.slice(2);
const command = args[0];
const flag = (name) => args.includes(name);
const dirIndex = args.indexOf('--dir');
const dir = dirIndex >= 0 ? args[dirIndex + 1] : (process.env.CONTENT_DIR || 'content/rankforge-content');
if (!['validate', 'import'].includes(command) || (dirIndex >= 0 && !dir)) {
  console.error('Usage: content-release.mjs validate|import [--dir <folder>] [--dry-run] [--allow-development]');
  process.exit(2);
}
try {
  if (command === 'validate') {
    const { validateReleaseDir } = await import('../content/release-validator.mjs');
    const result = await validateReleaseDir(dir);
    result.warnings.forEach((w) => console.warn(`warning: ${w}`));
    if (!result.ok) { console.error(`${result.errors.length} problem(s) found in ${dir}. Nothing was changed:`); result.errors.forEach((e) => console.error(` - ${e}`)); process.exit(1); }
    console.log(`OK: ${result.stats.questions} questions in ${result.stats.activeChapters} chapters, ${result.stats.mockTests} mock test(s). Technical checks only; this is not an academic review.`);
  } else {
    const { importRelease, ContentError } = await import('../services/content-release.service.mjs');
    const { pool } = await import('../db/pool.mjs');
    try {
      const { summary, warnings } = await importRelease(dir, { dryRun: flag('--dry-run'), allowDevelopment: flag('--allow-development') });
      warnings.forEach((w) => console.warn(`warning: ${w}`));
      console.log(`${summary.dryRun ? 'DRY RUN (nothing written): ' : ''}Release ${summary.releaseId}: ${summary.created} created, ${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.retired} retired; ${summary.chaptersHidden} chapter(s) and ${summary.topicsHidden} topic(s) hidden; ${summary.mockTests} mock test(s).`);
    } catch (error) {
      if (error instanceof ContentError) { console.error(error.message); error.problems.forEach((p) => console.error(` - ${p}`)); process.exitCode = 1; }
      else throw error;
    } finally { await pool.end(); }
  }
} catch (error) {
  console.error(error.code === '42P01' || error.code === '42703' ? 'The database is not up to date. Run "npm run db:migrate" first.' : `Content command failed: ${error.message}`);
  process.exit(1);
}
