import { basename } from 'node:path';
import { parse } from 'yaml';
import { parseMarkdownSections } from './markdown.js';
import type { FormatParser } from './types.js';
import type { MarkdownSection } from './markdown.js';

const GITHUB_PATHS = ['copilot-instructions.md', '.github/copilot-instructions.md'];
const INSTRUCTIONS_FILE = /\.instructions\.md$/i;

interface Frontmatter {
  /** Undefined when the block is not valid YAML. */
  data: Record<string, unknown> | undefined;
  body: string;
}

const FRONTMATTER = /^---[ \t]*\n(?:([\s\S]*?)\n)?---[ \t]*(?:\n|$)([\s\S]*)$/;
const KEY_LINE = /^["']?[A-Za-z_]/m;
/** A top-level `key: *...` line or a `- *...` list item. */
const STAR_VALUE = /^((?:[\w-]+:|[ \t]*-)[ \t]+)(\*.*)$/;

/**
 * `*` starts a YAML alias, but people write globs like `**\/*.ts` without quotes.
 * A value with quotes of its own stays as it is, so it cannot give a wrong glob.
 */
function quoteStarValue(line: string): string {
  const [, start, value] = STAR_VALUE.exec(line) ?? [];
  if (start === undefined || value === undefined || /["']/.test(value)) return line;
  const comment = value.search(/[ \t]#/);
  const end = comment < 0 ? value.length : comment;
  return `${start}${JSON.stringify(value.slice(0, end).trimEnd())}${value.slice(end)}`;
}

function parseYaml(yaml: string): unknown {
  try {
    return parse(yaml);
  } catch {
    return parse(yaml.split('\n').map(quoteStarValue).join('\n'));
  }
}

/** Split off the frontmatter. A block that is not a mapping is part of the text. */
function readFrontmatter(content: string): Frontmatter {
  const match = FRONTMATTER.exec(content);
  if (!match) return { data: {}, body: content };
  const [, yaml = '', body = ''] = match;
  try {
    const data: unknown = parseYaml(yaml) ?? {};
    return typeof data === 'object' && !Array.isArray(data)
      ? { data: data as Record<string, unknown>, body }
      : { data: {}, body: content };
  } catch {
    return KEY_LINE.test(yaml) ? { data: undefined, body } : { data: {}, body: content };
  }
}

function droppedKeys(data: Record<string, unknown>, applyTo: string[]): string[] {
  const used = new Set<string>();
  if (applyTo.length > 0) used.add('applyTo');
  if (textOf(data['description']) !== undefined) used.add('description');
  return Object.keys(data).filter((key) => !used.has(key));
}

/** Trimmed text, an empty string for no value, or undefined for another type. */
function textOf(value: unknown): string | undefined {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value.trim() : undefined;
}

/** Commas separate globs, except inside braces. */
function splitGlobs(value: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const char of value) {
    if (char === '{') depth++;
    if (char === '}') depth--;
    if (char === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** Globs of a string or a list of strings. Anything else gives none. */
function parseGlobs(value: unknown): string[] {
  const values: unknown[] = Array.isArray(value) ? value : [value];
  return values.every((item) => typeof item === 'string') ? values.flatMap(splitGlobs) : [];
}

/** One `@guards` entry for the whole file. */
function instructionSection(
  { data, body }: Frontmatter,
  applyTo: string[],
  filename: string
): MarkdownSection {
  const entryName = deriveEntryName(filename);
  const description = textOf(data?.['description']) || extractDescription(body, entryName);
  const content = body.trim();
  const warnings = data
    ? droppedKeys(data, applyTo).map((key) => `frontmatter key "${key}" was not imported`)
    : ['frontmatter is not valid YAML, so applyTo and the other keys were not imported'];

  return {
    heading: entryName,
    level: 1,
    content,
    rawLines: content.split('\n'),
    metadata: {
      type: 'instruction',
      // Without a usable applyTo the text must not be lost, so it applies everywhere.
      applyTo: applyTo.length > 0 ? applyTo : ['**'],
      assumedApplyTo: applyTo.length === 0,
      description,
      entryName,
      warnings,
    },
  };
}

function deriveEntryName(filename: string): string {
  return basename(filename).replace(INSTRUCTIONS_FILE, '');
}

function extractDescription(body: string, entryName: string): string {
  const headingMatch = /^#\s+(.+)$/m.exec(body);
  return headingMatch ? headingMatch[1]!.trim() : `${entryName} rules`;
}

export const githubParser: FormatParser = {
  name: 'github',

  canParse(filename: string, content: string): boolean {
    const normalized = filename.replace(/\\/g, '/').toLowerCase();
    if (GITHUB_PATHS.some((p) => normalized.endsWith(p))) return true;
    if (normalized.includes('.github/instructions/')) return true;
    if (INSTRUCTIONS_FILE.test(normalized)) return true;
    if (content && /^---\s*\n[\s\S]*?applyTo:/m.test(content)) return true;
    return false;
  },

  parse(content: string, filename?: string): MarkdownSection[] {
    const text = content.replace(/^\uFEFF/, '');

    if (filename) {
      const frontmatter = readFrontmatter(text);
      const applyTo = parseGlobs(frontmatter.data?.['applyTo']);
      if (applyTo.length > 0 || INSTRUCTIONS_FILE.test(filename)) {
        return [instructionSection(frontmatter, applyTo, filename)];
      }
    }

    return parseMarkdownSections(content);
  },
};
