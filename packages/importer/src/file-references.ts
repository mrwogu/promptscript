import { dirname, resolve } from 'node:path';

/**
 * A line that holds nothing but an `@path` import, such as `@AGENTS.md`.
 * Four or more leading spaces make an indented code block, so those lines do not match.
 */
const REFERENCE_LINE = /^ {0,3}@(\S+)\s*$/;
/** The marker of an opening or closing code fence. */
const FENCE_MARKER = /^(`{3,}|~{3,})/;
const HEADING_LINE = /^#{1,6}\s/;
const WORD_SEPARATOR = /[^\p{L}\p{N}]+/u;
/** Words of a heading that only names a file. Any other word may be an instruction. */
const TITLE_WORDS = new Set([
  'agent',
  'agents',
  'ai',
  'claude',
  'code',
  'codex',
  'context',
  'copilot',
  'cursor',
  'gemini',
  'github',
  'guidelines',
  'instructions',
  'local',
  'md',
  'memory',
  'project',
  'rules',
  'see',
  'shared',
]);

/** Content of one instruction file without the references to files of the same import. */
export interface StrippedReferences {
  content: string;
  /** Absolute paths of the referenced files, in order. */
  references: string[];
  /** True when references were removed and only headings and blank lines are left. */
  isPointer: boolean;
}

/** Tell for every line whether it is a code fence or sits inside a fenced block. */
function findFencedLines(lines: string[]): boolean[] {
  let openFence: string | undefined;
  return lines.map((line) => {
    const text = line.trim();
    const marker = FENCE_MARKER.exec(text)?.[1];
    if (openFence !== undefined) {
      // Only a bare fence of the same kind and at least the same length closes the block.
      if (text === marker && marker.startsWith(openFence)) openFence = undefined;
      return true;
    }
    if (marker === undefined) return false;
    // Backticks after a backtick fence make it inline code.
    if (marker.startsWith('`') && text.slice(marker.length).includes('`')) return false;
    openFence = marker;
    return true;
  });
}

function isTitle(heading: string): boolean {
  const words = heading.toLowerCase().split(WORD_SEPARATOR).filter(Boolean);
  return words.every((word) => TITLE_WORDS.has(word));
}

/**
 * Remove `@path` import lines that point at another file of the same import. The content of
 * that file is imported on its own, so keeping the line would load it twice. References to
 * other files, references inside a sentence and lines in code blocks stay as they are.
 * A file whose headings carry their own text above the references is left unchanged.
 */
export function stripImportedReferences(
  content: string,
  filePath: string,
  importedPaths: ReadonlySet<string>
): StrippedReferences {
  const ownPath = resolve(filePath);
  const references: string[] = [];
  const lines = content.split('\n');
  const fenced = findFencedLines(lines);
  const kept = lines.filter((line, index) => {
    if (fenced[index]) return true;
    const target = REFERENCE_LINE.exec(line)?.[1];
    if (target === undefined) return true;
    const path = resolve(dirname(ownPath), target);
    if (path === ownPath || !importedPaths.has(path)) return true;
    references.push(path);
    return false;
  });
  const rest = kept.filter((line) => line.trim() !== '');
  const headingsOnly = references.length > 0 && rest.every((line) => HEADING_LINE.test(line));
  if (headingsOnly && !rest.every(isTitle)) {
    return { content, references: [], isPointer: false };
  }
  return { content: kept.join('\n'), references, isPointer: headingsOnly };
}
