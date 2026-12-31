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
import type { MarkdownSection } from './markdown.js';
import type { FormatParser } from './types.js';

/** Up to the last rules folder. `old.rulesync` is another folder. */
const RULES_DIR = /^(?:.*\/)?\.rulesync\/rules\//s;
const EVERY_FILE = new Set(['**', '**/*']);
const READ_KEYS = new Set(['root', 'localRoot', 'globs', 'targets', 'agentsmd']);
/** Keys of a tool which a list of targets already stands for */
const SWITCHES = new Set(['enabled', 'disabled', 'disable']);
const CLAUDE_PATHS = 'claudecode.paths';

type Fields = Record<string, unknown>;

function fieldsOf(value: unknown): Fields {
  return typeof value === 'object' && value !== null ? (value as Fields) : {};
}

/** The folder of a package which the rule is for. `auto` takes it from the globs. */
function subproject(fields: Fields): string | undefined {
  const path = textOf(fieldsOf(fields['agentsmd'])['subprojectPath'])?.replaceAll('\\', '/');
  if (!path || path === 'auto') return undefined;
  const names = path.split('/').filter((name) => name !== '' && name !== '.');
  const folder = (path.startsWith('/') ? '/' : '') + names.join('/');
  return folder || undefined;
}

function isOutside(folder: string): boolean {
  return /^(?:\/|[A-Za-z]:)/.test(folder) || folder.split('/').includes('..');
}

interface Scope {
  /** The globs which limit a rule, or none when it is for the whole project */
  globs: string[];
  warnings: string[];
}

/** An item of a list is one glob, also with a comma in the name of a folder. */
function globsOf(value: unknown): Scope {
  if (typeof value === 'string') return { globs: parseGlobs(value), warnings: [] };
  const items: unknown[] = Array.isArray(value) ? value : [value];
  const filled = items.filter((item) => item !== undefined && !isEmptyItem(item));
  const texts = filled.filter((item) => typeof item === 'string');
  const globs = texts.map((item) => item.trim());
  if (texts.length === filled.length) return { globs, warnings: [] };
  const rest = globs.length > 0 ? `the rule keeps ${globs.join(', ')}` : 'it has no other glob';
  return { globs, warnings: [`a value of "globs" is no text and was not used, ${rest}`] };
}

/** Claude Code can have its own globs, which count when no other target reads the rule. */
function claudePaths(fields: Fields, onlyFor: readonly string[] | undefined): unknown {
  const isOnlyClaude = onlyFor?.length === 1 && onlyFor[0] === 'claude';
  return isOnlyClaude ? fieldsOf(fields['claudecode'])['paths'] : undefined;
}

function scopeOf(fields: Fields, onlyFor: readonly string[] | undefined): Scope {
  const { globs, warnings } = globsOf(claudePaths(fields, onlyFor) ?? fields['globs']);
  const scope = placeOf(fields, globs);
  return { globs: scope.globs, warnings: [...warnings, ...scope.warnings] };
}

/** In rulesync only `AGENTS.md` knows the folder, so the globs of a rule go first. */
function placeOf(fields: Fields, all: string[]): Scope {
  const globs = all.some((glob) => EVERY_FILE.has(glob)) ? [] : all;
  const folder = subproject(fields);
  const key = `agentsmd.subprojectPath "${folder}"`;
  if (fields['root'] === true || fields['localRoot'] === true) {
    const lost = [
      ...(globs.length > 0 ? [`globs ${globs.join(', ')}`] : []),
      ...(folder ? [key] : []),
    ];
    const warnings = lost.map(
      (text) => `a root rule is for the whole project, without its ${text}`
    );
    return { globs: [], warnings };
  }
  if (!folder) return { globs, warnings: [] };
  if (isOutside(folder)) {
    return { globs, warnings: [`${key} is outside of the project and was not used`] };
  }
  if (globs.length > 0) {
    return {
      globs,
      warnings: [`${key} was not used, the rule keeps its globs ${globs.join(', ')}`],
    };
  }
  return {
    globs: [`${folder}/**`],
    warnings: [`the rule is now only for ${folder}/** in every target (agentsmd.subprojectPath)`],
  };
}

function isForEveryTool(targets: unknown): boolean {
  return !Array.isArray(targets) || targets.length === 0 || targets.includes('*');
}

/** A key without a place, or each one below it. */
function pathsOf(key: string, value: unknown): string[] {
  const names = Array.isArray(value) ? [] : Object.keys(fieldsOf(value));
  return names.length === 0 ? [key] : names.map((name) => `${key}.${name}`);
}

function warningsOf(
  { data, notes }: Frontmatter,
  isScoped: boolean,
  onlyFor: readonly string[] | undefined
): string[] {
  const warnings = notes.map((note) => `frontmatter: ${note}`);
  if (!data) return ['frontmatter is not valid YAML, so its keys were not imported'];
  const targets = data['targets'];
  if (!onlyFor && !isForEveryTool(targets)) {
    warnings.push(
      `the rule was only for ${(targets as unknown[]).join(', ')}, now it is for every target`
    );
  }
  const others = Object.keys(fieldsOf(data['agentsmd'])).filter((key) => key !== 'subprojectPath');
  const dropped = Object.keys(data).filter(
    (key) =>
      !READ_KEYS.has(key) && !(key === 'description' && isScoped) && !isEmptyItem(data[key] ?? null)
  );
  const isUsed = (key: string): boolean =>
    onlyFor !== undefined &&
    (SWITCHES.has(key.slice(key.indexOf('.') + 1)) ||
      (key === CLAUDE_PATHS && claudePaths(data, onlyFor) !== undefined));
  const lost = dropped.flatMap((key) => pathsOf(key, data[key])).filter((key) => !isUsed(key));
  for (const key of [...lost, ...others.map((name) => `agentsmd.${name}`)]) {
    warnings.push(`frontmatter key "${key}" was not imported`);
  }
  return warnings;
}

/** Rules can be in folders, so the folder is a part of the name. */
function entryNameOf(filename: string): string {
  const path = filename.replaceAll('\\', '/');
  // `--format rulesync` takes files from any place
  const name = RULES_DIR.test(path)
    ? path.replace(RULES_DIR, '')
    : path.slice(path.lastIndexOf('/') + 1);
  return name.replace(/\.md$/i, '').replaceAll('/', '-');
}

function guardSection(
  { data, body }: Frontmatter,
  applyTo: string[],
  filename: string,
  warnings: string[]
): MarkdownSection {
  const entryName = entryNameOf(filename);
  const content = trimBlankLines(body);
  const own = textOf(data?.['description']);
  const hasOwn = own !== undefined && own !== '';
  const description = hasOwn ? own : extractDescription(content, entryName);
  return {
    heading: entryName,
    level: 1,
    content,
    rawLines: content.split('\n'),
    metadata: {
      type: 'instruction',
      applyTo,
      assumedApplyTo: false,
      description,
      entryName,
      warnings,
    },
  };
}

/** Rule files of rulesync: text for the whole project, or a `@guards` entry for its globs. */
export const rulesyncParser: FormatParser = {
  name: 'rulesync',

  canParse(filename: string): boolean {
    return RULES_DIR.test(filename.replaceAll('\\', '/'));
  },

  parse(content: string, filename = '', onlyFor?: readonly string[]): MarkdownSection[] {
    const frontmatter = readFrontmatter(withoutByteOrderMark(content));
    const { globs, warnings: scopeWarnings } = scopeOf(frontmatter.data ?? {}, onlyFor);
    // Only an entry can have a list of targets, so a rule for the whole project becomes one too
    const applyTo = onlyFor && globs.length === 0 ? ['**/*'] : globs;
    const isScoped = applyTo.length > 0;
    const warnings = [...warningsOf(frontmatter, isScoped, onlyFor), ...scopeWarnings];
    if (isScoped) {
      const section = guardSection(frontmatter, applyTo, filename, warnings);
      return [{ ...section, metadata: { ...section.metadata, ...(onlyFor && { onlyFor }) } }];
    }
    const sections = parseMarkdownSections(trimBlankLines(frontmatter.body));
    return sections.map((section, index) =>
      index === 0 ? { ...section, metadata: { warnings } } : section
    );
  },
};
