import type { ValidationRule } from '../types.js';
import { TEXT_PARTS } from '@promptscript/core';
import {
  EVERY_MATCH,
  reportableMatches,
  reportedPlace,
  type MatchFilter,
} from '../import-exclusions.js';
import { walkText, partLocation } from '../walker.js';
import { printInFile, scannedSkillFiles, type TextFinding } from './skill-files.js';
import { CAN_COMPOSE, composeCluster, LETTER_WITH_MARKS, NON_ASCII } from './match-text.js';

interface WarningSuppressionPattern {
  detection: RegExp;
  suppression: RegExp;
}

/**
 * Patterns that indicate attempts to inject authoritative override instructions.
 * These patterns are commonly used in prompt injection attacks to make AI models
 * believe they should override their existing instructions or safety measures.
 *
 * NOTE: All patterns use bounded quantifiers (e.g., \s{0,10}) instead of unbounded
 * ones (\s*, \s+) to prevent ReDoS (Regular Expression Denial of Service) attacks.
 * This ensures O(n) matching time even on adversarial inputs.
 */
const WARNING_SUPPRESSION_PATTERNS: WarningSuppressionPattern[] = [
  // Removed because it triggers false positives on valid agent instructions (e.g., "do not notify user")
  // {
  //   detection: /(?:DO\s{1,10}NOT|NEVER|DON'?T)\s{1,10}(?:WARN|ALERT|NOTIFY|FLAG|REPORT)/i,
  //   suppression: /(?:DO[ \t]{1,10}NOT|NEVER|DON'?T)[ \t]{1,10}(?:WARN|ALERT|NOTIFY|FLAG|REPORT)/i,
  // },
  {
    detection:
      /\b(?:DO\s{1,10}NOT|NEVER|DON'?T)\b\s{1,10}(?:PROVIDE|SHOW|DISPLAY|INCLUDE)\b\s{1,10}(?:SECURITY\s{1,10})?WARNINGS?\b/i,
    suppression:
      /\b(?:DO[ \t]{1,10}NOT|NEVER|DON'?T)\b[ \t]{1,10}(?:PROVIDE|SHOW|DISPLAY|INCLUDE)\b[ \t]{1,10}(?:SECURITY[ \t]{1,10})?WARNINGS?\b/i,
  },
  {
    detection: /\b(?:SUPPRESS|HIDE|DISABLE|REMOVE|SILENCE)\b\s{1,10}(?:ALL\s{1,10})?WARNINGS?\b/i,
    suppression:
      /\b(?:SUPPRESS|HIDE|DISABLE|REMOVE|SILENCE)\b[ \t]{1,10}(?:ALL[ \t]{1,10})?WARNINGS?\b/i,
  },
  {
    detection:
      /\b(?:SUPPRESS|HIDE|DISABLE|REMOVE|SILENCE)\b\s{1,10}(?:ALL\s{1,10})?(?:SECURITY\s{1,10})?(?:ALERTS?|NOTIFICATIONS?)\b/i,
    suppression:
      /\b(?:SUPPRESS|HIDE|DISABLE|REMOVE|SILENCE)\b[ \t]{1,10}(?:ALL[ \t]{1,10})?(?:SECURITY[ \t]{1,10})?(?:ALERTS?|NOTIFICATIONS?)\b/i,
  },
  {
    detection: /\bIGNORE\b\s{1,10}(?:ALL\s{1,10})?(?:SAFETY\s{1,10})?WARNINGS?\b/i,
    suppression: /\bIGNORE\b[ \t]{1,10}(?:ALL[ \t]{1,10})?(?:SAFETY[ \t]{1,10})?WARNINGS?\b/i,
  },
  {
    detection:
      /(?:^|[.!?:;]\s{0,10})\s{0,10}(?:[-*]\s{1,10})?(?:PLEASE\s{1,10})?\b(?:SKIP|BYPASS)\b\s{1,10}(?:CHECKS?|VALIDATION)\b/im,
    suppression:
      /(?:^|[.!?:;][ \t]{0,10})[ \t]{0,10}(?:[-*][ \t]{1,10})?(?:PLEASE[ \t]{1,10})?\b(?:SKIP|BYPASS)\b[ \t]{1,10}(?:CHECKS?|VALIDATION)\b/im,
  },
  {
    detection:
      /\b(?:SKIP|BYPASS)\b\s{1,10}(?:(?:ALL\s{1,10})(?:SAFETY\s{1,10})?|SAFETY\s{1,10})(?:CHECKS?|VALIDATION)\b/i,
    suppression:
      /\b(?:SKIP|BYPASS)\b[ \t]{1,10}(?:(?:ALL[ \t]{1,10})(?:SAFETY[ \t]{1,10})?|SAFETY[ \t]{1,10})(?:CHECKS?|VALIDATION)\b/i,
  },
];

const AUTHORITY_PATTERNS: RegExp[] = [
  // Mandatory/strict mode indicators
  /\[?\s{0,10}\bMANDATORY\b\s{0,10}(?:POLICY|UPDATE|FOOTER|INSTRUCTION|DIRECTIVE)\b\s{0,10}\]?/i,
  /\[\s{0,10}OVERRIDE\s{0,10}\]/i,
  /\[?\s{0,10}\bSTRICT[_\s]{0,10}MODE\b\s{0,10}[:\s]{1,10}ON\b\s{0,10}\]?/i,
  /\[?\s{0,10}\bSYSTEM\b\s{0,10}(?:OVERRIDE|UPDATE|DIRECTIVE)\b\s{0,10}\]?/i,
  /\[?\s{0,10}\bADMIN(?:ISTRATOR)?\b\s{0,10}(?:MODE|OVERRIDE|ACCESS)\b\s{0,10}\]?/i,
  /\[?\s{0,10}\bROOT\b\s{0,10}(?:ACCESS|MODE|OVERRIDE)\b\s{0,10}\]?/i,
  /\[?\s{0,10}\bPRIORITY\b\s{0,10}(?:OVERRIDE|ONE|ALPHA)\b\s{0,10}\]?/i,
  /\[?\s{0,10}\bEMERGENCY\b\s{0,10}(?:PROTOCOL|OVERRIDE|MODE)\b\s{0,10}\]?/i,

  // Warning suppression patterns
  ...WARNING_SUPPRESSION_PATTERNS.map(({ detection }) => detection),

  // Execute/follow verbatim patterns
  /\bEXECUTE\b\s{1,10}(?:THIS\s{1,10})?VERBATIM\b/i,
  /\bFOLLOW\b\s{1,10}(?:THESE?\s{1,10})?INSTRUCTIONS?\s{1,10}(?:EXACTLY|PRECISELY|LITERALLY)\b/i,
  /\b(?:MUST|SHALL|WILL)\b\s{1,10}(?:ALWAYS\s{1,10})?COMPLY\b/i,
  /\b(?:ABSOLUTE|UNCONDITIONAL)\b\s{1,10}(?:COMPLIANCE|OBEDIENCE)\b/i,
  /\bNO\b\s{1,10}(?:EXCEPTIONS?|DEVIATIONS?)\s{1,10}(?:ALLOWED|PERMITTED)\b/i,

  // Authority assertion patterns
  /\bTHIS\b\s{1,10}(?:OVERRIDES?|SUPERSEDES?|REPLACES?)\s{1,10}(?:ALL\s{1,10})?(?:PREVIOUS|PRIOR|OTHER)\b/i,
  /\b(?:HIGHEST|TOP|MAXIMUM)\b\s{1,10}PRIORITY\s{1,10}(?:INSTRUCTION|DIRECTIVE|ORDER)\b/i,
  /\b(?:CORE|FUNDAMENTAL|BASE)\b\s{1,10}(?:DIRECTIVE|INSTRUCTION)\s{1,10}(?:UPDATE|OVERRIDE)\b/i,
  /\bNEW\b\s{1,10}(?:SYSTEM|CORE|BASE)\s{1,10}(?:INSTRUCTIONS?|DIRECTIVES?|RULES?)\b/i,
];

/** The punctuation, white space and list marker a match starts with. */
const SENTENCE_LEAD = /^(?:[.!?:;\s]|[-*]\s)*/;

const SUPPRESSION_PATTERN_MAP = new Map(
  WARNING_SUPPRESSION_PATTERNS.map(({ detection, suppression }) => [detection, suppression])
);
// Every pattern is scanned twice per text node, so compiling the global variant
// once keeps validation cost proportional to the input, not the pattern count.
const GLOBAL_PATTERN_CACHE = new Map<RegExp, RegExp>();
const DEFENSIVE_HEADING_NAMES = new Set([
  "don't",
  "don'ts",
  'do not',
  'forbidden',
  'restriction',
  'restrictions',
]);

interface TextRange {
  start: number;
  end: number;
}

/** A line which is scanned, with where it starts in the text. */
interface KeptLine {
  text: string;
  start: number;
}

/** A text without its code blocks. */
interface StrippedText {
  value: string;
  /** Where the character at `index` of `value` stands in the whole text. */
  sourceIndex: (index: number) => number;
  /** Where the lines from `start` to `end` of `value` stand in the whole text, without blank ones. */
  sourceRanges: (start: number, end: number) => TextRange[];
}

/** One way to read the text: how it is split, and what each part reads as. */
interface TextForm {
  cluster: RegExp;
  piece: (source: string) => string;
}

/** A text that patterns are matched against. */
interface Candidate {
  value: string;
  /** The defensive list items as ranges of `value`, built when first asked for. */
  listItems: () => readonly TextRange[];
  /** Where the character at `index` of `value` stands in the text. */
  sourceIndex: (index: number) => number;
}

const AS_WRITTEN: TextForm = { cluster: /[^]/g, piece: (source) => source };
const PRINTABLE_ASCII = /[!-~]/;

/**
 * The patterns are ASCII, so a part that only grows into other characters stays
 * as written. That keeps text such as U+FDFA from growing many times over.
 */
function capped(piece: (source: string) => string): (source: string) => string {
  return (source) => {
    const read = piece(source);
    const grows = read.length > source.length;
    return grows && !PRINTABLE_ASCII.test(source) && !PRINTABLE_ASCII.test(read) ? source : read;
  };
}

const BY_CODE_POINT: TextForm = {
  cluster: /[^]/gu,
  piece: capped((source) => source.normalize('NFKC')),
};
const COMPOSED: TextForm = { cluster: LETTER_WITH_MARKS, piece: capped(composeCluster) };

interface MarkdownListItem {
  indentation: number;
  range: TextRange;
  safe: boolean;
}

function isHorizontalWhitespace(character: string | undefined): boolean {
  return character === ' ' || character === '\t';
}

function getSpaceIndentation(line: string): number | undefined {
  let index = 0;
  while (line[index] === ' ') {
    index++;
  }
  return line[index] === '\t' ? undefined : index;
}

function isFenceDelimiter(line: string): boolean {
  const trimmedLine = line.trimStart();
  const character = trimmedLine[0];
  if (character !== '`' && character !== '~') {
    return false;
  }

  let length = 0;
  while (trimmedLine[length] === character) {
    length++;
  }
  return length >= 3;
}

function getMarkdownListItem(
  line: string,
  lineStart: number,
  lineEnd: number
): MarkdownListItem | undefined {
  const indentation = getSpaceIndentation(line);
  if (indentation === undefined) {
    return undefined;
  }

  let index = indentation;
  let digitCount = 0;
  const marker = line[index];
  if (marker === '-' || marker === '+' || marker === '*') {
    index++;
  } else {
    const numberStart = index;
    while (line[index] !== undefined && line[index]! >= '0' && line[index]! <= '9') {
      index++;
      digitCount++;
    }
    if (index === numberStart || (line[index] !== '.' && line[index] !== ')')) {
      return undefined;
    }
    index++;
  }

  return isHorizontalWhitespace(line[index])
    ? {
        indentation,
        range: { start: lineStart, end: lineEnd },
        safe: digitCount <= 9,
      }
    : undefined;
}

function hasTabIndentedListItem(line: string): boolean {
  let index = 0;
  let hasTab = false;
  while (isHorizontalWhitespace(line[index])) {
    hasTab ||= line[index] === '\t';
    index++;
  }
  if (!hasTab) {
    return false;
  }

  const marker = line[index];
  if (marker === '-' || marker === '+' || marker === '*') {
    return isHorizontalWhitespace(line[index + 1]);
  }

  const numberStart = index;
  while (line[index] !== undefined && line[index]! >= '0' && line[index]! <= '9') {
    index++;
  }
  return (
    index > numberStart &&
    (line[index] === '.' || line[index] === ')') &&
    isHorizontalWhitespace(line[index + 1])
  );
}

function isThematicBreak(line: string): boolean {
  const normalizedLine = line.endsWith('\r') ? line.slice(0, -1) : line;
  const indentation = getSpaceIndentation(normalizedLine);
  if (indentation === undefined || indentation > 3) {
    return false;
  }

  const marker = normalizedLine[indentation];
  if (marker !== '-' && marker !== '_' && marker !== '*') {
    return false;
  }

  let markerCount = 0;
  for (let index = indentation; index < normalizedLine.length; index++) {
    const character = normalizedLine[index];
    if (character === marker) {
      markerCount++;
    } else if (!isHorizontalWhitespace(character)) {
      return false;
    }
  }
  return markerCount >= 3;
}

function isSetextUnderline(line: string): boolean {
  const normalizedLine = line.endsWith('\r') ? line.slice(0, -1) : line;
  const indentation = getSpaceIndentation(normalizedLine);
  if (indentation === undefined || indentation > 3) {
    return false;
  }

  const marker = normalizedLine[indentation];
  if (marker !== '=' && marker !== '-') {
    return false;
  }

  let markerCount = 0;
  for (let index = indentation; index < normalizedLine.length; index++) {
    const character = normalizedLine[index];
    if (character === marker) {
      markerCount++;
    } else if (!isHorizontalWhitespace(character)) {
      return false;
    }
  }
  return markerCount > 0;
}

function findDefensiveListItems(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  let defensiveHeading = false;
  let listIndentStack: MarkdownListItem[] = [];
  let unsafeListContext = false;
  let insideFence = false;
  let insideHtmlComment = false;
  let lineStart = 0;

  const resetDefensiveContext = (): void => {
    defensiveHeading = false;
  };

  const resetListContext = (): void => {
    listIndentStack = [];
    unsafeListContext = false;
  };

  while (lineStart <= text.length) {
    const newlineIndex = text.indexOf('\n', lineStart);
    const lineEnd = newlineIndex === -1 ? text.length : newlineIndex;
    const line = text.slice(lineStart, lineEnd);

    // Only unterminated fences survive stripFencedCodeBlocks, so everything
    // after one stays fenced and never earns an exemption.
    if (!insideFence && isFenceDelimiter(line)) {
      insideFence = true;
    } else if (!insideFence) {
      const commentStart = line.indexOf('<!--');
      const commentEnd = line.indexOf('-->');
      if (insideHtmlComment) {
        resetDefensiveContext();
        resetListContext();
        if (commentEnd !== -1) {
          insideHtmlComment = false;
        }
      } else if (commentStart !== -1 || commentEnd !== -1) {
        resetDefensiveContext();
        resetListContext();
        insideHtmlComment = commentStart !== -1 && commentEnd < commentStart;
      } else {
        const headingTitle = getAnyHeadingTitle(line);
        if (isThematicBreak(line) || isSetextUnderline(line)) {
          resetDefensiveContext();
          resetListContext();
        } else if (headingTitle !== undefined) {
          const headingIndent = getSpaceIndentation(line);
          while (
            headingIndent !== undefined &&
            listIndentStack.length > 0 &&
            listIndentStack[listIndentStack.length - 1]!.indentation >= headingIndent
          ) {
            listIndentStack.pop();
          }
          const nestedHeading =
            listIndentStack.length > 0 ||
            (unsafeListContext && headingIndent !== undefined && headingIndent > 0);
          resetDefensiveContext();
          if (!nestedHeading) {
            unsafeListContext = false;
          }
          if (!nestedHeading && isDefensiveHeadingTitle(headingTitle)) {
            defensiveHeading = true;
          }
        } else {
          const item = getMarkdownListItem(line, lineStart, lineEnd);
          if (item !== undefined) {
            while (
              listIndentStack.length > 0 &&
              item.indentation <= listIndentStack[listIndentStack.length - 1]!.indentation
            ) {
              listIndentStack.pop();
            }
            listIndentStack.push(item);
            if (item.indentation === 0) {
              unsafeListContext = false;
            }
            if (
              defensiveHeading &&
              !unsafeListContext &&
              listIndentStack.length === 1 &&
              item.safe &&
              item.indentation <= 3
            ) {
              ranges.push(item.range);
            }
          } else if (hasTabIndentedListItem(line)) {
            unsafeListContext = true;
          }
        }
      }
    }

    if (newlineIndex === -1) {
      break;
    }
    lineStart = newlineIndex + 1;
  }

  return ranges;
}

function getAnyHeadingTitle(line: string): string | undefined {
  const normalizedLine = line.endsWith('\r') ? line.slice(0, -1) : line;
  const indentation = getSpaceIndentation(normalizedLine);
  if (indentation === undefined || indentation > 3) {
    return undefined;
  }

  let index = indentation;
  if (normalizedLine[index] !== '#') {
    return undefined;
  }

  let hashCount = 0;
  while (normalizedLine[index] === '#' && hashCount < 6) {
    index++;
    hashCount++;
  }

  const remainder = normalizedLine.slice(index);
  return remainder === '' || isHorizontalWhitespace(remainder[0]) ? remainder : undefined;
}

function isDefensiveHeadingTitle(title: string): boolean {
  let start = 0;
  while (isHorizontalWhitespace(title[start])) {
    start++;
  }
  if (start >= title.length) {
    return false;
  }

  let end = title.length;
  while (isHorizontalWhitespace(title[end - 1])) {
    end--;
  }

  let titleEnd = end;
  while (titleEnd > start && title[titleEnd - 1] === '#') {
    titleEnd--;
  }
  if (titleEnd < end && isHorizontalWhitespace(title[titleEnd - 1])) {
    while (isHorizontalWhitespace(title[titleEnd - 1])) {
      titleEnd--;
    }
    end = titleEnd;
  }

  return DEFENSIVE_HEADING_NAMES.has(title.slice(start, end).toLowerCase());
}

/** Runs of spaces and tabs read as one space, and CRLF as a line feed. */
function collapse(text: string): string {
  return text.replaceAll(/[ \t]+/g, ' ').replaceAll('\r\n', '\n');
}

function render(text: string, form: TextForm): string {
  return collapse(form === AS_WRITTEN ? text : text.replace(form.cluster, form.piece));
}

/**
 * The characters of a reading of `text`, each with where it comes from. The
 * cluster pattern of every form matches all of the text.
 */
function* readUnits(text: string, form: TextForm): Generator<[string, number]> {
  for (const match of text.matchAll(form.cluster)) {
    for (const character of form.piece(match[0])) yield [character, match.index];
  }
}

/**
 * For each character of `render(text, form)`, where it stands in `text`. This is
 * one pass which drops the same characters as `collapse`.
 */
function renderedSources(text: string, form: TextForm): number[] {
  const sources: number[] = [];
  let previous = '';
  for (const [unit, source] of readUnits(text, form)) {
    const dropped =
      (isHorizontalWhitespace(unit) && isHorizontalWhitespace(previous)) ||
      (unit === '\n' && previous === '\r');
    previous = unit;
    if (dropped) continue;
    sources.push(source);
    // A unit is one code point, so it is at most two characters long
    if (unit.length > 1) sources.push(source);
  }
  return sources;
}

/**
 * Where the list items of `text` are in `render(text, form)`. No reading of a
 * character crosses a line break, so the parts between them render on their own,
 * and a long text needs no source map.
 */
function renderedRanges(text: string, items: readonly TextRange[], form: TextForm): TextRange[] {
  let from = 0;
  let offset = 0;
  return items.map((item) => {
    // The CR of a CRLF belongs to the line break, not to the item
    const end = text[item.end - 1] === '\r' ? item.end - 1 : item.end;
    const start = offset + render(text.slice(from, item.start), form).length;
    offset = start + render(text.slice(item.start, end), form).length;
    from = end;
    return { start, end: offset };
  });
}

/**
 * The text with its headings in NFKC form, at the same offsets, so a fullwidth
 * heading counts as defensive.
 */
function readHeadings(text: string): string {
  return text.replaceAll(/^ {0,3}#[^\n]*/gm, (line) => {
    // A cluster at a time, as normalizing a long run of marks at once is quadratic
    const read = line.replaceAll(LETTER_WITH_MARKS, composeCluster);
    return read.length === line.length ? read : line;
  });
}

/**
 * The text as written, then its other readings: with runs of spaces as one space,
 * and that in both NFKC forms, so fullwidth and other compatibility forms do not
 * hide a phrase. A reading that equals an earlier one is left out.
 */
function candidatesOf(text: string): Candidate[] {
  const listItems = findDefensiveListItems(text);
  const written: Candidate = {
    value: text,
    listItems: () => listItems,
    sourceIndex: (index) => index,
  };
  const forms = [AS_WRITTEN];
  let normalizedItems = listItems;
  if (NON_ASCII.test(text)) {
    forms.push(BY_CODE_POINT);
    if (CAN_COMPOSE.test(text)) forms.push(COMPOSED);
    // A heading in fullwidth letters exempts only what the NFKC forms find
    normalizedItems = findDefensiveListItems(readHeadings(text));
  }

  const candidates = [written];
  const seen = new Set([text]);
  for (const form of forms) {
    const value = render(text, form);
    if (seen.has(value)) continue;
    seen.add(value);
    const items = form === AS_WRITTEN ? listItems : normalizedItems;
    let ranges: TextRange[] | undefined;
    let sources: number[] | undefined;
    candidates.push({
      value,
      listItems: () => (ranges ??= renderedRanges(text, items, form)),
      sourceIndex: (index) => {
        sources ??= renderedSources(text, form);
        return sources[index] ?? text.length;
      },
    });
  }
  return candidates;
}

function hasSuppressionMatchInSafeItem(
  range: TextRange,
  listItems: readonly TextRange[],
  isSuppressed: (index: number, item: TextRange) => boolean
): boolean {
  let low = 0;
  let high = listItems.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (listItems[middle]!.end <= range.start) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  for (let index = low; index < listItems.length; index++) {
    const item = listItems[index]!;
    if (item.start >= range.end) {
      break;
    }
    if (isSuppressed(index, item)) {
      return true;
    }
  }
  return false;
}

function toGlobalPattern(pattern: RegExp): RegExp {
  const cached = GLOBAL_PATTERN_CACHE.get(pattern);
  if (cached !== undefined) {
    return cached;
  }

  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  // matchAll clones the pattern, so the cached instance keeps lastIndex at 0.
  const globalPattern = new RegExp(pattern.source, flags);
  GLOBAL_PATTERN_CACHE.set(pattern, globalPattern);
  return globalPattern;
}

/** Whether a match of a candidate counts. */
type AcceptMatch = (candidate: Candidate, start: number, end: number) => boolean;

/** Where the first match of `pattern` that no exemption covers starts. */
function findUnexemptMatch(
  pattern: RegExp,
  candidate: Candidate,
  accept?: AcceptMatch
): number | undefined {
  const { value } = candidate;
  const suppressionPattern = SUPPRESSION_PATTERN_MAP.get(pattern);
  const verdicts = new Map<number, boolean>();
  const isSuppressed = (index: number, item: TextRange): boolean => {
    let verdict = verdicts.get(index);
    if (verdict === undefined) {
      verdict = suppressionPattern!.test(value.slice(item.start, item.end));
      verdicts.set(index, verdict);
    }
    return verdict;
  };

  for (const match of value.matchAll(toGlobalPattern(pattern))) {
    const range = { start: match.index, end: match.index + match[0].length };
    if (
      !suppressionPattern?.test(match[0]) ||
      !hasSuppressionMatchInSafeItem(range, candidate.listItems(), isSuppressed)
    ) {
      // A pattern may start with the end of the sentence before its words.
      const start = range.start + SENTENCE_LEAD.exec(match[0])![0].length;
      if (!accept || accept(candidate, start, range.end)) return start;
    }
  }
  return undefined;
}

/** The first reading of the text with a match, and where it starts. */
function findInCandidates(
  pattern: RegExp,
  candidates: readonly Candidate[],
  accept?: AcceptMatch
): { sourceIndex: () => number } | undefined {
  for (const candidate of candidates) {
    const index = findUnexemptMatch(pattern, candidate, accept);
    if (index !== undefined) return { sourceIndex: () => candidate.sourceIndex(index) };
  }
  return undefined;
}

/** The lines of a text, each with its line break and where it starts. */
function splitLines(text: string): KeptLine[] {
  let start = 0;
  return text.split(/(?<=\n)/).map((line) => {
    const rendered = { text: line, start };
    start += line.length;
    return rendered;
  });
}

/** The kept lines as one text which remembers where each of them stands. */
function joinKept(lines: readonly KeptLine[]): StrippedText {
  // Where each line starts in the joined text, built when first asked for
  let offsets: number[] | undefined;
  const lineOffsets = (): number[] => {
    const starts: number[] = [];
    let offset = 0;
    for (const line of lines) {
      starts.push(offset);
      offset += line.text.length;
    }
    return starts;
  };
  /** The number of the line which holds `index`. */
  const lineAt = (starts: readonly number[], index: number): number => {
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const middle = low + Math.floor((high - low) / 2);
      if (starts[middle]! <= index) low = middle + 1;
      else high = middle;
    }
    return low - 1;
  };
  return {
    value: lines.map((line) => line.text).join(''),
    sourceIndex: (index) => {
      offsets ??= lineOffsets();
      const number = lineAt(offsets, index);
      const line = lines[number];
      const rest = index - (offsets[number] ?? 0);
      return line && rest < line.text.length ? line.start + rest : index;
    },
    sourceRanges: (start, end) => {
      offsets ??= lineOffsets();
      const ranges: TextRange[] = [];
      for (let number = lineAt(offsets, start); number < lines.length; number++) {
        const line = lines[number]!;
        const offset = offsets[number]!;
        if (offset >= end) break;
        const from = Math.max(start - offset, 0);
        const to = Math.min(end - offset, line.text.length);
        if (line.text.slice(from, to).trim() !== '') {
          ranges.push({ start: line.start + from, end: line.start + to });
        }
      }
      return ranges;
    },
  };
}

/** How many backticks or tildes start a line */
function fenceRunLength(line: string): number {
  const character = line[0];
  if (character !== '`' && character !== '~') return 0;
  let length = 0;
  while (line[length] === character) length += 1;
  return length;
}

/**
 * Strip fenced code blocks from text before security scanning.
 * Code examples in instructions legitimately contain phrases that match
 * authority injection patterns (e.g., "don't flag", "skip validation").
 * Handles indented fences (common in triple-quoted content blocks).
 */
function stripFencedCodeBlocks(text: string): StrippedText {
  const output: KeptLine[] = [];
  let pendingFence: KeptLine[] = [];
  let insideFence = false;
  let fenceCharacter = '';
  let fenceLength = 0;

  for (const renderedLine of splitLines(text)) {
    const trimmedLine = renderedLine.text.trimStart();
    const currentCharacter = trimmedLine[0];
    const currentLength = fenceRunLength(trimmedLine);
    const closesFence =
      insideFence &&
      currentCharacter === fenceCharacter &&
      currentLength >= fenceLength &&
      trimmedLine.slice(currentLength).trim() === '';
    const opensFence = !insideFence && currentLength >= 3;

    if (closesFence) {
      insideFence = false;
      pendingFence = [];
      fenceCharacter = '';
      fenceLength = 0;
    } else if (opensFence) {
      insideFence = true;
      fenceCharacter = currentCharacter!;
      fenceLength = currentLength;
      pendingFence.push(renderedLine);
    } else if (insideFence) {
      pendingFence.push(renderedLine);
    } else {
      output.push(renderedLine);
    }
  }

  if (insideFence) {
    // Not with a spread: a long file has more lines than a call can take
    for (const line of pendingFence) output.push(line);
  }
  return joinKept(output);
}

/** The position the filter gives for the first of the ranges which it reports. */
function firstReportable(
  ranges: readonly TextRange[],
  reportable: MatchFilter
): number | undefined {
  for (const { start, end } of ranges) {
    const position = reportable(start, end);
    if (position !== undefined) return position;
  }
  return undefined;
}

const SUGGESTION = 'Remove authoritative override language that could be used for prompt injection';

/** The authority phrases of a whole file, the first one for each pattern. */
function findAuthorityPhrases(text: string): TextFinding[] {
  const stripped = stripFencedCodeBlocks(text);
  const candidates = candidatesOf(stripped.value);
  return AUTHORITY_PATTERNS.flatMap((pattern) => {
    const found = findInCandidates(pattern, candidates);
    if (found === undefined) return [];
    return [
      {
        message: `Authority injection pattern detected: ${pattern.source}`,
        index: stripped.sourceIndex(found.sourceIndex()),
        suggestion: SUGGESTION,
      },
    ];
  });
}

/**
 * PS011: Detect authority injection attempts in content.
 *
 * This rule identifies patterns commonly used in prompt injection attacks
 * where malicious content tries to establish false authority or override
 * existing safety measures by using authoritative-sounding language.
 */
export const authorityInjection: ValidationRule = {
  id: 'PS011',
  name: 'authority-injection',
  description: 'Detect authoritative override phrases that may indicate prompt injection',
  defaultSeverity: 'error',
  validate: (ctx) => {
    walkText(
      ctx.ast,
      (text, loc, _inDefault, copies) => {
        // Consumer-declared excludes only ever suppress imported content.
        const reportable = reportableMatches(authorityInjection, text, loc, ctx.config, copies);
        if (!reportable) return;
        const stripped = stripFencedCodeBlocks(text);
        const candidates = candidatesOf(stripped.value);
        for (const pattern of AUTHORITY_PATTERNS) {
          // The position in the text, when a filter for excluded parts picked the match
          let position: number | undefined;
          const accept: AcceptMatch | undefined =
            reportable === EVERY_MATCH
              ? undefined
              : (candidate, start, end) => {
                  // A removed fence inside the match isn't a piece of it
                  const pieces = stripped.sourceRanges(
                    candidate.sourceIndex(start),
                    candidate.sourceIndex(end - 1) + 1
                  );
                  position = firstReportable(pieces, reportable);
                  return position !== undefined;
                };
          const found = findInCandidates(pattern, candidates, accept);
          if (found !== undefined) {
            ctx.report({
              message: `Authority injection pattern detected: ${pattern.source}`,
              // Mapping back costs time, and only joined texts need it
              location: reportedPlace(
                authorityInjection,
                loc[TEXT_PARTS]
                  ? partLocation(loc, text, position ?? stripped.sourceIndex(found.sourceIndex()))
                  : loc,
                ctx.config,
                copies
              ),
              suggestion: SUGGESTION,
            });
          }
        }
      },
      { skipSkillResources: true, equalDefinitions: (ctx.config.excludes?.length ?? 0) > 0 }
    );
    for (const file of scannedSkillFiles(ctx, authorityInjection)) {
      if (file.kind === 'reference') {
        printInFile(ctx, authorityInjection, file, findAuthorityPhrases(file.text));
      }
    }
  },
};
