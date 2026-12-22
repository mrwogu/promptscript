import { dirname, resolve } from 'node:path';
import { openAfterLines } from './markdown-fence.js';

/**
 * A line that holds nothing but an `@path` import, such as `@AGENTS.md`.
 * Four or more leading spaces make an indented code block, so those lines do not match.
 */
const REFERENCE_LINE = /^ {0,3}@(\S+)\s*$/;
const HEADING_LINE = /^#{1,6}\s/;
/** Content of one instruction file without the references to files of the same import. */
export interface StrippedReferences {
  content: string;
  /** Absolute paths of the referenced files, in order. */
  references: string[];
  /** True when references were removed and only headings and blank lines are left. */
  isPointer: boolean;
  /** Heading text of a pointer file that is not imported. */
  lostHeadings: string[];
}

/** The only H1 of a file is its title. The text of any other heading may say something. */
function findLostHeadings(headings: string[]): string[] {
  const titles = headings.filter((line) => line.startsWith('# '));
  const title = titles.length === 1 ? titles[0] : undefined;
  return headings.filter((line) => line !== title).map((line) => line.replace(/^#+/, '').trim());
}

/**
 * Remove `@path` import lines that point at another file of the same import. The content of
 * that file is imported on its own, so keeping the line would load it twice. References to
 * other files, references inside a sentence and lines in code blocks or comments stay as they are.
 */
export function stripImportedReferences(
  content: string,
  filePath: string,
  importedPaths: ReadonlySet<string>
): StrippedReferences {
  const ownPath = resolve(filePath);
  const references: string[] = [];
  const lines = content.split('\n');
  const open = openAfterLines(lines);
  const kept = lines.filter((line, index) => {
    // A line of a code fence or of an HTML comment is not an import
    if (open[index] !== null || (open[index - 1] ?? null) !== null) return true;
    const target = REFERENCE_LINE.exec(line)?.[1];
    if (target === undefined) return true;
    const path = resolve(dirname(ownPath), target);
    if (path === ownPath || !importedPaths.has(path)) return true;
    references.push(path);
    return false;
  });
  const rest = kept.filter((line) => line.trim() !== '');
  const isPointer = references.length > 0 && rest.every((line) => HEADING_LINE.test(line));
  const lostHeadings = isPointer ? findLostHeadings(rest) : [];
  return { content: kept.join('\n'), references, isPointer, lostHeadings };
}
