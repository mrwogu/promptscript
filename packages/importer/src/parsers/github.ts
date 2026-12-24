import { basename } from 'node:path';
import {
  isAlias,
  isCollection,
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  parseDocument,
  type Document,
} from 'yaml';
import { describeYamlError } from '@promptscript/core';
import { withoutByteOrderMark } from '../byte-order-mark.js';
import { parseMarkdownSections, readHeadings, trimBlankLines } from './markdown.js';
import type { FormatParser } from './types.js';
import type { MarkdownSection } from './markdown.js';

const GITHUB_PATHS = ['copilot-instructions.md', '.github/copilot-instructions.md'];
const INSTRUCTIONS_FILE = /\.instructions\.md$/i;

export interface Frontmatter {
  /** Undefined when the block is not valid YAML. */
  data: Record<string, unknown> | undefined;
  body: string;
  /** What the YAML parser said about the block. */
  notes: string[];
}

interface Yaml {
  data: unknown;
  notes: string[];
  /** Notes of the keys which were left out of `data` */
  keyNotes: string[];
}

const FRONTMATTER = /^---[ \t]*\n(?:([\s\S]*?)\n)?---[ \t]*(?:\n|$)([\s\S]*)$/;
const KEY_LINE = /^["']?[A-Za-z_]/m;
const TOP_KEY = /^["']?([\w-]+)["']?[ \t]*:(.*)$/;
const LIST_ITEM = /^([ \t]*-[ \t]+)([^ \t].*)$/;
const KEY_VALUE = /^([^:]*:[ \t]+)([^ \t].*)$/;
const GLOB_KEYS = new Set(['applyTo', 'globs', 'paths']);

/**
 * `*` starts a YAML alias and `!` a tag, but people write globs like `**\/*.ts` or
 * `!src/**` without quotes. A glob with quotes of its own stays as it is, so it
 * cannot give a wrong glob.
 */
function quoteValue(start: string, value: string, isGlob: boolean): string {
  const comment = value.search(/[ \t]#/);
  const end = comment < 0 ? value.length : comment;
  const glob = value.slice(0, end).trimEnd();
  const plain = /^(?:\*|![^!\s])/.test(glob) && !(isGlob && /["']/.test(glob));
  return start + (plain ? JSON.stringify(glob) + value.slice(end) : value);
}

/** A colon followed by a space makes a plain value a mapping, which is not valid there. */
function quoteColon(start: string, value: string): string {
  return /^["'[{|>&!]/.test(value) ? start + value : start + JSON.stringify(value.trimEnd());
}

/** Quote the values of the glob keys and `description`. Other keys stay as they are. */
function quoteGlobs(yaml: string): string {
  let key = '';
  let inList = false;
  return yaml
    .split('\n')
    .map((line) => {
      const top = TOP_KEY.exec(line);
      if (top) {
        key = top[1]!;
        const value = top[2]!.trim();
        inList = value === '' || value.startsWith('#');
        const pair = GLOB_KEYS.has(key) || key === 'description' ? KEY_VALUE.exec(line) : null;
        if (!pair) return line;
        return key === 'description' && pair[2]!.includes(': ')
          ? quoteColon(pair[1]!, pair[2]!)
          : quoteValue(pair[1]!, pair[2]!, GLOB_KEYS.has(key));
      }
      const item = LIST_ITEM.exec(line);
      if (item) {
        return inList && GLOB_KEYS.has(key) ? quoteValue(item[1]!, item[2]!, true) : line;
      }
      const text = line.trim();
      if (text !== '' && text !== '-' && !text.startsWith('#')) inList = false;
      return line;
    })
    .join('\n');
}

/** YAML reads `! a/**` as a tag and drops the `!`, so the negation would be lost. */
function loneTagNotes(document: Document): string[] {
  const notes: string[] = [];
  for (const key of GLOB_KEYS) {
    const node = document.get(key, true);
    for (const item of isSeq(node) ? node.items : [node]) {
      if (isScalar(item) && item.tag === '!') {
        notes.push(`${key}: a value that starts with "! " was read without the "!"`);
      }
    }
  }
  return notes;
}

/**
 * A key which is a map or a list becomes a string that holds its text, so it is left out.
 * Its note gives the place only.
 */
function dropCollectionKeys(document: Document, lines: LineCounter): Yaml {
  const data = document.toJS() as unknown;
  const places: string[] = [];
  for (const { key } of isMap(document.contents) ? document.contents.items : []) {
    const node = isAlias(key) ? key.resolve(document) : key;
    if (!isCollection(node)) continue;
    // The range of a block map starts at the colon of its first pair
    const start = isMap(key) && !key.flow ? key.items[0]!.key : key;
    const { line, col } = lines.linePos((start as { range: [number] }).range[0]);
    places.push(`at line ${line}, column ${col}`);
  }
  if (places.length === 0) return { data, notes: [], keyNotes: [] };

  const keyed = document.toJS({ mapAsMap: true }) as Map<unknown, unknown>;
  const names = [...keyed.keys()]
    .filter(
      (key): key is string | number | boolean | null => key === null || typeof key !== 'object'
    )
    .map((key) => String(key ?? ''));
  const values = data as Record<string, unknown>;
  return {
    data: Object.fromEntries(names.map((name) => [name, values[name]])),
    notes: [],
    keyNotes: places.map((place) => `a key that is a map or a list was not imported ${place}`),
  };
}

/** Parse without the warnings that Node would print. Throws on broken YAML. */
function loadYaml(yaml: string): Yaml {
  const lineCounter = new LineCounter();
  // The empty line stands for the opening `---`, so places count the lines of the file
  const document = parseDocument(`\n${yaml}`, { logLevel: 'error', lineCounter });
  if (document.errors.length > 0) throw document.errors[0];
  const notes = document.warnings.map((warning) => describeYamlError(warning));
  const read = dropCollectionKeys(document, lineCounter);
  return { ...read, notes: [...notes, ...loneTagNotes(document)] };
}

/** Try the text as it is, and with quoted globs when that gives a problem. */
function parseYaml(yaml: string): Yaml {
  let asWritten: Yaml | undefined;
  try {
    asWritten = loadYaml(yaml);
    if (asWritten.notes.length === 0) return asWritten;
  } catch {
    // The quoted text is the second chance.
  }
  try {
    return loadYaml(quoteGlobs(yaml));
  } catch (error) {
    if (asWritten) return asWritten;
    throw error;
  }
}

/** Split off the frontmatter. A block that is not a mapping is part of the text. */
export function readFrontmatter(content: string): Frontmatter {
  const text = { data: {}, body: content, notes: [] };
  const match = FRONTMATTER.exec(content);
  if (!match) return text;
  const [, yaml = '', rest = ''] = match;
  // Some tools write the frontmatter above the mark of the file
  const body = withoutByteOrderMark(rest);
  try {
    const parsed = parseYaml(yaml);
    const { data } = parsed;
    const notes = [...parsed.notes, ...parsed.keyNotes];
    if (data === null || data === undefined) return { data: {}, body, notes };
    return typeof data === 'object' && !Array.isArray(data)
      ? { data: data as Record<string, unknown>, body, notes }
      : text;
  } catch {
    return KEY_LINE.test(yaml) ? { data: undefined, body, notes: [] } : text;
  }
}

function droppedKeys(data: Record<string, unknown>): string[] {
  const used = new Set<string>();
  // A missing or unusable applyTo has a warning of its own.
  used.add('applyTo');
  if (textOf(data['description']) !== undefined) used.add('description');
  return Object.keys(data).filter((key) => !used.has(key));
}

/** Trimmed text, an empty string for no value, or undefined for another type. */
export function textOf(value: unknown): string | undefined {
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
    if ((char === ',' && depth === 0) || char === '\n') parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

export function isEmptyItem(value: unknown): boolean {
  return value === null || (typeof value === 'string' && value.trim() === '');
}

/** Globs of a string or a list of strings. Anything else gives none. */
export function parseGlobs(value: unknown): string[] {
  const values: unknown[] = Array.isArray(value)
    ? value.filter((item) => !isEmptyItem(item))
    : [value];
  return values.every((item) => typeof item === 'string') ? values.flatMap(splitGlobs) : [];
}

function instructionWarnings({ data, notes }: Frontmatter, applyTo: string[]): string[] {
  const everywhere = 'so the file applies to every file';
  if (!data) return [`frontmatter is not valid YAML, ${everywhere} and its keys were not imported`];

  const warnings = notes.map((note) => `frontmatter: ${note}`);
  const list = data['applyTo'];
  if (Array.isArray(list) && list.some(isEmptyItem)) {
    warnings.push('an empty applyTo list item was not imported');
  }
  if (applyTo.length === 0) warnings.push(`"applyTo" is missing or gives no glob, ${everywhere}`);
  if (applyTo.some((glob) => /\s/.test(glob))) {
    warnings.push('an applyTo glob has a space in it, check that it is one glob');
  }
  const dropped = droppedKeys(data).map((key) => `frontmatter key "${key}" was not imported`);
  return [...warnings, ...dropped];
}

/** One `@guards` entry for the whole file. */
function instructionSection(
  frontmatter: Frontmatter,
  applyTo: string[],
  filename: string
): MarkdownSection {
  const { data, body } = frontmatter;
  const entryName = deriveEntryName(filename);
  const description = textOf(data?.['description']) || extractDescription(body, entryName);
  const content = trimBlankLines(body);
  const warnings = instructionWarnings(frontmatter, applyTo);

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

export function extractDescription(body: string, entryName: string): string {
  const title = readHeadings(body.split(/\r?\n/)).find((heading) => heading?.level === 1);
  return title?.text || `${entryName} rules`;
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
    const text = withoutByteOrderMark(content);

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
