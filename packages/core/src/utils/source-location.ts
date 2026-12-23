import type { SourceLocation, TextContent, TextCopy, TextEdit, TextPart } from '../types/index.js';
import { TEXT_PARTS } from '../types/source.js';

/**
 * Whether a value has the fields of a source location.
 *
 * @internal Used by the validator walker.
 */
export function isSourceLocation(value: unknown): value is SourceLocation {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const location = value as Record<string, unknown>;
  return (
    typeof location['file'] === 'string' &&
    typeof location['line'] === 'number' &&
    typeof location['column'] === 'number' &&
    (location['offset'] === undefined || typeof location['offset'] === 'number')
  );
}

/** Keys that describe a position in a source file. */
const POSITION_KEYS: ReadonlySet<string> = new Set(['file', 'line', 'column', 'offset']);

/**
 * Whether a key is reserved for source positions when it is written under `loc`.
 *
 * @internal Used by the parser.
 */
export function isPositionKey(key: string): boolean {
  return POSITION_KEYS.has(key);
}

/**
 * The first key of an object that is reserved for source positions.
 * Source files cannot write such an object under `loc` or pass it to a template.
 *
 * @internal Used by the parser and the resolver.
 */
export function findPositionKey(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return Object.keys(value).find(isPositionKey);
}

/**
 * The parts of a text. Only a position made by the parser or a resolver is read,
 * so a text node which the author wrote counts as one part at `fallback`.
 */
function textParts(content: TextContent, fallback: SourceLocation): readonly TextPart[] {
  if (!isSourceLocation(content.loc)) return [{ text: content.value, loc: fallback }];
  const loc = withoutParts(content.loc);
  return content.loc[TEXT_PARTS] ?? [{ text: content.value, loc }];
}

function withoutParts(location: SourceLocation): SourceLocation {
  const copy = { ...location };
  delete copy[TEXT_PARTS];
  return copy;
}

/**
 * The location of a text made of `first` followed by `second`. It is `own` with
 * the position of both parts added. An `own` which is not a position stays as it
 * is.
 *
 * @internal Shared by the merges of the resolvers.
 */
export function joinedLocation(
  own: SourceLocation,
  first: TextContent,
  second: TextContent
): SourceLocation {
  if (!isSourceLocation(own)) return own;
  const loc = withoutParts(own);
  return { ...loc, [TEXT_PARTS]: [...textParts(first, loc), ...textParts(second, loc)] };
}

/**
 * The location of `own` for a text which `holder` already contains. The finding
 * is placed in the text of `holder`, and exclusions look at `own`.
 *
 * @internal Shared by the merges of the resolvers.
 */
export function heldLocation(own: SourceLocation, holder: TextContent): SourceLocation {
  if (!isSourceLocation(own)) return own;
  const loc = withoutParts(own);
  return { ...loc, [TEXT_PARTS]: [...textParts(holder, loc)] };
}

/**
 * A part with the matches of `pattern` replaced, which remembers where each
 * replacement is so a position in it can be traced to the file. `pattern` is
 * global and captures the name.
 *
 * @internal Used by the template and skill parameter interpolation.
 */
export function replacedText(
  part: TextPart,
  pattern: RegExp,
  replace: (match: string, name: string) => string
): TextPart {
  const edits: TextEdit[] = [];
  let grown = 0;
  const text = part.text.replace(pattern, (match, name: string, offset: number) => {
    const value = replace(match, name);
    if (value === match) return match;
    edits.push({ at: offset + grown, length: value.length, sourceLength: match.length });
    grown += value.length - match.length;
    return value;
  });
  if (edits.length === 0) return part;
  const copies = part.copies?.map((copy) => movedCopy(copy, edits));
  return { text, loc: part.loc, from: { part, edits }, ...(copies && { copies }) };
}

/** The same copy in a text of which other ranges, or ranges in the copy, were replaced. */
function movedCopy(copy: TextCopy, edits: readonly TextEdit[]): TextCopy {
  const end = copy.at + copy.length;
  let at = copy.at;
  let length = copy.length;
  let grown = 0;
  for (const edit of edits) {
    const change = edit.length - edit.sourceLength;
    const start = edit.at - grown;
    if (start < copy.at) at += change;
    else if (start < end) length += change;
    grown += change;
  }
  return { ...copy, at, length };
}

/**
 * The location of a text whose lines do not match the lines of the file, such as
 * a string with escaped line breaks. A finding in it names `loc`.
 *
 * @internal Used by the parser and the resolvers.
 */
export function reshapedLocation(text: string, loc: SourceLocation): SourceLocation {
  return { ...loc, [TEXT_PARTS]: [{ text, loc, reshaped: true }] };
}

/**
 * `second` appended to `first` with a blank line between them. Without a first
 * text it is `second` alone.
 *
 * @internal Shared by the merges of the resolvers.
 */
export function appendText(first: TextContent | undefined, second: TextContent): TextContent {
  if (!first) return second;
  const joined = { ...second, value: `${first.value}\n\n${second.value}` };
  if (second.loc) joined.loc = joinedLocation(second.loc, first, second);
  return joined;
}

/**
 * The part of a joined text which holds the character at `index` of `value`,
 * with the index of that character in the part. A part is looked up by its text
 * without the outer white space, in the order of the parts. White space before a
 * part counts as its first character.
 *
 * @internal Used by the validator walker.
 */
export function findTextPart(
  parts: readonly TextPart[],
  value: string,
  index: number
): { part: TextPart; index: number } | undefined {
  let from = 0;
  for (const part of parts) {
    const trimmed = part.text.trim();
    if (trimmed === '') continue;
    const start = value.indexOf(trimmed, from);
    if (start < 0) continue;
    const gap = index >= from && index < start && value.slice(from, start).trim() === '';
    from = start + trimmed.length;
    if (gap || (index >= start && index < from)) {
      const removed = part.text.length - part.text.trimStart().length;
      return { part, index: removed + Math.max(index - start, 0) };
    }
  }
  return undefined;
}
