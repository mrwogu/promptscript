import { ConfidenceLevel, sectionText, type ScoredSection } from './confidence.js';
import type { MergedBlock } from './merger.js';
import { oneLine } from './one-line.js';
import { trimBlankLines } from './parsers/markdown.js';
import { createScopeIds, itemTexts, splitItemUnits } from './text-units.js';

export interface EmitOptions {
  projectName: string;
}

/** The syntax version that reads a long fence. */
const LONG_FENCE_SYNTAX = '1.7.0';

/**
 * The quotes around a text block. Text that holds three quotes needs a long fence: four or more
 * quotes that no line of the text starts with. A multiple of three would be empty blocks.
 */
function textFence(content: string): string {
  if (!content.includes('"""')) return '"""';
  const starts = new Set(
    content.split('\n').map((line) => /^"*/.exec(line.trimStart())![0].length)
  );
  let length = 4;
  while (length % 3 === 0 || starts.has(length)) length++;
  return '"'.repeat(length);
}

/** Only a long fence line starts with four quotes. */
function hasLongFence(lines: string[]): boolean {
  return lines.some((line) => line.trimStart().startsWith('""""'));
}

const STRING_ESCAPES: Record<string, string> = {
  '\\': String.raw`\\`,
  '"': String.raw`\"`,
  '\n': String.raw`\n`,
  '\t': String.raw`\t`,
  '\r': String.raw`\r`,
};

function quoteStringLiteral(value: string): string {
  return `"${value.replaceAll(/["\\\n\t\r]/g, (ch) => STRING_ESCAPES[ch]!)}"`;
}

function appendTextBlockLines(lines: string[], content: string, indent = '  '): void {
  const fence = textFence(content);
  lines.push(`${indent}${fence}`);
  for (const contentLine of content.split('\n')) {
    lines.push(`    ${contentLine}`);
  }
  lines.push(`${indent}${fence}`);
}

/** A guard body is a property, so a string can hold what a text block cannot. */
function guardContentLines(content: string): string[] {
  if (content.includes('"""')) {
    return [`    content: ${quoteStringLiteral(trimBlankLines(content))}`];
  }
  const lines: string[] = [];
  appendTextBlockLines(lines, content, '    ');
  lines[0] = '    content: """';
  return lines;
}

function itemsOf(contents: string[]): string[] {
  const ids = createScopeIds();
  const units = contents.flatMap((content) => splitItemUnits(content, ids));
  return itemTexts(units).filter((text) => text !== null);
}

function standardsLines(items: string[]): string[] {
  const entries = items.map((item, index) => {
    const suffix = index < items.length - 1 ? ',' : '';
    return `    ${quoteStringLiteral(item)}${suffix}`;
  });
  return ['  code: [', ...entries, '  ]'];
}

function blockBody(blockName: string, contents: string[]): string[] {
  if (blockName === 'restrictions') {
    return itemsOf(contents).map((item) => `  - ${quoteStringLiteral(item)}`);
  }
  // Text @standards would be dropped by the compiler, so it is always a list.
  if (blockName === 'standards') {
    const items = itemsOf(contents);
    return items.length > 0 ? standardsLines(items) : [];
  }
  const text = contents.filter((content) => content.trim() !== '').join('\n\n');
  const lines: string[] = [];
  if (text) appendTextBlockLines(lines, text);
  return lines;
}

/** Keys of `@guards` that the formatters read as settings, not as a named entry. */
const RESERVED_GUARD_NAMES = new Set(['globs', 'glob', 'files', 'activation']);

/** The parser refuses `__proto__` as a key, and an empty name says nothing. */
function guardName(name: string): string {
  if (name === '__proto__') return 'proto';
  if (RESERVED_GUARD_NAMES.has(name)) return `${name}-rules`;
  return name || 'rules';
}

/** Two files can have the same name, and every entry needs its own key. */
function uniqueName(name: string, taken: Set<string>): string {
  let unique = name;
  let count = 1;
  while (taken.has(unique)) {
    unique = `${name}-${++count}`;
  }
  taken.add(unique);
  return unique;
}

function guardsLines(sections: ScoredSection[], takenNames: readonly string[] = []): string[] {
  const taken = new Set(takenNames);
  const lines = ['@guards {'];
  for (const section of sections) {
    const meta = section.metadata;
    const entryName = (meta?.['entryName'] as string) ?? section.heading;
    const applyTo = (meta?.['applyTo'] as string[]) ?? [];
    const onlyFor = meta?.['onlyFor'] as string[] | undefined;
    const description = (meta?.['description'] as string) ?? `${entryName} rules`;
    const name = uniqueName(guardName(entryName), taken);
    if (meta?.['assumedApplyTo'] === true) {
      lines.push(`  # REVIEW: ${oneLine(name)} has no usable applyTo, so it applies to every file`);
    }
    lines.push(
      // Always quoted: a bare `true`, `use` or `meta` does not parse.
      `  ${quoteStringLiteral(name)}: {`,
      `    applyTo: [${applyTo.map(quoteStringLiteral).join(', ')}]`,
      ...(onlyFor ? [`    onlyFor: [${onlyFor.map(quoteStringLiteral).join(', ')}]`] : []),
      `    description: ${quoteStringLiteral(description)}`,
      ...guardContentLines(section.content),
      '  }'
    );
  }
  lines.push('}');
  return lines;
}

/** The lines of a block, or none when there is nothing to write. */
function renderBlock(blockName: string, contents: string[]): string[] {
  const body = blockBody(blockName, contents);
  return body.length > 0 ? [`@${blockName} {`, ...body, '}'] : [];
}

function metaLines(projectName: string, syntax: string): string[] {
  return ['@meta {', `  id: ${quoteStringLiteral(projectName)}`, `  syntax: "${syntax}"`, '}'];
}

/**
 * From syntax 1.5.0 a `## Heading` that starts a text block becomes the section
 * title. Below it, the heading is part of the text.
 */
const TITLE_SYNTAX = '1.5.0';

/** From this version a list in `onlyFor` counts. */
const TARGET_LIST_SYNTAX = '1.8.0';

/** The blocks whose first text can give the section title. */
const TITLED_BLOCKS = new Set(['identity', 'context', 'shortcuts', 'knowledge']);

function isOlder(version: string, than: string): boolean {
  return version.localeCompare(than, 'en', { numeric: true }) < 0;
}

/**
 * Put an empty text before a heading that starts a block of a file that moves to
 * a newer syntax. Only the first text can give the title, so the output stays as
 * it was. An `@header` would change how some targets print the section.
 */
function keepHeadings(lines: string[]): string[] {
  return lines.flatMap((line, index) => {
    const block = /^@(\w+) \{$/.exec(line)?.[1] ?? '';
    const first = lines.slice(index + 2).find((text) => text.trim() !== '');
    return TITLED_BLOCKS.has(block) && /^##[ \t]/.test(first?.trimStart() ?? '')
      ? [
          line,
          '  # Empty on purpose: without it, the heading below becomes the section title',
          '  """',
          '  """',
        ]
      : [line];
  });
}

export function emitPrs(sections: ScoredSection[], options: EmitOptions): string {
  const lines: string[] = [];

  // Group sections by target block, preserving order of first occurrence
  const grouped = groupByBlock(sections);

  for (const [block, blockSections] of grouped) {
    const contents = blockSections.map(sectionText);
    const rendered = block === 'guards' ? [] : renderBlock(block, contents);
    if (block !== 'guards' && rendered.length === 0) continue;

    lines.push('');

    // Add REVIEW comments for non-HIGH confidence sections
    const needsReview = blockSections.some((s) => s.level !== ConfidenceLevel.HIGH);
    if (needsReview) {
      const headings = blockSections
        .filter((s) => s.level !== ConfidenceLevel.HIGH)
        .map((s) => `"${oneLine(s.heading)}" (${Math.round(s.confidence * 100)}%)`)
        .join(', ');
      lines.push(`# REVIEW: ${headings} — verify this block classification`);
    }

    if (block === 'guards') {
      lines.push(...guardsLines(blockSections), '');
      continue;
    }

    lines.push(...rendered);
  }

  const raised = hasLongFence(lines);
  const meta = metaLines(options.projectName, raised ? LONG_FENCE_SYNTAX : '1.0.0');
  return [...meta, ...(raised ? keepHeadings(lines) : lines), ''].join('\n');
}

function groupByBlock(sections: ScoredSection[]): Map<string, ScoredSection[]> {
  const grouped = new Map<string, ScoredSection[]>();
  for (const section of sections) {
    const existing = grouped.get(section.targetBlock);
    if (existing) {
      existing.push(section);
    } else {
      grouped.set(section.targetBlock, [section]);
    }
  }
  return grouped;
}

/** The lines of one block of a modular file, with its comments. */
function mergedBlockLines(block: MergedBlock, takenGuards?: readonly string[]): string[] {
  const rendered =
    block.targetBlock === 'guards'
      ? guardsLines(block.entries ?? [], takenGuards)
      : renderBlock(block.targetBlock, [block.content]);
  if (rendered.length === 0) return [];

  const lines = [...block.reviewComments];
  if (block.confidence < 0.5) {
    lines.push('# REVIEW: low confidence -- verify this mapping');
  }
  lines.push(...rendered, '');
  return lines;
}

export interface ModularEmitOptions extends EmitOptions {
  syntaxVersion?: string;
  /** Another block for the text of a block, when the project has that one in another shape */
  blockFor?: Readonly<Record<string, string>>;
  /** Names of the `@guards` entries which the project already has */
  takenGuards?: readonly string[];
}

export function emitModularFiles(
  blocks: Map<string, MergedBlock>,
  options: ModularEmitOptions
): Map<string, string> {
  const files = new Map<string, string>();
  const syntaxVersion = options.syntaxVersion ?? '1.0.0';
  const useDirectives: string[] = [];
  let needsLongFence = false;

  const fileBlockMapping: Record<string, string[]> = {
    'context.prs': ['context'],
    'standards.prs': ['standards'],
    'restrictions.prs': ['restrictions'],
    'commands.prs': ['shortcuts', 'knowledge'],
    'guards.prs': ['guards'],
  };

  for (const [filename, blockNames] of Object.entries(fileBlockMapping)) {
    const relevantBlocks = blockNames
      .map((name) => blocks.get(name))
      .filter((b): b is MergedBlock => b !== undefined);
    if (relevantBlocks.length === 0) continue;

    let lines = relevantBlocks.flatMap((block) => mergedBlockLines(block, options.takenGuards));
    if (lines.length === 0) continue;
    // A file with a long fence declares the version that reads it
    if (hasLongFence(lines)) {
      needsLongFence = true;
      lines = [...metaLines(options.projectName, LONG_FENCE_SYNTAX), '', ...keepHeadings(lines)];
    }

    const useName = filename.replace('.prs', '');
    useDirectives.push(`@use ./${useName}`);
    files.set(filename, lines.join('\n'));
  }

  const identityLines: string[] = [];
  const identity = blocks.get('identity');
  if (identity?.content.trim()) {
    identityLines.push('', ...identity.reviewComments, '@identity {');
    appendTextBlockLines(identityLines, identity.content);
    identityLines.push('}');
  }

  // The validator takes the version of the whole program from the project file
  needsLongFence ||= hasLongFence(identityLines);
  const entries = blocks.get('guards')?.entries ?? [];
  const hasTargetLists = entries.some(({ metadata }) => metadata?.['onlyFor'] !== undefined);
  const fenceSyntax = needsLongFence ? LONG_FENCE_SYNTAX : '1.0.0';
  const needed = hasTargetLists ? TARGET_LIST_SYNTAX : fenceSyntax;
  const raised = isOlder(syntaxVersion, needed);
  const titled = raised && isOlder(syntaxVersion, TITLE_SYNTAX);
  const projectLines = [
    ...metaLines(options.projectName, raised ? needed : syntaxVersion),
    '',
    ...useDirectives,
    ...(titled ? keepHeadings(identityLines) : identityLines),
  ];

  projectLines.push('');
  files.set('project.prs', projectLines.join('\n'));
  return files;
}
