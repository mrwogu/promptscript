import type { SourceLocation, BlockEntry, PresentationEntry } from './types/index.js';
import { getPrimarySectionForBlock, getSectionContract } from './section-registry.js';
import { compareVersions, isValidVersion } from './utils/version.js';

/** @internal Heading merge helper, not part of the API. */
export type PresentationPrecedence = 'base' | 'incoming';

/** @internal Heading merge helper, not part of the API. */
export interface PresentationSelection {
  readonly base: readonly PresentationEntry[];
  readonly incoming: readonly PresentationEntry[];
}

/** @internal Heading merge helper, not part of the API. */
export function presentationEntryKey(entry: PresentationEntry, blockName?: string): string {
  return (
    entry.sectionId ?? (blockName ? getPrimarySectionForBlock(blockName)?.id : undefined) ?? ''
  );
}

function sourceRank(entry: PresentationEntry): number {
  return entry.source === 'explicit' ? 2 : 1;
}

function parseLegacyHeading(text: string): { title: string; end: number } | undefined {
  if (!text.startsWith('##')) return undefined;

  let index = 2;
  if (text[index] !== ' ' && text[index] !== '\t') return undefined;
  while (text[index] === ' ' || text[index] === '\t') index++;

  const lineEnd = text.indexOf('\n', index);
  const end = lineEnd === -1 ? text.length : lineEnd + 1;
  let titleEnd = lineEnd === -1 ? text.length : lineEnd;
  if (titleEnd > index && text[titleEnd - 1] === '\r') titleEnd--;
  const title = text.slice(index, titleEnd).trim();
  return title ? { title, end } : undefined;
}

/**
 * Select presentation metadata by source rank and operation precedence.
 *
 * @internal Heading merge helper, not part of the API.
 */
export function selectPresentationEntries(
  baseEntries: readonly BlockEntry[],
  incomingEntries: readonly BlockEntry[],
  precedence: PresentationPrecedence,
  blockName?: string
): PresentationSelection {
  const base = baseEntries.filter(
    (entry): entry is PresentationEntry => entry.type === 'PresentationEntry'
  );
  const incoming = incomingEntries.filter(
    (entry): entry is PresentationEntry => entry.type === 'PresentationEntry'
  );
  const selectedBase = new Set<PresentationEntry>();
  const selectedIncoming = new Set<PresentationEntry>();
  const keys = new Set([
    ...base.map((entry) => presentationEntryKey(entry, blockName)),
    ...incoming.map((entry) => presentationEntryKey(entry, blockName)),
  ]);

  for (const key of keys) {
    const baseMatches = base.filter((entry) => presentationEntryKey(entry, blockName) === key);
    const incomingMatches = incoming.filter(
      (entry) => presentationEntryKey(entry, blockName) === key
    );
    const baseRank = Math.max(0, ...baseMatches.map(sourceRank));
    const incomingRank = Math.max(0, ...incomingMatches.map(sourceRank));
    const selectedLayer =
      baseRank > incomingRank ? 'base' : incomingRank > baseRank ? 'incoming' : precedence;
    const matches = selectedLayer === 'base' ? baseMatches : incomingMatches;
    const rank = selectedLayer === 'base' ? baseRank : incomingRank;
    const selected = selectedLayer === 'base' ? selectedBase : selectedIncoming;
    for (const entry of matches) {
      if (sourceRank(entry) === rank) selected.add(entry);
    }
  }

  return {
    base: base.filter((entry) => selectedBase.has(entry)),
    incoming: incoming.filter((entry) => selectedIncoming.has(entry)),
  };
}

/** Location of the character that follows `skipped`, which starts at `loc`. */
function advanceLocation(loc: SourceLocation, skipped: string): SourceLocation {
  const lines = skipped.split('\n');
  const last = lines.at(-1)!;
  return {
    ...loc,
    line: loc.line + lines.length - 1,
    column: lines.length === 1 ? loc.column + last.length : last.length + 1,
    ...(loc.offset === undefined ? {} : { offset: loc.offset + skipped.length }),
  };
}

/**
 * Promote an initial text heading for opted-in blocks in syntax 1.5.0+.
 * Blocks with an explicit `@header` for their primary section keep the
 * heading in their text.
 *
 * @internal Used by the parser for heading merge.
 */
export function normalizeLegacyHeadingEntries(
  blockName: string,
  entries: readonly BlockEntry[],
  syntaxVersion: string | undefined
): readonly BlockEntry[] {
  const section = getPrimarySectionForBlock(blockName);
  if (
    !syntaxVersion ||
    !isValidVersion(syntaxVersion) ||
    compareVersions(syntaxVersion, '1.5.0') < 0 ||
    !section?.legacyHeadingFallback ||
    entries.some(
      (entry) =>
        entry.type === 'FieldEntry' || entry.type === 'ListEntry' || entry.type === 'InlineUseEntry'
    )
  ) {
    return entries;
  }

  // An explicit `@header` for the same section wins over the heading, so the
  // heading stays in the text instead of being dropped.
  const hasExplicitHeader = entries.some(
    (entry) =>
      entry.type === 'PresentationEntry' &&
      entry.source === 'explicit' &&
      (entry.sectionId === undefined ||
        (getSectionContract(entry.sectionId)?.id ?? entry.sectionId) === section.id)
  );
  if (hasExplicitHeader) return entries;

  const textIndex = entries.findIndex((entry) => entry.type === 'TextEntry');
  const textEntry = entries[textIndex];
  if (!textEntry || textEntry.type !== 'TextEntry') return entries;
  const heading = parseLegacyHeading(textEntry.text);
  if (!heading) return entries;

  const presentation: PresentationEntry = {
    type: 'PresentationEntry',
    title: heading.title,
    source: 'legacy',
    loc: textEntry.loc,
    titleLoc: textEntry.loc,
  };
  const remainder = textEntry.text.slice(heading.end);
  return [
    ...entries.slice(0, textIndex),
    presentation,
    ...(remainder
      ? [
          {
            ...textEntry,
            text: remainder,
            loc: advanceLocation(textEntry.loc, textEntry.text.slice(0, heading.end)),
          },
        ]
      : []),
    ...entries.slice(textIndex + 1),
  ];
}
