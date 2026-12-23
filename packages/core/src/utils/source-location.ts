import type { SourceLocation, TextContent, TextPart } from '../types/index.js';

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

function textParts(content: TextContent): readonly TextPart[] {
  const { parts, ...loc } = content.loc;
  return parts ?? [{ text: content.value, loc }];
}

/**
 * The location of a text made of `first` followed by `second`. It is `own` with
 * the position of both parts added.
 *
 * @internal Shared by the merges of the resolvers.
 */
export function joinedLocation(
  own: SourceLocation,
  first: TextContent,
  second: TextContent
): SourceLocation {
  return { ...own, parts: [...textParts(first), ...textParts(second)] };
}

/**
 * `second` appended to `first` with a blank line between them. Without a first
 * text it is `second` alone.
 *
 * @internal Shared by the merges of the resolvers.
 */
export function appendText(first: TextContent | undefined, second: TextContent): TextContent {
  if (!first) return second;
  return {
    ...second,
    value: `${first.value}\n\n${second.value}`,
    loc: joinedLocation(second.loc, first, second),
  };
}

/**
 * The part of a joined text which holds the character at `index` of `value`,
 * with the index of that character in the part. A part is looked up by its text
 * without the outer white space, in the order of the parts.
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
    from = start + trimmed.length;
    if (index >= start && index < from) {
      const removed = part.text.length - part.text.trimStart().length;
      return { part, index: removed + index - start };
    }
  }
  return undefined;
}
