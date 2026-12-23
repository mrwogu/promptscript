import { SYNTAX_FEATURES } from '@promptscript/core';

/** Keys that hold a source position; they legitimately change when the layout does. */
const POSITION_KEYS = new Set(['loc', 'titleLoc', 'sectionLoc', 'location']);

/** The parser keeps the position of each `@meta` field under its name, so match the whole map. */
function isMetaWithFieldLocs(value: unknown): value is { fieldLocs: unknown } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'MetaBlock' &&
    'fieldLocs' in value &&
    value.fieldLocs !== undefined
  );
}

/**
 * The program as JSON without source positions, to tell whether two sources mean
 * the same. Syntax feature usages are reduced to the set of feature names: a
 * rewrite may change how often a feature occurs, but not which ones. The long
 * text fence is left out, because it is only spelling and the printer drops it
 * from text that fits in `"""`.
 *
 * @param program - Parsed program
 * @returns A string that is equal for programs with the same meaning
 */
export function programKey(program: unknown): string {
  return JSON.stringify(program, function (this: unknown, key, value: unknown) {
    // Only the list of the program itself, a @meta field may have the same name.
    if (this === program && key === 'syntaxFeatures' && Array.isArray(value)) {
      const names = value
        .map((usage: { feature?: unknown }) => usage.feature)
        .filter((name) => name !== SYNTAX_FEATURES.LONG_TEXT_FENCE);
      return [...new Set(names)].sort((a, b) => String(a).localeCompare(String(b)));
    }
    if (isMetaWithFieldLocs(value)) return { ...value, fieldLocs: undefined };
    // A user object can have a `line` field too, but not next to `file` and `column` by chance.
    const isPosition =
      typeof value === 'object' &&
      value !== null &&
      'file' in value &&
      'line' in value &&
      'column' in value;
    return POSITION_KEYS.has(key) && isPosition ? undefined : value;
  });
}
