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
