import { SYNTAX_FEATURES } from '@promptscript/core';

/** Keys that hold a source position; they legitimately change when the layout does. */
const POSITION_KEYS = new Set(['loc', 'titleLoc', 'sectionLoc', 'location']);

/** The nodes that the parser puts inside a value the author wrote. */
const VALUE_NODES = new Set(['TextContent', 'TypeExpression', 'TemplateExpression']);

/** Keys under which a node holds values as the author wrote them, by node type. */
const AUTHOR_KEYS: Record<string, readonly string[]> = {
  MetaBlock: ['fields'],
  ObjectContent: ['properties', 'listItems'],
  MixedContent: ['properties', 'listItems'],
  ArrayContent: ['elements'],
  ParamArgument: ['value'],
  ParamDefinition: ['defaultValue'],
  TypeExpression: ['params', 'constraints'],
};

function typeOf(value: unknown): string {
  if (typeof value !== 'object' || value === null || !('type' in value)) return '';
  return typeof value.type === 'string' ? value.type : '';
}

function isPosition(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'file' in value &&
    'line' in value &&
    'column' in value
  );
}

/** The parser keeps the position of each `@meta` field under its name, so match the whole map. */
function isMetaWithFieldLocs(value: unknown): value is { fieldLocs: unknown } {
  return (
    typeOf(value) === 'MetaBlock' && (value as { fieldLocs?: unknown }).fieldLocs !== undefined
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
  // What the author wrote may look like a node or a position, so it is kept as it is.
  const authored = new WeakSet<object>();
  return JSON.stringify(program, function (this: object, key, value: unknown) {
    const isAuthored = authored.has(this) || (AUTHOR_KEYS[typeOf(this)]?.includes(key) ?? false);
    if (isAuthored) {
      if (typeof value === 'object' && value !== null) authored.add(value);
      const isNodeLoc = key === 'loc' && VALUE_NODES.has(typeOf(this)) && isPosition(value);
      return isNodeLoc ? undefined : value;
    }
    // Only the list of the program itself, a @meta field may have the same name.
    if (this === program && key === 'syntaxFeatures' && Array.isArray(value)) {
      const names = value
        .map((usage: { feature?: unknown }) => usage.feature)
        .filter((name) => name !== SYNTAX_FEATURES.LONG_TEXT_FENCE);
      return [...new Set(names)].sort((a, b) => String(a).localeCompare(String(b)));
    }
    if (isMetaWithFieldLocs(value)) {
      return { ...value, fieldLocs: undefined, fieldNodes: undefined, defaultNodes: undefined };
    }
    return POSITION_KEYS.has(key) && isPosition(value) ? undefined : value;
  });
}
