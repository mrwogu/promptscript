import { basename } from 'node:path';
import type { FileReport } from '@promptscript/importer';
import { stripControlCharacters } from '../commands/release/git.js';
import { ConsoleOutput, isVerbose } from '../output/console.js';

export type SectionReport = Pick<FileReport, 'file' | 'sectionCount' | 'lowConfidence'>;

/** The file of an import which has a block. */
export function fileWithBlock(files: ReadonlyMap<string, string>, block: string): string {
  const found = [...files].find(([, content]) => `\n${content}`.includes(`\n@${block} {`));
  return found?.[0] ?? 'project.prs';
}

/** `1 file` or `2 files`. */
export function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** The warnings without those which `printTextSections` says in one line. */
export function otherWarnings(
  warnings: readonly string[],
  reports: readonly SectionReport[]
): string[] {
  const low = new Set(
    reports.flatMap(({ lowConfidence = [] }) => lowConfidence.map(({ warning }) => warning))
  );
  return warnings.filter((warning) => !low.has(warning));
}

/**
 * Say for each file how many sections have a heading which the importer does not know. Their text
 * is kept, so this is no warning.
 *
 * @param path - The file with the text, or none when nothing is written
 */
export function printTextSections(
  reports: readonly SectionReport[],
  { block, path }: { block: string; path?: string }
): void {
  const place = path === undefined ? '' : ` of ${path}`;
  for (const { file, sectionCount, lowConfidence = [] } of reports) {
    const count = lowConfidence.length;
    if (count === 0) continue;
    ConsoleOutput.info(
      stripControlCharacters(
        `${basename(file)}: ${count} of ${counted(sectionCount, 'section')} ` +
          `${count === 1 ? 'has' : 'have'} a heading that PromptScript does not know. ` +
          `${count === 1 ? 'Its' : 'Their'} text is kept in the @${block} block${place}.`
      )
    );
    if (!isVerbose()) continue;
    for (const { heading } of lowConfidence) {
      ConsoleOutput.muted(`  ${stripControlCharacters(heading)}`);
    }
  }
}
