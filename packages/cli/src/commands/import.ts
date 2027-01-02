import { join, relative, resolve } from 'node:path';
import { writeFileSync, mkdirSync, existsSync, lstatSync } from 'node:fs';
import { stat, readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import {
  compareVersions,
  getMinimumVersionForFeature,
  isValidVersion,
  SYNTAX_FEATURES,
} from '@promptscript/core';
import { emitPrs, importFile, validateRoundtrip } from '@promptscript/importer';
import type { DetectedFormat, ScoredSection } from '@promptscript/importer';
import { assertWriteStaysInProject } from '@promptscript/resolver';
import { findConfigFile, loadConfig } from '../config/loader.js';
import { createSpinner, ConsoleOutput, isVerbose } from '../output/console.js';
import { getEffectiveEntryPaths } from '../utils/build-profile.js';
import { counted, otherWarnings, printTextSections } from '../utils/import-report.js';
import { readDeclaredSyntax } from '../utils/declared-syntax.js';
import { scopedRuleWarning, scopedRulesOf, type ScopedRule } from '../utils/scoped-rules.js';

export async function importDirectory(
  dirPath: string,
  warnings: string[] = [],
  scopedRules: ScopedRule[] = []
): Promise<string> {
  const allFiles = await readdir(dirPath);
  const instructionFiles = allFiles
    .filter((f) => f.endsWith('.instructions.md'))
    .sort((left, right) => left.localeCompare(right));

  if (instructionFiles.length === 0) {
    throw new Error(`No .instructions.md files found in ${dirPath}`);
  }

  const sections: ScoredSection[] = [];
  for (const filename of instructionFiles) {
    const filePath = join(dirPath, filename);
    if ((await readFile(filePath, 'utf-8')).trim() === '') continue;
    const result = await importFile(filePath, { format: 'github' });
    sections.push(...result.sections);
    warnings.push(...result.warnings);
    scopedRules.push(...scopedRulesOf(result.sections, filePath));
  }

  return emitPrs(sections, { projectName: 'instructions' });
}

/** Where the text goes, as the user would type it. */
function shownPath(options: ImportCommandOptions): string {
  const path = resolve(options.output ?? '.promptscript', 'imported.prs');
  return relative(process.cwd(), path).replaceAll('\\', '/');
}

export interface ImportCommandOptions {
  format?: string;
  output?: string;
  dryRun?: boolean;
  validate?: boolean;
  force?: boolean;
}

/** The entry files of the project here, or the default one. */
async function projectEntryPaths(): Promise<string[]> {
  const configFile = findConfigFile();
  if (!configFile) return ['.promptscript/project.prs'];
  return getEffectiveEntryPaths(await loadConfig(configFile));
}

/**
 * Say what to do when the imported text needs a newer syntax than an entry declares. Read before
 * the text is written, so that a broken config stops the import first.
 */
async function entryVersionHints(prsContent: string): Promise<string[]> {
  if (!/^[ \t]*""""/m.test(prsContent)) return [];
  const needed = getMinimumVersionForFeature(SYNTAX_FEATURES.LONG_TEXT_FENCE)!;
  const hints: string[] = [];
  for (const path of await projectEntryPaths()) {
    if (!existsSync(path)) continue;
    const syntax = readDeclaredSyntax(await readFile(path, 'utf-8'), path)?.syntax;
    if (syntax && isValidVersion(syntax) && compareVersions(syntax, needed) < 0) {
      hints.push(
        `${path} declares syntax "${syntax}", and the imported text needs ${needed}. After you ` +
          'add the @use, run `prs validate --fix` and check the compiled output.'
      );
    }
  }
  return hints;
}

/** The file to write in the output folder, unless a link takes it out of the project. */
function outputFileIn(outputDir: string, options: ImportCommandOptions): string {
  const path = join(outputDir, 'imported.prs');
  // A folder named with --output is the choice of the user, a link in it is not
  if (!options.output || lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
    assertWriteStaysInProject(path, process.cwd());
  }
  return path;
}

function printWarnings(warnings: string[]): void {
  for (const warning of warnings) {
    ConsoleOutput.warning(warning);
  }
}

async function importDirectoryCommand(
  dirPath: string,
  options: ImportCommandOptions
): Promise<void> {
  try {
    const warnings: string[] = [];
    const scopedRules: ScopedRule[] = [];
    const prsContent = await importDirectory(dirPath, warnings, scopedRules);
    printWarnings([...warnings, ...scopedRuleWarning(scopedRules, process.cwd())]);
    if (options.dryRun) {
      console.log(prsContent);
      return;
    }
    const outputDir = resolve(options.output ?? '.promptscript');
    const outputPath = outputFileIn(outputDir, options);
    if (existsSync(outputPath) && !options.force) {
      reportOutputConflict(outputPath);
      return;
    }
    const hints = await entryVersionHints(prsContent);
    await mkdir(outputDir, { recursive: true });
    await writeFile(outputPath, prsContent);
    console.log(`✔ Imported directory to ${outputPath}`);
    for (const hint of hints) ConsoleOutput.info(hint);
  } catch (error) {
    ConsoleOutput.error(`Import failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

async function reportRoundtrip(filepath: string): Promise<void> {
  const spinner = createSpinner('Validating roundtrip...').start();
  const result = await validateRoundtrip(filepath);

  if (result.valid) {
    spinner.succeed('Roundtrip validation passed');
    return;
  }
  spinner.fail('Roundtrip validation failed');
  for (const err of result.errors) {
    ConsoleOutput.error(err);
  }
  process.exitCode = 1;
}

export async function importCommand(file: string, options: ImportCommandOptions): Promise<void> {
  const filepath = resolve(file);

  const inputStat = await stat(filepath).catch(() => null);
  if (inputStat?.isDirectory()) {
    await importDirectoryCommand(filepath, options);
    return;
  }

  const spinner = createSpinner(`Importing ${file}...`).start();

  try {
    const result = await importFile(filepath, {
      format: options.format as DetectedFormat | undefined,
      dryRun: options.dryRun,
    });

    spinner.succeed(`Imported ${counted(result.sections.length, 'section')}`);

    if (isVerbose()) {
      ConsoleOutput.info(`Overall confidence: ${Math.round(result.totalConfidence * 100)}%`);
    }

    const { sections, lowConfidence } = result;
    const report = { file: filepath, sectionCount: sections.length, lowConfidence };
    printWarnings([
      ...otherWarnings(result.warnings, [report]),
      ...scopedRuleWarning(scopedRulesOf(result.sections, filepath), process.cwd()),
    ]);

    if (options.dryRun) {
      printTextSections([report], { block: 'context' });
      ConsoleOutput.newline();
      console.log(result.prsContent);
      return;
    }

    // Write output
    const outputDir = resolve(options.output ?? '.promptscript');
    const outputPath = outputFileIn(outputDir, options);
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }

    if (existsSync(outputPath) && !options.force) {
      spinner.stop();
      reportOutputConflict(outputPath);
      return;
    }
    const hints = await entryVersionHints(result.prsContent);
    writeFileSync(outputPath, result.prsContent, 'utf-8');
    ConsoleOutput.success(`Written to ${outputPath}`);
    printTextSections([report], { block: 'context', path: shownPath(options) });
    for (const hint of hints) ConsoleOutput.info(hint);

    if (options.validate) await reportRoundtrip(filepath);
  } catch (error) {
    spinner.fail('Import failed');
    ConsoleOutput.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

function reportOutputConflict(outputPath: string): void {
  ConsoleOutput.error(`Output file already exists: ${outputPath}`);
  ConsoleOutput.muted('Use --force to overwrite it or choose a different --output directory.');
  process.exitCode = 2;
}
