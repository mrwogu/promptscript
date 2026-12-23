import { basename, dirname, resolve } from 'node:path';
import { withoutByteOrderMark } from './byte-order-mark.js';
import { scanLines, type LineState } from './markdown-fence.js';
import { readFrontmatter } from './parsers/github.js';

/**
 * A line that holds nothing but an `@path` import, such as `@AGENTS.md`.
 * Four or more leading spaces make an indented code block, so those lines do not match.
 */
const REFERENCE_LINE = /^ {0,3}@(\S+)\s*$/;
const HEADING_LINE = /^ {0,3}#{1,6}\s/;
/** The start of an HTML block that shows its text as it is written. */
const RAW_HTML_START =
  /^[ \t]{0,3}(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?<(pre|script|style|textarea)(?=[\s/>]|$)/i;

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

/** The lines from such a start to its closing tag. */
function rawHtmlLines(lines: string[], states: LineState[]): Set<number> {
  const raw = new Set<number>();
  let closer: string | undefined;
  for (const [index, line] of lines.entries()) {
    const tag = states[index]!.inside ? undefined : RAW_HTML_START.exec(line)?.[1];
    closer ??= tag && `</${tag.toLowerCase()}>`;
    if (closer === undefined) continue;
    raw.add(index);
    if (line.toLowerCase().includes(closer)) closer = undefined;
  }
  return raw;
}

/** How many lines the frontmatter takes, which is not Markdown text. */
function frontmatterLength(content: string): number {
  const text = withoutByteOrderMark(content);
  return text.split('\n').length - readFrontmatter(text).body.split('\n').length;
}

/** Every heading may say something, unless it only repeats the file name. */
function findLostHeadings(headings: string[], filePath: string): string[] {
  const fileName = basename(filePath).toLowerCase();
  return headings
    .map((line) => line.replace(/^ *#+/, '').trim())
    .filter((text) => text.toLowerCase() !== fileName);
}

/**
 * Remove `@path` import lines that point at another file of the same import. The content of
 * that file is imported on its own, so keeping the line would load it twice. References to
 * other files, references inside a sentence and lines in frontmatter, code blocks, raw HTML
 * blocks or comments stay as they are.
 */
export function stripImportedReferences(
  content: string,
  filePath: string,
  importedPaths: ReadonlySet<string>
): StrippedReferences {
  const ownPath = resolve(filePath);
  const references: string[] = [];
  const lines = content.split('\n');
  const states = scanLines(lines);
  const raw = rawHtmlLines(lines, states);
  const bodyStart = frontmatterLength(content);
  const kept = lines.filter((line, index) => {
    // A line of a code fence or of an HTML comment is not an import
    if (states[index]!.inside || states[index]!.open) return true;
    if (index < bodyStart || raw.has(index)) return true;
    const target = REFERENCE_LINE.exec(line)?.[1];
    if (target === undefined) return true;
    const path = resolve(dirname(ownPath), target);
    if (path === ownPath || !importedPaths.has(path)) return true;
    references.push(path);
    return false;
  });
  // The frontmatter is kept as it is, and it is not text of the file
  const rest = kept.slice(bodyStart).filter((line) => line.trim() !== '');
  const isPointer = references.length > 0 && rest.every((line) => HEADING_LINE.test(line));
  const lostHeadings = isPointer ? findLostHeadings(rest, filePath) : [];
  return { content: kept.join('\n'), references, isPointer, lostHeadings };
}
