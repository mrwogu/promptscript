/**
 * Compare the built-in model catalog with OpenRouter's model list.
 *
 * `--check` prints the drift and exits non-zero when new releases of
 * known families show up. `--apply` drafts those releases into
 * packages/core/src/model-profiles.ts: new entries after their family,
 * a successor on the release each one displaces, and a bumped Checked on
 * date. Retirement dates beyond what OpenRouter carries, the naming of
 * new families, and target-specific names stay manual; the printed
 * checklist covers them.
 *
 * Usage: pnpm models:drift | pnpm models:drift:apply
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODEL_PROFILES,
  detectModelDrift,
  parseOpenRouterModels,
  type ModelDriftReport,
} from '@promptscript/core';
import { draftReleases } from './model-insert.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const PROFILES_SOURCE = join(ROOT, 'packages', 'core', 'src', 'model-profiles.ts');
const OPENROUTER_MODELS_URL =
  process.env['OPENROUTER_MODELS_URL'] ?? 'https://openrouter.ai/api/v1/models';

async function fetchOpenRouterModels(): Promise<ReturnType<typeof parseOpenRouterModels>> {
  const response = await fetch(OPENROUTER_MODELS_URL);
  if (!response.ok) throw new Error(`OpenRouter responded with ${response.status}`);
  return parseOpenRouterModels(await response.json());
}

function printReport(report: ModelDriftReport): void {
  if (report.candidates.length === 0) {
    console.log('No new releases of known families.');
  } else {
    console.log('New releases of known families:');
    for (const candidate of report.candidates) {
      console.log(`  ${candidate.id} (${candidate.displayName}, listed ${candidate.releaseDate})`);
    }
  }
  if (report.unmatched.length > 0) {
    console.log('OpenRouter models with no catalog family match:');
    for (const slug of report.unmatched) console.log(`  ${slug}`);
  }
  if (report.absent.length > 0) {
    console.log('Catalog releases OpenRouter does not list:');
    for (const id of report.absent) console.log(`  ${id}`);
  }
  console.log('Model reference: https://getpromptscript.dev/reference/models/');
}

function apply(report: ModelDriftReport): void {
  if (report.candidates.length === 0) {
    console.log('Model catalog is in sync with OpenRouter; nothing to draft.');
    return;
  }
  const checkedOn = new Date().toISOString().slice(0, 10);
  let source = draftReleases(
    readFileSync(PROFILES_SOURCE, 'utf8'),
    report.candidates,
    MODEL_PROFILES,
    checkedOn
  );
  source = source.replace(/Checked on \d{4}-\d{2}-\d{2}/, `Checked on ${checkedOn}`);
  writeFileSync(PROFILES_SOURCE, source);
  console.log(`Drafted ${report.candidates.length} release(s) into model-profiles.ts.`);
  console.log();
  console.log('Manual checklist before merging:');
  console.log('- Verify release dates against the provider pages; OpenRouter');
  console.log('  reports the day it listed the model, not the release day.');
  console.log('- Verify retirement dates and statuses; OpenRouter rarely carries them.');
  console.log('- Verify the drafted pricing against the provider pricing page; a');
  console.log('  changed price on an existing entry is updated by hand, never by this job.');
  console.log('- Verify rejectsSampling on the provider page; the draft copies it from');
  console.log('  the release before, and a new model can differ.');
  console.log('- Check successors across families and floating aliases');
  console.log('  (opus, sonnet, haiku, fable), then sweep the docs, run');
  console.log('  pnpm docs:validate --update-outputs, ./scripts/sync-skill.sh, and');
  console.log('  pnpm prs compile when an alias moved.');
  console.log('- Check target-specific names against the tool pages; set');
  console.log('  targets in MODEL_TARGET_SCHEMES or promptscript.yaml when they differ.');
  console.log('- The core catalog tests fail on the drafted state until you update');
  console.log('  the hardcoded expectations (floating aliases, replacements, pinned');
  console.log('  snapshots) with the values you verified.');
  console.log(
    '- Run the model catalog pipeline: pnpm nx run-many -t test -p core,formatters,validator'
  );
  console.log('  and pnpm docs:models.');
}

async function main(): Promise<void> {
  const report = detectModelDrift(await fetchOpenRouterModels(), MODEL_PROFILES);
  if (process.argv.includes('--apply')) {
    apply(report);
    return;
  }
  printReport(report);
  if (report.candidates.length > 0) process.exitCode = 1;
}

await main();
