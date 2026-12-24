import type {
  ArrayContent,
  MixedContent,
  ObjectContent,
  TextContent,
  TypeExpression,
  Value,
} from '@promptscript/core';

function typeText({ kind, params, constraints }: TypeExpression): string {
  const { min, max, options } = constraints ?? {};
  if (kind === 'range' && min !== undefined && max !== undefined) return `range(${min}..${max})`;
  if (kind === 'enum' && options) {
    return `enum(${options.map((option) => JSON.stringify(option)).join(', ')})`;
  }
  return params?.length ? `${kind}(${params.map(String).join(', ')})` : kind;
}

/**
 * The source text of a type name (`range(1..5)`) or an unresolved placeholder
 * (`{{name}}`), undefined for any other value. The node itself holds the path
 * of the source file, so it must never reach the output.
 *
 * Prompt bundles print this text too, so their hashes depend on it.
 */
export function nodeText(value: Value): string | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  if (value.type === 'TypeExpression' && 'kind' in value) return typeText(value as TypeExpression);
  if (value.type === 'TemplateExpression' && 'name' in value) return `{{${String(value.name)}}}`;
  return undefined;
}

type ContentNode = ArrayContent | MixedContent | ObjectContent;

/** The field of each content node, which a map of the author does not have. */
const CONTENT_FIELDS: Record<ContentNode['type'], string> = {
  ArrayContent: 'elements',
  MixedContent: 'properties',
  ObjectContent: 'properties',
};

/**
 * Whether a value inside a field is a content node with other values in it. A
 * node has a position and its content, so a map with a `type` key is no node.
 */
function isContentNode(value: unknown): value is ContentNode {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const { type, loc } = value as { type?: unknown; loc?: unknown };
  if (typeof type !== 'string' || !Object.hasOwn(CONTENT_FIELDS, type)) return false;
  const content = (value as Record<string, unknown>)[CONTENT_FIELDS[type as ContentNode['type']]];
  return typeof content === 'object' && content !== null && typeof loc === 'object';
}

/** One list of the dash entries and the value of a field called `items`. */
export function entriesFirst(entries: readonly Value[], field: Value | undefined): Value[] {
  if (field === undefined || field === null) return [...entries];
  return [...entries, ...(Array.isArray(field) ? field : [field])];
}

/**
 * The values a content node holds, as a plain value: the fields of the node, its
 * text as the field `text` and its dash entries as `items`. A node with only a
 * text or only entries is that text or that list. Undefined for any other value.
 */
export function nodeContent(value: Value): Value | undefined {
  const node: unknown = value;
  if (!isContentNode(node)) return undefined;
  if (node.type === 'ArrayContent') return node.elements;
  const text: TextContent | undefined = node.type === 'MixedContent' ? node.text : undefined;
  const fields = Object.entries(node.properties);
  const items = node.listItems ?? [];
  if (!text && fields.length === 0 && items.length > 0) return items;
  if (text && fields.length === 0 && items.length === 0) return text.value.trim();
  const entries = new Map<string, Value>(fields);
  // A field of the same name stays next to the text or the entries of the node
  const add = (key: string, added: Value): void => {
    const field = entries.get(key);
    entries.set(key, field === undefined ? added : [added, field]);
  };
  if (items.length > 0) entries.set('items', entriesFirst(items, entries.get('items')));
  if (!text) return Object.fromEntries(entries);
  add('text', text.value.trim());
  // The text is written above the fields
  const { text: first, ...rest } = Object.fromEntries(entries);
  return { text: first!, ...rest };
}

const OPENS_WITH_FENCE = /^(?:`{3,}|~{3,})[^\n]*\n/;
const ENDS_WITH_FENCE = /\n[ \t]*(?:`{3,}|~{3,})[ \t]*$/;

/**
 * Join values with `, `. A fence is only one on a line of its own, so no value
 * goes behind its closer and no opener goes behind other text.
 */
export function joinValues(values: readonly string[]): string {
  return values.reduce((joined, value, index) => {
    if (index === 0) return value;
    if (ENDS_WITH_FENCE.test(joined)) return `${joined}\n${value}`;
    return `${joined}${OPENS_WITH_FENCE.test(value) ? ',\n' : ', '}${value}`;
  }, '');
}

/** `label: text`, with a fence which starts the text below the label. */
export function labelled(label: string, text: string): string {
  return `${label}:${OPENS_WITH_FENCE.test(text) ? '\n' : ' '}${text}`;
}
