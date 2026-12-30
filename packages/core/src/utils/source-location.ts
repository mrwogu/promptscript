import type { SourceLocation, TextContent, TextCopy, TextEdit, TextPart } from '../types/index.js';
import { OTHER_PLACES, TEXT_PARTS } from '../types/source.js';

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

/**
 * Every place at which a value is written, the first one without the others in it.
 *
 * @internal Shared by the resolvers and the validator walker.
 */
export function allPlaces(loc: SourceLocation): readonly SourceLocation[] {
  const { [OTHER_PLACES]: others, ...first } = loc;
  return others ? [first, ...others] : [loc];
}

/**
 * One location for a value which is written at each of the places. A place counts once.
 *
 * @internal Shared by the resolvers.
 */
export function joinedPlaces(
  first: SourceLocation,
  others: readonly SourceLocation[]
): SourceLocation {
  const places = new Map<string, SourceLocation>();
  for (const place of [first, ...others].flatMap(allPlaces)) {
    const { file, line, column } = place[TEXT_PARTS]?.[0]?.loc ?? place;
    const key = `${line}:${column}:${file}`;
    if (!places.has(key)) places.set(key, place);
  }
  const [own, ...rest] = places.values();
  return rest.length > 0 ? { ...own!, [OTHER_PLACES]: rest } : own!;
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
 *
 * @internal Shared by the merges and the composition of skills.
 */
export function textParts(content: TextContent, fallback: SourceLocation): readonly TextPart[] {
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

/** Where an edit which made `text` places it. A part of another text cannot trace positions. */
function placedEdit(
  text: string,
  place: SourceLocation | TextPart
): Pick<TextEdit, 'loc' | 'value'> {
  if (!('text' in place)) return { loc: place };
  return place.text === text ? { value: place } : { loc: place.loc };
}

/**
 * A part with the matches of `pattern` replaced, which remembers where each
 * replacement is so a position in it can be traced to the file. `pattern` is
 * global and captures the name. With `within`, only a match in one of these
 * ranges is replaced.
 *
 * @internal Used by the template and skill parameter interpolation.
 */
export function replacedText(
  part: TextPart,
  pattern: RegExp,
  replace: (match: string, name: string) => string,
  placeOf?: (name: string) => SourceLocation | TextPart | undefined,
  within?: readonly TextEdit[]
): TextPart {
  const edits: TextEdit[] = [];
  let grown = 0;
  const text = part.text.replace(pattern, (match, name: string, offset: number) => {
    if (within && !within.some(({ at, length }) => at <= offset && offset < at + length)) {
      return match;
    }
    const value = replace(match, name);
    const loc = placeOf?.(name);
    // A value which is written like its variable still has its own place
    if (value === match && !loc) return match;
    edits.push({
      at: offset + grown,
      length: value.length,
      sourceLength: match.length,
      ...(loc && placedEdit(value, loc)),
    });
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
 * A range of a part, and where it is written.
 *
 * @internal Used by the validator.
 */
export interface TextPiece {
  start: number;
  end: number;
  loc: SourceLocation;
}

/**
 * The text of a part as ranges, in order, each with the location it is written
 * at. A replacement which has a location of its own is a range of that location.
 *
 * @internal Used by the validator.
 */
export function textPieces(part: TextPart): TextPiece[] {
  if (!part.from) return [{ start: 0, end: part.text.length, loc: part.loc }];
  const source = textPieces(part.from.part);
  const pieces: TextPiece[] = [];
  let next = 0;
  // Copy the pieces of the source from `from` to `to`, moved by `shift`
  const copy = (from: number, to: number, shift: number): void => {
    while (next < source.length && source[next]!.end <= from) next++;
    for (let index = next; index < source.length && source[index]!.start < to; index++) {
      const { start, end, loc } = source[index]!;
      pieces.push({ start: Math.max(start, from) + shift, end: Math.min(end, to) + shift, loc });
    }
  };
  let copied = 0;
  let shift = 0;
  for (const edit of part.from.edits) {
    const at = edit.at - shift;
    copy(copied, at, shift);
    while (next < source.length && source[next]!.end <= at) next++;
    // Without a location of its own the new text takes the one of what it replaced
    if (edit.value) {
      for (const p of textPieces(edit.value))
        pieces.push({ ...p, start: p.start + edit.at, end: p.end + edit.at });
    }
    const loc = edit.loc ?? source[next]?.loc ?? part.loc;
    if (!edit.value) pieces.push({ start: edit.at, end: edit.at + edit.length, loc });
    copied = at + edit.sourceLength;
    shift += edit.length - edit.sourceLength;
  }
  copy(copied, Number.MAX_SAFE_INTEGER - shift, shift);
  return pieces;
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
 * Where each part of a joined text stands in `value`: from `start` to `end`, after
 * the white space which begins at `from`. A part is looked up by its text without
 * the outer white space, in the order of the parts.
 *
 * @internal Used by the validator.
 */
export function* textPartSpans(
  parts: readonly TextPart[],
  value: string
): Generator<{ part: TextPart; from: number; start: number; end: number }> {
  let from = 0;
  for (const part of parts) {
    const trimmed = part.text.trim();
    if (trimmed === '') continue;
    const start = value.indexOf(trimmed, from);
    if (start < 0) continue;
    const end = start + trimmed.length;
    yield { part, from, start, end };
    from = end;
  }
}

/**
 * The part of a joined text which holds the character at `index` of `value`,
 * with the index of that character in the part. White space before a part counts
 * as its first character.
 *
 * @internal Used by the validator walker.
 */
export function findTextPart(
  parts: readonly TextPart[],
  value: string,
  index: number
): { part: TextPart; index: number } | undefined {
  for (const { part, from, start, end } of textPartSpans(parts, value)) {
    const gap = index >= from && index < start && value.slice(from, start).trim() === '';
    if (gap || (index >= start && index < end)) {
      const removed = part.text.length - part.text.trimStart().length;
      return { part, index: removed + Math.max(index - start, 0) };
    }
  }
  return undefined;
}
