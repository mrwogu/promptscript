import type { ScoredSection } from './confidence.js';
import { scanLines } from './markdown-fence.js';
import { splitMarkdownItems } from './markdown-items.js';
import { oneLine } from './one-line.js';

export interface SourcedSection extends ScoredSection {
  /** File name for comments and warnings. */
  source: string;
  /** Full path. Two files can have the same name. */
  path?: string;
}

export interface MergedBlock {
  targetBlock: string;
  content: string;
  sources: string[];
  confidence: number;
  reviewComments: string[];
  /** Sections of @guards. Each one is an entry with its own metadata. */
  entries?: SourcedSection[];
}

export interface MergeResult {
  merged: Map<string, MergedBlock>;
  deduplicatedCount: number;
  overallConfidence: number;
}

export function mergeSections(sections: SourcedSection[]): MergeResult {
  const grouped = new Map<string, SourcedSection[]>();
  for (const s of [...sections, ...losingIdentityText(sections)]) {
    const existing = grouped.get(s.targetBlock);
    if (existing) {
      existing.push(s);
    } else {
      grouped.set(s.targetBlock, [s]);
    }
  }

  const merged = new Map<string, MergedBlock>();
  let totalDeduped = 0;

  for (const [block, blockSections] of grouped) {
    if (block === 'identity') {
      merged.set(block, mergeIdentity(blockSections));
    } else if (block === 'guards') {
      merged.set(block, { ...mergeWithAttribution(blockSections), entries: blockSections });
    } else if (block === 'knowledge') {
      merged.set(block, mergeWithAttribution(blockSections));
    } else {
      const result = mergeUnion(blockSections);
      totalDeduped += result.deduped;
      merged.set(block, result.block);
    }
  }

  const allConfidences = sections.map((s) => s.confidence);
  const overallConfidence =
    allConfidences.length > 0
      ? allConfidences.reduce((a, b) => a + b, 0) / allConfidences.length
      : 0;

  return { merged, deduplicatedCount: totalDeduped, overallConfidence };
}

/** Longest first. The first one is the identity that is kept. */
function rankIdentity(sections: SourcedSection[]): SourcedSection[] {
  return [...sections].sort((a, b) => b.content.trim().length - a.content.trim().length);
}

/**
 * Only one identity is kept, so the paragraphs that only the others have go to context.
 */
function losingIdentityText(sections: SourcedSection[]): SourcedSection[] {
  const identities = sections.filter((s) => s.targetBlock === 'identity');
  const winner = rankIdentity(identities)[0];
  const kept = new Set(splitParagraphs(winner?.content ?? '').map((p) => p.trim()));
  return identities
    .filter((s) => s !== winner)
    .flatMap((s) => {
      const own = splitParagraphs(s.content).filter((p) => !kept.has(p.trim()));
      return own.length > 0 ? [{ ...s, targetBlock: 'context', content: own.join('\n\n') }] : [];
    });
}

function mergeIdentity(sections: SourcedSection[]): MergedBlock {
  const sorted = rankIdentity(sections);
  const winner = sorted[0]!;
  const others = sorted.slice(1);

  const reviewComments = others.map(
    (s) => `# REVIEW: alt from ${oneLine(s.source)}: "${oneLine(s.content).slice(0, 60)}..."`
  );

  return {
    targetBlock: 'identity',
    content: winner.content,
    sources: sections.map((s) => s.source),
    confidence: winner.confidence,
    reviewComments,
  };
}

function mergeWithAttribution(sections: SourcedSection[]): MergedBlock {
  const parts = sections.map((s) => `# Source: ${s.source}\n${s.content}`);
  const avgConfidence = sections.reduce((sum, s) => sum + s.confidence, 0) / sections.length;

  return {
    targetBlock: sections[0]!.targetBlock,
    content: parts.join('\n\n'),
    sources: sections.map((s) => s.source),
    confidence: avgConfidence,
    reviewComments: [],
  };
}

/** Blocks that are written as lists, so only whole items are duplicates. */
const LIST_BLOCKS = new Set(['restrictions', 'standards']);

/** A list item or a paragraph, or null for a thematic break. */
type Unit = string | null;

/**
 * Drop a unit that an earlier file already has. Repeats within one file stay, because
 * they can be steps of different lists.
 */
function dropSeenInOtherFiles(
  sections: SourcedSection[],
  split: (content: string) => Unit[]
): { units: Unit[]; deduped: number } {
  const byFile = new Map<string, Unit[]>();
  for (const s of sections) {
    const file = s.path ?? s.source;
    byFile.set(file, [...(byFile.get(file) ?? []), ...split(s.content)]);
  }

  const seen = new Set<string>();
  const units: Unit[] = [];
  let deduped = 0;
  for (const own of byFile.values()) {
    // Indentation matters inside a multi-line unit.
    const keyed = own.map((unit) => {
      const key = unit?.includes('\n') ? unit : unit?.replaceAll(/\s+/g, ' ');
      return { unit, key };
    });
    for (const { unit, key } of keyed) {
      if (key !== undefined && seen.has(key)) deduped += unit!.split('\n').length;
      else units.push(unit);
    }
    for (const { key } of keyed) {
      if (key !== undefined) seen.add(key);
    }
  }

  return { units, deduped };
}

/** Split at blank lines, but never inside a code fence. */
function splitParagraphs(content: string): string[] {
  const paragraphs: string[][] = [[]];
  const lines = content.split('\n');
  const states = scanLines(lines);
  for (const [index, line] of lines.entries()) {
    if (!states[index]!.inside && line.trim() === '') {
      paragraphs.push([]);
    } else {
      paragraphs.at(-1)!.push(line);
    }
  }
  return paragraphs.filter((lines) => lines.length > 0).map((lines) => lines.join('\n'));
}

function uniqueContent(
  targetBlock: string,
  sections: SourcedSection[]
): { content: string; deduped: number } {
  if (LIST_BLOCKS.has(targetBlock)) {
    const { units, deduped } = dropSeenInOtherFiles(sections, splitMarkdownItems);
    // The emitter splits the text again, so further lines need the indent of the bullet.
    const lines = units.map((item) =>
      item === null ? '---' : `- ${item.replaceAll(/\n(?=[^\n])/g, '\n  ')}`
    );
    return { content: lines.join('\n'), deduped };
  }
  const { units, deduped } = dropSeenInOtherFiles(sections, splitParagraphs);
  return { content: units.join('\n\n'), deduped };
}

function mergeUnion(sections: SourcedSection[]): { block: MergedBlock; deduped: number } {
  const targetBlock = sections[0]!.targetBlock;
  const { content, deduped } = uniqueContent(targetBlock, sections);
  const avgConfidence = sections.reduce((sum, s) => sum + s.confidence, 0) / sections.length;

  return {
    block: {
      targetBlock,
      content,
      sources: sections.map((s) => s.source),
      confidence: avgConfidence,
      reviewComments: [],
    },
    deduped,
  };
}
