import { resolve, join, basename } from 'node:path';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { stat, readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { ConfidenceLevel, emitPrs, importFile, validateRoundtrip } from '@promptscript/importer';
import type { DetectedFormat, ScoredSection } from '@promptscript/importer';
import { createSpinner, ConsoleOutput } from '../output/console.js';

/** A file without a usable `applyTo` is kept for every file, under a REVIEW comment. */
async function readInstructionSections(
  filePath: string,
  warnings: string[]
): Promise<ScoredSection[]> {
  const content = await readFile(filePath, 'utf-8');
  if (content.trim() === '') return [];

  const { sections, warnings: found } = await importFile(filePath, { format: 'github' });
  warnings.push(...found);
  if (sections[0]?.metadata?.['type'] === 'instruction') return sections;

  const entryName = basename(filePath).replace(/\.instructions\.md$/i, '');
  return [
    {
      heading: entryName,
      content: content.replaceAll('\r\n', '\n').trim(),
      targetBlock: 'guards',
      confidence: 0.5,
      level: ConfidenceLevel.MEDIUM,
      metadata: { type: 'instruction', entryName, applyTo: ['**'] },
    },
  ];
}

export async function importDirectory(dirPath: string, warnings: string[] = []): Promise<string> {
  const allFiles = await readdir(dirPath);
  const instructionFiles = allFiles
    .filter((f) => f.endsWith('.instructions.md'))
    .sort((left, right) => left.localeCompare(right));

  if (instructionFiles.length === 0) {
    throw new Error(`No .instructions.md files found in ${dirPath}`);
  }

  const sections: ScoredSection[] = [];
  for (const filename of instructionFiles) {
    sections.push(...(await readInstructionSections(join(dirPath, filename), warnings)));
  }

  return emitPrs(sections, { projectName: 'instructions' });
}

export interface ImportCommandOptions {
  format?: string;
  output?: string;
  dryRun?: boolean;
  validate?: boolean;
  force?: boolean;
}

export async function importCommand(file: string, options: ImportCommandOptions): Promise<void> {
  const filepath = resolve(file);

  const inputStat = await stat(filepath).catch(() => null);
  if (inputStat?.isDirectory()) {
    try {
      const warnings: string[] = [];
      const prsContent = await importDirectory(filepath, warnings);
      for (const warning of warnings) {
        ConsoleOutput.warning(warning);
      }
      if (options.dryRun) {
        console.log(prsContent);
        return;
      }
      const outputDir = resolve(options.output ?? '.promptscript');
      const outputPath = join(outputDir, 'imported.prs');
      if (existsSync(outputPath) && !options.force) {
        reportOutputConflict(outputPath);
        return;
      }
      await mkdir(outputDir, { recursive: true });
      await writeFile(outputPath, prsContent);
      console.log(`✔ Imported directory to ${outputPath}`);
    } catch (error) {
      ConsoleOutput.error(
        `Import failed: ${error instanceof Error ? error.message : String(error)}`
      );
      process.exitCode = 1;
    }
    return;
  }

  const spinner = createSpinner(`Importing ${file}...`).start();

  try {
    const result = await importFile(filepath, {
      format: options.format as DetectedFormat | undefined,
      dryRun: options.dryRun,
    });

    spinner.succeed(`Imported ${result.sections.length} sections`);

    // Show confidence summary
    const pct = Math.round(result.totalConfidence * 100);
    ConsoleOutput.info(`Overall confidence: ${pct}%`);

    // Show warnings
    for (const warning of [...result.warnings, ...result.emitWarnings]) {
      ConsoleOutput.warning(warning);
    }

    if (options.dryRun) {
      ConsoleOutput.newline();
      console.log(result.prsContent);
      return;
    }

    // Write output
    const outputDir = resolve(options.output ?? '.promptscript');
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }

    const outputPath = resolve(outputDir, 'imported.prs');
    if (existsSync(outputPath) && !options.force) {
      spinner.stop();
      reportOutputConflict(outputPath);
      return;
    }
    writeFileSync(outputPath, result.prsContent, 'utf-8');
    ConsoleOutput.success(`Written to ${outputPath}`);

    // Run roundtrip validation if requested
    if (options.validate) {
      const valSpinner = createSpinner('Validating roundtrip...').start();
      const valResult = await validateRoundtrip(filepath);

      if (valResult.valid) {
        valSpinner.succeed('Roundtrip validation passed');
      } else {
        valSpinner.fail('Roundtrip validation failed');
        for (const err of valResult.errors) {
          ConsoleOutput.error(err);
        }
        process.exitCode = 1;
      }
    }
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
