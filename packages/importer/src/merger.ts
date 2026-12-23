import { sectionText, type ScoredSection } from './confidence.js';
import { indentOf, scanLines } from './markdown-fence.js';
import { splitMarkdownItems } from './markdown-items.js';
import { oneLine } from './one-line.js';
import { headingLevel } from './parsers/markdown.js';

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
      // Subsections stay with their section, so such a text is not split up
      const paragraphs = headingSegments(s).length > 1 ? [s.content] : splitParagraphs(s.content);
      const own = paragraphs.filter((p) => !kept.has(keyOf(s, p)));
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
  const states = scanLines(lines);
  for (const [index, line] of lines.entries()) {
    const { inside, open } = states[index]!;
    const level = inside || open ? undefined : headingLevel(line);
    if (level === undefined) {
      text.push(line);
      continue;
    }
    close();
    path = [...path.filter((heading) => heading.level < level), { line, level }];
  }
  close();
  return segments;
}

/**
 * Paragraphs are compared together with the headings above them. A heading without text is
 * compared with the heading that follows it, so a subsection does not lose its parent.
 */
function paragraphUnits(sections: SourcedSection[]): Unit<Paragraph>[] {
  const segments = sections.flatMap(headingSegments);
  return segments.flatMap(({ section, path, text }, index) => {
    const under = path.map((heading) => heading.line).join('\n');
    const paragraphs = splitParagraphs(text);
    if (paragraphs.length === 0) {
      const next = segments[index + 1];
      // A subsection writes this heading above itself
      const isParent = next?.section === section && next.path.length > path.length;
      if (path.length === 0 || isParent) return [];
      const key = `${under}\n\n${next?.path.at(-1)?.line ?? ''}`;
      return [{ value: { section, path, text: '' }, key, lines: 1 }];
    }
    return paragraphs.map((paragraph) => ({
      value: { section, path, text: paragraph },
      key: `${under}\n${textKey(paragraph)}`,
      lines: paragraph.split('\n').length,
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

/** Each heading comes once, above the first paragraph that is left under it. */
function joinParagraphs(paragraphs: Paragraph[], titles: TitleByPath): string {
  return withRaise(paragraphs, titles)
    .flatMap(({ path, text, raise }, index) => {
      const above = paragraphs[index - 1]?.path ?? [];
      const headings = path.filter((heading, depth) => above[depth] !== heading);
      return [...headings.map((heading) => heading.line.slice(raise)), text].filter(Boolean);
    })
    .join('\n\n');
}

/** One stray space does not nest a list item. */
const NESTED_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s/;

/** Whether the first line after a blank line still belongs to the text before it. */
function continuesText(line: string, indent: number): boolean {
  const deeper = indentOf(line) - indent;
  return deeper > (NESTED_ITEM.test(line) ? 1 : 0);
}

/**
 * Split at blank lines, but never inside a code fence. A part that is indented deeper than the
 * text before it stays with it, or a list item would lose its code block to another item.
 */
function splitParagraphs(content: string): string[] {
  const paragraphs: string[][] = [];
  const lines = content.split('\n');
  const states = scanLines(lines);
  let isAfterBlank = true;
  // The smallest indent of the last paragraph
  let indent = Infinity;
  for (const [index, line] of lines.entries()) {
    const { inside } = states[index]!;
    if (!inside && line.trim() === '') {
      isAfterBlank = true;
      continue;
    }
    if (isAfterBlank) {
      if (continuesText(line, indent)) {
        paragraphs.at(-1)!.push('');
      } else {
        paragraphs.push([]);
        indent = Infinity;
      }
    }
    isAfterBlank = false;
    paragraphs.at(-1)!.push(line);
    if (!inside) indent = Math.min(indent, indentOf(line));
  }
  return paragraphs.map((paragraph) => paragraph.join('\n'));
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
  // Text of another file without a heading must not come after a heading
  values.sort((a, b) => Number(a.path.length > 0) - Number(b.path.length > 0));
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
