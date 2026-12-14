import { ConfidenceLevel, type ScoredSection } from './confidence.js';
import type { MergedBlock } from './merger.js';

export interface EmitOptions {
  projectName: string;
}

/**
 * Determine the appropriate triple-quote delimiter for a content string.
 * If the content contains sequences of double quotes, the delimiter is
 * extended to be one quote longer than the longest run, preventing the
 * content from prematurely closing the enclosing block.
 */
function resolveQuoteDelimiter(content: string): string {
  const matches = content.match(/"+/g);
  if (!matches) return '"""';
  const maxRun = matches.reduce((max, m) => Math.max(max, m.length), 0);
  return '"'.repeat(Math.max(3, maxRun + 1));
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

function hasCodeFence(content: string): boolean {
  return /^\s*```/m.test(content);
}

function extractBulletItems(content: string): string[] | null {
  if (hasCodeFence(content)) return null;
  const items: string[] = [];
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const bulletMatch = /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line);
    if (bulletMatch) {
      items.push(bulletMatch[1]!.trim());
      continue;
    }
    if (items.length > 0 && /^\s{2,}\S/.test(line)) {
      items[items.length - 1] = `${items[items.length - 1]!} ${trimmed}`;
      continue;
    }
    return null;
  }
  return items.length > 0 ? items : null;
}

function extractRestrictionItems(content: string): string[] | null {
  const bullets = extractBulletItems(content);
  if (bullets) return bullets;
  if (hasCodeFence(content)) return null;
  const lines = content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.length > 0 ? lines : null;
}

function appendTextBlockLines(lines: string[], content: string): void {
  const delimiter = resolveQuoteDelimiter(content);
  lines.push(`  ${delimiter}`);
  for (const contentLine of content.split('\n')) {
    lines.push(`    ${contentLine}`);
  }
  lines.push(`  ${delimiter}`);
}

function appendBlockLines(lines: string[], blockName: string, content: string): void {
  lines.push(`@${blockName} {`);
  if (blockName === 'restrictions') {
    const items = extractRestrictionItems(content);
    if (items) {
      for (const item of items) {
        lines.push(`  - ${quoteStringLiteral(item)}`);
      }
      lines.push('}');
      return;
    }
  } else if (blockName === 'standards') {
    const items = extractBulletItems(content);
    if (items) {
      lines.push('  code: [');
      items.forEach((item, index) => {
        const suffix = index < items.length - 1 ? ',' : '';
        lines.push(`    ${quoteStringLiteral(item)}${suffix}`);
      });
      lines.push('  ]');
      lines.push('}');
      return;
    }
  }
  appendTextBlockLines(lines, content);
  lines.push('}');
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
        const applyToStr = applyTo.map((p) => `"${p}"`).join(', ');
        lines.push(`  ${entryName}: {`);
        lines.push(`    applyTo: [${applyToStr}]`);
        lines.push(`    description: "${description}"`);
        const contentDelimiter = resolveQuoteDelimiter(section.content);
        lines.push(`    content: ${contentDelimiter}`);
        for (const contentLine of section.content.split('\n')) {
          lines.push(`    ${contentLine}`);
        }
        lines.push(`    ${contentDelimiter}`);
        lines.push(`  }`);
      }
      lines.push(`}`);
      lines.push('');
      continue;
    }

    const mergedContent = blockSections.map((s) => s.content).join('\n\n');
    appendBlockLines(lines, block, mergedContent);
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
      for (const comment of block.reviewComments) {
        lines.push(comment);
      }
      if (block.confidence < 0.5) {
        lines.push('# REVIEW: low confidence -- verify this mapping');
      }
      appendBlockLines(lines, block.targetBlock, block.content);
      lines.push('');
    }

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
  if (identity) {
    projectLines.push('');
    for (const comment of identity.reviewComments) {
      projectLines.push(comment);
    }
    projectLines.push('@identity {');
    const identityDelimiter = resolveQuoteDelimiter(identity.content);
    projectLines.push(`  ${identityDelimiter}`);
    for (const line of identity.content.split('\n')) {
      projectLines.push(`    ${line}`);
    }
    projectLines.push(`  ${identityDelimiter}`);
    projectLines.push('}');
  }

  projectLines.push('');
  files.set('project.prs', projectLines.join('\n'));
  return files;
}
