import type { SourceLocation } from '../types/index.js';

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
