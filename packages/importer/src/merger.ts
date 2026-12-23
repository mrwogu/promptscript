import { sectionText, type ScoredSection } from './confidence.js';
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
  const kept = new Set(winner ? splitParagraphs(winner.content).map((p) => keyOf(winner, p)) : []);
  return identities
    .filter((s) => s !== winner)
    .flatMap((s) => {
      const own = splitParagraphs(s.content).filter((p) => !kept.has(keyOf(s, p)));
      return own.length > 0 ? [{ ...s, targetBlock: 'context', content: own.join('\n\n') }] : [];
    });
}

/** The same text under another heading is another statement. */
function keyOf(section: ScoredSection, paragraph: string): string {
  return `${section.headingLine ?? ''}\n${paragraph.trim()}`;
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
    content: sectionText(winner),
    sources: sections.map((s) => s.source),
    confidence: winner.confidence,
    reviewComments,
  };
}

function mergeWithAttribution(sections: SourcedSection[]): MergedBlock {
  const parts = sections.map((s) => `# Source: ${s.source}\n${sectionText(s)}`);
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

/** A list item or a paragraph with the key that finds its copies. */
interface Unit<T> {
  value: T;
  key?: string;
  lines: number;
}

/** Indentation matters inside a multi-line unit. */
function textKey(text: string): string {
  return text.includes('\n') ? text : text.replaceAll(/\s+/g, ' ');
}

/**
 * Drop a unit that an earlier file already has. Repeats within one file stay, because
 * they can be steps of different lists.
 */
function dropSeenInOtherFiles<T>(
  sections: SourcedSection[],
  split: (sections: SourcedSection[]) => Unit<T>[]
): { values: T[]; deduped: number } {
  const byFile = new Map<string, SourcedSection[]>();
  for (const s of sections) {
    const file = s.path ?? s.source;
    byFile.set(file, [...(byFile.get(file) ?? []), s]);
  }

  const seen = new Set<string>();
  const values: T[] = [];
  let deduped = 0;
  for (const own of byFile.values()) {
    const units = split(own);
    for (const { value, key, lines } of units) {
      if (key !== undefined && seen.has(key)) deduped += lines;
      else values.push(value);
    }
    for (const { key } of units) {
      if (key !== undefined) seen.add(key);
    }
  }

  return { values, deduped };
}

/** A thematic break has no key, so it is never a copy. */
function itemUnits(sections: SourcedSection[]): Unit<string | null>[] {
  return sections
    .flatMap((s) => splitMarkdownItems(s.content))
    .map((item) => ({
      value: item,
      key: item === null ? undefined : textKey(item),
      lines: item === null ? 1 : item.split('\n').length,
    }));
}

interface Paragraph {
  section: SourcedSection;
  text: string;
}

/**
 * Paragraphs are compared together with their heading. A heading without text is compared
 * with the heading that follows it, so a subsection does not lose its parent.
 */
function paragraphUnits(sections: SourcedSection[]): Unit<Paragraph>[] {
  return sections.flatMap((section, index) => {
    const paragraphs = splitParagraphs(section.content);
    if (paragraphs.length === 0 && section.headingLine) {
      const next = sections[index + 1]?.headingLine ?? '';
      const key = `${section.headingLine}\n\n${next}`;
      return [{ value: { section, text: '' }, key, lines: 1 }];
    }
    return paragraphs.map((text) => ({
      value: { section, text },
      key: `${section.headingLine ?? ''}\n${textKey(text)}`,
      lines: text.split('\n').length,
    }));
  });
}

/** Each heading comes once, above the first paragraph that is left of its section. */
function joinParagraphs(paragraphs: Paragraph[]): string {
  return paragraphs
    .flatMap(({ section, text }, index) => {
      const starts = paragraphs[index - 1]?.section !== section;
      return [starts ? section.headingLine : undefined, text].filter(Boolean);
    })
    .join('\n\n');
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
    const { values, deduped } = dropSeenInOtherFiles(sections, itemUnits);
    const lines = values.map((item) => (item === null ? '---' : `- ${item}`));
    return { content: lines.join('\n'), deduped };
  }
  // Text without a heading goes first, or it would be read as part of the section above
  const ordered = [...sections].sort((a, b) => Number(!!a.headingLine) - Number(!!b.headingLine));
  const { values, deduped } = dropSeenInOtherFiles(ordered, paragraphUnits);
  return { content: joinParagraphs(values), deduped };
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
