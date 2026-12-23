import { basename } from 'node:path';
import { withoutByteOrderMark } from '../byte-order-mark.js';
import {
  extractDescription,
  isEmptyItem,
  parseGlobs,
  readFrontmatter,
  textOf,
  type Frontmatter,
} from './github.js';
import { parseMarkdownSections, trimBlankLines } from './markdown.js';
import type { FormatParser } from './types.js';
import type { MarkdownSection } from './markdown.js';

const CURSOR_FILENAMES = ['.cursorrules', 'rules.md', '.cursor/rules.md'];

const RULE_FILE = /\.mdc$/i;
const BROKEN = 'frontmatter is not valid YAML, so the rule applies to every file';

function isAlways(data: Frontmatter['data']): boolean {
  return String(data?.['alwaysApply']).toLowerCase() === 'true';
}

/** Keys with a value that the result does not show. */
function droppedKeys(data: Record<string, unknown>, used: string[]): string[] {
  return Object.keys(data)
    .filter((key) => !used.includes(key) && !isEmptyItem(data[key] ?? null))
    .map((key) => `frontmatter key "${key}" was not imported`);
}

/** A rule that Cursor always applies is global text, like any other instruction file. */
function globalSections({ data, body, notes }: Frontmatter): MarkdownSection[] {
  const sections = parseMarkdownSections(trimBlankLines(body));
  const warnings = [
    ...notes.map((note) => `frontmatter: ${note}`),
    ...droppedKeys(data!, ['alwaysApply']),
  ];
  return sections.map((section, index) =>
    index === 0 ? { ...section, metadata: { warnings } } : section
  );
}

/** Every other rule has a scope, so it becomes one `@guards` entry. */
function guardSection(frontmatter: Frontmatter, filename: string): MarkdownSection {
  const { data, body, notes } = frontmatter;
  const entryName = basename(filename).replace(RULE_FILE, '');
  const content = trimBlankLines(body);
  const applyTo = parseGlobs(data?.['globs']);
  const description = textOf(data?.['description']);
  const used = ['globs', 'alwaysApply', ...(description === undefined ? [] : ['description'])];
  const warnings = notes.map((note) => `frontmatter: ${note}`);
  if (!data) warnings.push(`${BROKEN} and its keys were not imported`);
  else if (applyTo.length === 0) {
    warnings.push('"globs" is missing or gives no glob, so the rule applies to every file');
  }
  if (applyTo.some((glob) => /\s/.test(glob))) {
    warnings.push('a "globs" value has a space in it, check that it is one glob');
  }
  warnings.push(...droppedKeys(data ?? {}, used));

  return {
    heading: entryName,
    level: 1,
    content,
    rawLines: content.split('\n'),
    metadata: {
      type: 'instruction',
      applyTo: applyTo.length > 0 ? applyTo : ['**'],
      assumedApplyTo: applyTo.length === 0,
      description: description || extractDescription(content, entryName),
      entryName,
      warnings,
    },
  };
}

function parseRule(content: string, filename: string): MarkdownSection[] {
  const frontmatter = readFrontmatter(withoutByteOrderMark(content));
  return isAlways(frontmatter.data)
    ? globalSections(frontmatter)
    : [guardSection(frontmatter, filename)];
}

export const cursorParser: FormatParser = {
  name: 'cursor',

  canParse(filename: string, _content: string): boolean {
    const normalized = filename.replace(/\\/g, '/').toLowerCase();
    return RULE_FILE.test(normalized) || CURSOR_FILENAMES.some((p) => normalized.endsWith(p));
  },

  parse(content: string, filename?: string): MarkdownSection[] {
    return filename && RULE_FILE.test(filename)
      ? parseRule(content, filename)
      : parseMarkdownSections(content);
  },
};
