import { ConfidenceLevel, sectionText, type ScoredSection } from './confidence.js';
import type { MergedBlock } from './merger.js';
import { oneLine } from './one-line.js';
import { trimBlankLines } from './parsers/markdown.js';
import { createScopeIds, itemTexts, splitItemUnits } from './text-units.js';

export interface EmitOptions {
  projectName: string;
  /** Called for a text block where runs of double quotes were replaced. */
  onReplacedQuotes?: (block: string, file?: string) => void;
}

/** A text block has no escape, so three double quotes would close it early. */
const QUOTE_RUN = /"{3,}/g;
const QUOTE_COMMENT = '# REVIEW: runs of three or more double quotes were written as single quotes';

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
  const safe = content.replaceAll(QUOTE_RUN, (run) => "'".repeat(run.length));
  lines.push(`${indent}"""`);
  for (const contentLine of safe.split('\n')) {
    lines.push(`    ${contentLine}`);
  }
  lines.push(`${indent}"""`);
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

function replacesQuotes(blockName: string, contents: string[]): boolean {
  const isText = !['restrictions', 'standards', 'guards'].includes(blockName);
  return isText && contents.some((content) => content.includes('"""'));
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

function guardsLines(sections: ScoredSection[]): string[] {
  const taken = new Set<string>();
  const lines = ['@guards {'];
  for (const section of sections) {
    const meta = section.metadata;
    const entryName = (meta?.['entryName'] as string) ?? section.heading;
    const applyTo = (meta?.['applyTo'] as string[]) ?? [];
    const description = (meta?.['description'] as string) ?? `${entryName} rules`;
    const name = uniqueName(guardName(entryName), taken);
    if (meta?.['assumedApplyTo'] === true) {
      lines.push(`  # REVIEW: ${oneLine(name)} has no usable applyTo, so it applies to every file`);
    }
    lines.push(
      // Always quoted: a bare `true`, `use` or `meta` does not parse.
      `  ${quoteStringLiteral(name)}: {`,
      `    applyTo: [${applyTo.map(quoteStringLiteral).join(', ')}]`,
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

export function emitPrs(sections: ScoredSection[], options: EmitOptions): string {
  const lines: string[] = [
    '@meta {',
    `  id: ${quoteStringLiteral(options.projectName)}`,
    '  syntax: "1.0.0"',
    '}',
  ];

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

    if (replacesQuotes(block, contents)) {
      lines.push(QUOTE_COMMENT);
      options.onReplacedQuotes?.(block);
    }
    lines.push(...rendered);
  }

  lines.push('');
  return lines.join('\n');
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
function mergedBlockLines(block: MergedBlock, filename: string, options: EmitOptions): string[] {
  const rendered =
    block.targetBlock === 'guards'
      ? guardsLines(block.entries ?? [])
      : renderBlock(block.targetBlock, [block.content]);
  if (rendered.length === 0) return [];

  const lines: string[] = [];
  if (replacesQuotes(block.targetBlock, [block.content])) {
    lines.push(QUOTE_COMMENT);
    options.onReplacedQuotes?.(block.targetBlock, filename);
  }
  lines.push(...block.reviewComments);
  if (block.confidence < 0.5) {
    lines.push('# REVIEW: low confidence -- verify this mapping');
  }
  lines.push(...rendered, '');
  return lines;
}

export interface ModularEmitOptions extends EmitOptions {
  syntaxVersion?: string;
}

export function emitModularFiles(
  blocks: Map<string, MergedBlock>,
  options: ModularEmitOptions
): Map<string, string> {
  const files = new Map<string, string>();
  const syntaxVersion = options.syntaxVersion ?? '1.0.0';
  const useDirectives: string[] = [];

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

    const lines = relevantBlocks.flatMap((block) => mergedBlockLines(block, filename, options));
    if (lines.length === 0) continue;

    const useName = filename.replace('.prs', '');
    useDirectives.push(`@use ./${useName}`);
    files.set(filename, lines.join('\n'));
  }

  const projectLines: string[] = [
    '@meta {',
    `  id: ${quoteStringLiteral(options.projectName)}`,
    `  syntax: "${syntaxVersion}"`,
    '}',
    '',
    ...useDirectives,
  ];

  const identity = blocks.get('identity');
  if (identity?.content.trim()) {
    projectLines.push('');
    for (const comment of identity.reviewComments) {
      projectLines.push(comment);
    }
    if (replacesQuotes('identity', [identity.content])) {
      projectLines.push(QUOTE_COMMENT);
      options.onReplacedQuotes?.('identity', 'project.prs');
    }
    projectLines.push('@identity {');
    appendTextBlockLines(projectLines, identity.content);
    projectLines.push('}');
  }

  projectLines.push('');
  files.set('project.prs', projectLines.join('\n'));
  return files;
}
