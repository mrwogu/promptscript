import { lstatSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  compareVersions,
  getHighestKnownSyntaxVersion,
  getLatestSyntaxVersion,
  getMinimumVersionForFeature,
  isKnownSyntaxVersion,
  SYNTAX_FEATURES,
} from '@promptscript/core';
import { parse } from '@promptscript/parser';
import { fixSyntaxVersion, discoverPrsFiles } from './validate.js';
import { ConsoleOutput } from '../output/console.js';
import { linkLeavesCurrentProject } from '../utils/link-leaves-project.js';
import { writeFileAtomic } from '../utils/write-file-atomic.js';

export interface UpgradeOptions {
  dryRun?: boolean;
}

interface UpgradePlan {
  filePath: string;
  originalContent: string;
  content: string;
  declaredVersion: string;
}

/** PS045 starts with the version that added prompt definitions, see its rule in the validator. */
const TEMPLATE_VARIABLE_CHECK_VERSION = getMinimumVersionForFeature(
  SYNTAX_FEATURES.PROMPT_DEFINITIONS
);

/** True when the upgrade moves a file from a version without PS045 to one that has it. */
function startsTemplateVariableCheck(from: string, to: string): boolean {
  return (
    TEMPLATE_VARIABLE_CHECK_VERSION !== undefined &&
    compareVersions(from, TEMPLATE_VARIABLE_CHECK_VERSION) < 0 &&
    compareVersions(to, TEMPLATE_VARIABLE_CHECK_VERSION) >= 0
  );
}

/**
 * Upgrade all .prs files to the latest syntax version.
 */
export async function upgradeCommand(options: UpgradeOptions): Promise<void> {
  const latest = getLatestSyntaxVersion();
  let files: string[];
  try {
    files = discoverPrsFiles('.promptscript', true, true).sort();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ConsoleOutput.error(`Cannot scan .promptscript: ${message}`);
    process.exitCode = 1;
    return;
  }
  const plans: UpgradePlan[] = [];

  let skippedCount = 0;
  let errorCount = 0;

  for (const filePath of files) {
    try {
      const stats = lstatSync(filePath);
      if (stats.isSymbolicLink()) {
        ConsoleOutput.warning(`Skipped symbolic link: ${filePath}`);
        skippedCount++;
        continue;
      }
      if (linkLeavesCurrentProject(resolve(filePath))) {
        ConsoleOutput.warning(`Skipped ${filePath}: a link leads out of the project`);
        skippedCount++;
        continue;
      }

      const content = readFileSync(filePath, 'utf-8');
      const result = parse(content, { filename: filePath });
      if (result.errors.length > 0 || !result.ast) {
        const message = result.errors[0]?.message ?? 'Unable to parse file';
        ConsoleOutput.error(`Cannot upgrade ${filePath}: ${message}`);
        errorCount++;
        continue;
      }

      const declaredVersion = result.ast.meta?.fields?.['syntax'];
      if (declaredVersion === undefined) {
        console.log(`Skipped:  ${filePath} (no syntax version)`);
        skippedCount++;
        continue;
      }
      if (typeof declaredVersion !== 'string') {
        ConsoleOutput.error(`Cannot upgrade ${filePath}: syntax version must be a string`);
        errorCount++;
        continue;
      }

      const comparison = compareVersions(declaredVersion, latest);
      if (comparison === 0 || (comparison > 0 && isKnownSyntaxVersion(declaredVersion))) {
        console.log(`Skipped:  ${filePath} (already at ${declaredVersion})`);
        skippedCount++;
        continue;
      }
      if (comparison > 0) {
        ConsoleOutput.error(
          `Cannot upgrade ${filePath}: syntax ${declaredVersion} is newer than supported ${getHighestKnownSyntaxVersion()}`
        );
        errorCount++;
        continue;
      }

      const fixed = fixSyntaxVersion(content, declaredVersion, latest, result.ast.meta?.loc.offset);
      if (!fixed) {
        ConsoleOutput.error(`Cannot upgrade ${filePath}: unable to locate syntax version`);
        errorCount++;
        continue;
      }

      plans.push({
        filePath,
        originalContent: content,
        content: fixed,
        declaredVersion,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ConsoleOutput.error(`Cannot upgrade ${filePath}: ${message}`);
      errorCount++;
    }
  }

  if (errorCount > 0) {
    ConsoleOutput.error(
      `Upgrade aborted with ${errorCount} error(s); no PromptScript files were changed.`
    );
    process.exitCode = 1;
    return;
  }

  if (!options.dryRun) {
    for (const plan of plans) {
      try {
        const stats = lstatSync(plan.filePath);
        if (stats.isSymbolicLink()) {
          throw new Error('file became a symbolic link during upgrade');
        }
        if (readFileSync(plan.filePath, 'utf-8') !== plan.originalContent) {
          throw new Error('file changed during upgrade');
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ConsoleOutput.error(`Upgrade aborted: ${plan.filePath}: ${message}`);
        process.exitCode = 1;
        return;
      }
    }
  }

  let upgradedCount = 0;
  for (const plan of plans) {
    if (options.dryRun) {
      console.log(`Would upgrade: ${plan.filePath}  "${plan.declaredVersion}" \u2192 "${latest}"`);
      upgradedCount++;
      continue;
    }

    try {
      const currentStats = lstatSync(plan.filePath);
      if (currentStats.isSymbolicLink()) {
        throw new Error('file became a symbolic link during upgrade');
      }
      writeFileAtomic(plan.filePath, plan.content, currentStats.mode & 0o7777);
      console.log(`Upgraded: ${plan.filePath}  "${plan.declaredVersion}" \u2192 "${latest}"`);
      upgradedCount++;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ConsoleOutput.error(`Failed to upgrade ${plan.filePath}: ${message}`);
      process.exitCode = 1;
      return;
    }
  }

  const verb = options.dryRun ? 'would be upgraded' : 'upgraded';
  console.log(`\n${upgradedCount} file(s) ${verb}, ${skippedCount} skipped.`);
  if (plans.some((plan) => startsTemplateVariableCheck(plan.declaredVersion, latest))) {
    console.log(
      `From ${TEMPLATE_VARIABLE_CHECK_VERSION}, PS045 warns about {{name}} left in text. ` +
        'Run `prs validate` to see where.'
    );
  }
}
