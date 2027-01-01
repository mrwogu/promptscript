import { sectionText, type ScoredSection } from './confidence.js';
import { oneLine } from './one-line.js';
import { readHeadings } from './parsers/markdown.js';
import {
  createScopeIds,
  itemTexts,
  joinTextUnits,
  LeadWriter,
  leadsOf,
  splitItemUnits,
  splitTextUnits,
  type Lead,
  type ScopeIds,
  type TextUnit,
} from './text-units.js';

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

/** The section in another block. A block of text does not say what a list was, so the heading does. */
function moved(
  section: SourcedSection,
  blockFor: Readonly<Record<string, string>>
): SourcedSection {
  const targetBlock = blockFor[section.targetBlock];
  if (targetBlock === undefined) return section;
  const { headingLine, heading } = section;
  return {
    ...section,
    targetBlock,
    ...(LIST_BLOCKS.has(section.targetBlock) &&
      !headingLine &&
      heading && { headingLine: `## ${heading}` }),
  };
}

/**
 * Join the sections of all files by block.
 *
 * @param sections - Sections of all files
 * @param blockFor - Another block for the sections of a block
 */
export function mergeSections(
  sections: SourcedSection[],
  blockFor: Readonly<Record<string, string>> = {}
): MergeResult {
  const placed = sections.map((section) => moved(section, blockFor));
  // With text of other blocks in it, the identity is one text like the others
  const isJoined = Object.values(blockFor).includes('identity');
  const losing = isJoined ? [] : losingIdentityText(placed);
  const grouped = new Map<string, SourcedSection[]>();
  for (const s of [...placed, ...losing.map((section) => moved(section, blockFor))]) {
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
    if (block === 'identity' && !isJoined) {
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
  const ids = createScopeIds();
  // The same text under another heading is another statement
  const unitsOf = (s: SourcedSection): TextUnit[] =>
    splitTextUnits(s.content, s.headingLine ?? '', ids);
  const kept = new Set<string | undefined>((winner ? unitsOf(winner) : []).flatMap(keysOf));
  return identities
    .filter((s) => s !== winner)
    .flatMap((s) => {
      // Subsections stay with their section, so such a text is not split up
      if (headingSegments(s).length > 1) return [{ ...s, targetBlock: 'context' }];
      const own = unitsOf(s).filter((unit) => !kept.has(unit.key));
      return own.length > 0 ? [{ ...s, targetBlock: 'context', content: joinTextUnits(own) }] : [];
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
  lead?: Lead;
  isComment?: boolean;
  covers?: string[];
}

function keysOf({ key, covers = [] }: Pick<Unit<unknown>, 'key' | 'covers'>): string[] {
  return key === undefined ? covers : [key, ...covers];
}

/** The lines of the units and of their lead lines. */
function countLines(units: Unit<unknown>[]): number {
  return [...units, ...leadsOf(units)].reduce((sum, { lines }) => sum + lines, 0);
}

/**
 * Drop a unit that an earlier file already has. Repeats within one file stay, because
 * they can be steps of different lists.
 */
function dropSeenInOtherFiles<T>(
  sections: SourcedSection[],
  split: (sections: SourcedSection[], ids: ScopeIds) => Unit<T>[]
): { values: T[]; deduped: number } {
  const byFile = new Map<string, SourcedSection[]>();
  for (const s of sections) {
    const file = s.path ?? s.source;
    byFile.set(file, [...(byFile.get(file) ?? []), s]);
  }

  const ids = createScopeIds();
  const seen = new Set<string>();
  const values: T[] = [];
  let deduped = 0;
  for (const own of byFile.values()) {
    const units = split(own, ids);
    const kept = units.filter(({ key }) => key === undefined || !seen.has(key));
    deduped += countLines(units) - countLines(kept);
    values.push(...kept.map(({ value }) => value));
    for (const key of units.flatMap(keysOf)) seen.add(key);
  }

  return { values, deduped };
}

function itemUnits(sections: SourcedSection[], ids: ScopeIds): Unit<TextUnit>[] {
  return sections
    .flatMap(({ content }) => splitItemUnits(content, ids))
    .map((unit) => ({ ...unit, value: unit }));
}

interface Heading {
  line: string;
  level: number;
}

/** A part of a section: the headings it is under, then its text. */
interface Segment {
  section: SourcedSection;
  path: Heading[];
  text: string;
}

interface Paragraph {
  section: SourcedSection;
  path: Heading[];
  text: string;
  /** Not set for a heading without text. */
  unit?: TextUnit;
}

/** Split a section at the headings of its subsections. */
function headingSegments(section: SourcedSection): Segment[] {
  const root = section.headingLine;
  let path = root ? [{ line: root, level: root.indexOf(' ') }] : [];
  const segments: Segment[] = [];
  let text: string[] = [];
  const close = (): void => {
    segments.push({ section, path, text: text.join('\n') });
    text = [];
  };

  const lines = section.content.split('\n');
  const headings = readHeadings(lines);
  for (const [index, line] of lines.entries()) {
    const level = headings[index]?.level;
    if (level === undefined) {
      text.push(line);
      continue;
    }
    close();
    path = [...path.filter((heading) => heading.level < level), { line: line.trimStart(), level }];
  }
  close();
  return segments;
}

/**
 * Paragraphs are compared together with the headings above them. A heading without text is
 * compared with the heading that follows it, so a subsection does not lose its parent.
 */
function paragraphUnits(sections: SourcedSection[], ids: ScopeIds): Unit<Paragraph>[] {
  const segments = sections.flatMap(headingSegments);
  return segments.flatMap(({ section, path, text }, index): Unit<Paragraph>[] => {
    const under = path.map((heading) => heading.line).join('\n');
    const units = splitTextUnits(text, under, ids);
    if (units.length === 0) {
      const next = segments[index + 1];
      // A subsection writes this heading above itself
      const isParent = next?.section === section && next.path.length > path.length;
      if (path.length === 0 || isParent) return [];
      const key = `${under}\n\n${next?.path.at(-1)?.line ?? ''}`;
      return [{ value: { section, path, text: '' }, key, lines: 1 }];
    }
    return units.map((unit) => ({
      ...unit,
      value: { section, path, text: unit.text, unit },
    }));
  });
}

/** The title line of each file that has one. */
type TitleByPath = Map<SourcedSection['path'], string | undefined>;

/**
 * Sets how many levels the headings of each section go up, so that the section before it does not
 * take it in. Only the title of the same file may stand above a section.
 */
function withRaise(
  paragraphs: Paragraph[],
  titles: TitleByPath
): (Paragraph & { raise: number })[] {
  let before: { root: Heading; level: number } | undefined;
  let title: SourcedSection | undefined;
  let raise = 0;
  return paragraphs.map((paragraph) => {
    const { section, path } = paragraph;
    const root = path[0];
    if (!root || root === before?.root) return { ...paragraph, raise };
    const inTitle = title !== undefined && titles.get(section.path) === title.headingLine;
    const limit = title && !inTitle ? 1 : (before?.level ?? root.level);
    const afterTitle = inTitle && before?.root.line === title?.headingLine;
    raise = afterTitle ? 0 : Math.max(root.level - limit, 0);
    before = { root, level: root.level - raise };
    if (section.isTitle) title = section;
    return { ...paragraph, raise };
  });
}

/** Each heading and lead line comes once, above the first paragraph that is left under it. */
function joinParagraphs(paragraphs: Paragraph[], titles: TitleByPath): string {
  const leads = new LeadWriter(paragraphs.flatMap(({ unit }) => unit ?? []));
  return withRaise(paragraphs, titles)
    .flatMap(({ path, text, unit, raise }, index) => {
      const above = paragraphs[index - 1]?.path ?? [];
      const headings = path.filter((heading, depth) => above[depth] !== heading);
      return [
        ...headings.map((heading) => heading.line.slice(raise)),
        ...(unit ? leads.above(unit) : []),
        text,
      ].filter(Boolean);
    })
    .join('\n\n');
}

/**
 * Text without a heading comes first, or it would be read as part of the section above it. A list
 * without a lead line comes before every lead line, for the same reason, and code or indented text
 * before the lists.
 */
function rankParagraph({ path, unit }: Paragraph): number {
  if (path.length > 0) return 3;
  if (!unit?.start) return 2;
  return unit.start === 'beforeLists' ? 0 : 1;
}

function uniqueContent(
  targetBlock: string,
  sections: SourcedSection[]
): { content: string; deduped: number } {
  if (LIST_BLOCKS.has(targetBlock)) {
    const { values, deduped } = dropSeenInOtherFiles(sections, itemUnits);
    // The emitter splits the text again, so further lines need the indent of the bullet.
    const lines = itemTexts(values).map((text) =>
      text === null ? '---' : `- ${text.replaceAll(/\n(?=[^\n])/g, '\n  ')}`
    );
    return { content: lines.join('\n'), deduped };
  }
  // Text without a heading goes first, or it would be read as part of the section above
  const ordered = [...sections].sort((a, b) => Number(!!a.headingLine) - Number(!!b.headingLine));
  const { values, deduped } = dropSeenInOtherFiles(ordered, paragraphUnits);
  values.sort((a, b) => rankParagraph(a) - rankParagraph(b));
  // Files may share a title, and then only the first one of them is left
  const titles: TitleByPath = new Map(
    sections.filter((s) => s.isTitle).map((s) => [s.path, s.headingLine])
  );
  return { content: joinParagraphs(values, titles), deduped };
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
