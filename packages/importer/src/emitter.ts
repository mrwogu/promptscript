import { ConfidenceLevel, type ScoredSection } from './confidence.js';
import { splitMarkdownItems } from './markdown-items.js';
import type { MergedBlock } from './merger.js';

export interface EmitOptions {
  projectName: string;
}

const STRING_ESCAPES: Record<string, string> = {
  '\\': '\\\\',
  '"': '\\"',
  '\n': '\\n',
  '\t': '\\t',
  '\r': '\\r',
};

function quoteStringLiteral(value: string): string {
  return `"${value.replace(/["\\\n\t\r]/g, (ch) => STRING_ESCAPES[ch] ?? ch)}"`;
}

/** A text block cannot hold a bare `"""`, so it is written as `\\"""`. */
function appendTextBlockLines(lines: string[], content: string, opener = '  '): void {
  const closer = ' '.repeat(opener.length - opener.trimStart().length);
  lines.push(`${opener}"""`);
  for (const contentLine of content.replaceAll('"""', String.raw`\"""`).split('\n')) {
    lines.push(`    ${contentLine}`);
  }
  lines.push(`${closer}"""`);
}

function itemsOf(contents: string[]): string[] {
  return contents.flatMap(splitMarkdownItems).filter((item) => item !== null);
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

/** The lines of a block, or none when there is nothing to write. */
function renderBlock(blockName: string, contents: string[]): string[] {
  const body = blockBody(blockName, contents);
  return body.length > 0 ? [`@${blockName} {`, ...body, '}'] : [];
}

export function emitPrs(sections: ScoredSection[], options: EmitOptions): string {
  const lines: string[] = [];

  // Emit @meta block
  lines.push('@meta {');
  lines.push(`  id: "${options.projectName}"`);
  lines.push('  syntax: "1.0.0"');
  lines.push('}');

  // Group sections by target block, preserving order of first occurrence
  const grouped = groupByBlock(sections);

  for (const [block, blockSections] of grouped) {
    const rendered =
      block === 'guards'
        ? []
        : renderBlock(
            block,
            blockSections.map((s) => s.content)
          );
    if (block !== 'guards' && rendered.length === 0) continue;

    lines.push('');

    // Add REVIEW comments for non-HIGH confidence sections
    const needsReview = blockSections.some((s) => s.level !== ConfidenceLevel.HIGH);
    if (needsReview) {
      const headings = blockSections
        .filter((s) => s.level !== ConfidenceLevel.HIGH)
        .map((s) => `"${s.heading}" (${Math.round(s.confidence * 100)}%)`)
        .join(', ');
      lines.push(`# REVIEW: ${headings} — verify this block classification`);
    }

    if (block === 'guards') {
      lines.push(`@guards {`);
      for (const section of blockSections) {
        const meta = section.metadata as Record<string, unknown> | undefined;
        const entryName = (meta?.['entryName'] as string) ?? section.heading;
        const applyTo = (meta?.['applyTo'] as string[]) ?? [];
        const description = (meta?.['description'] as string) ?? `${entryName} rules`;
        const applyToStr = applyTo.map(quoteStringLiteral).join(', ');
        lines.push(`  ${entryName}: {`);
        lines.push(`    applyTo: [${applyToStr}]`);
        lines.push(`    description: ${quoteStringLiteral(description)}`);
        appendTextBlockLines(lines, section.content, '    content: ');
        lines.push(`  }`);
      }
      lines.push(`}`);
      lines.push('');
      continue;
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

export interface ModularEmitOptions {
  projectName: string;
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
  };

  for (const [filename, blockNames] of Object.entries(fileBlockMapping)) {
    const relevantBlocks = blockNames
      .map((name) => blocks.get(name))
      .filter((b): b is MergedBlock => b !== undefined);
    if (relevantBlocks.length === 0) continue;

    const lines: string[] = [];
    for (const block of relevantBlocks) {
      const rendered = renderBlock(block.targetBlock, [block.content]);
      if (rendered.length === 0) continue;
      lines.push(...block.reviewComments);
      if (block.confidence < 0.5) {
        lines.push('# REVIEW: low confidence -- verify this mapping');
      }
      lines.push(...rendered, '');
    }
    if (lines.length === 0) continue;

    const useName = filename.replace('.prs', '');
    useDirectives.push(`@use ./${useName}`);
    files.set(filename, lines.join('\n'));
  }

  const projectLines: string[] = [];
  projectLines.push('@meta {');
  projectLines.push(`  id: "${options.projectName}"`);
  projectLines.push(`  syntax: "${syntaxVersion}"`);
  projectLines.push('}');
  projectLines.push('');
  for (const dir of useDirectives) {
    projectLines.push(dir);
  }

  const identity = blocks.get('identity');
  if (identity?.content.trim()) {
    projectLines.push('');
    for (const comment of identity.reviewComments) {
      projectLines.push(comment);
    }
    projectLines.push('@identity {');
    appendTextBlockLines(projectLines, identity.content);
    projectLines.push('}');
  }

  projectLines.push('');
  files.set('project.prs', projectLines.join('\n'));
  return files;
}
