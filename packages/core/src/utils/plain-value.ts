import type { TextContent, TypeExpression, Value } from '../types/index.js';
import { isContentNode, isNodeOfType } from './content-nodes.js';
import { textField } from './text-field.js';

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
 *
 * @internal Shared by the packages, not part of the API.
 */
export function nodeText(value: Value): string | undefined {
  if (isNodeOfType(value, 'TypeExpression')) return typeText(value);
  return isNodeOfType(value, 'TemplateExpression') ? `{{${value.name}}}` : undefined;
}

/**
 * One list of the dash entries and the value of a field called `items`.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function entriesFirst(entries: readonly Value[], field: Value | undefined): Value[] {
  if (field === undefined || field === null) return [...entries];
  return [...entries, ...(Array.isArray(field) ? field : [field])];
}

/**
 * The values a content node holds, as a plain value: the fields of the node, its
 * text as the field `text` and its dash entries as `items`. A node with only a
 * text or only entries is that text or that list. Undefined for any other value.
 *
 * @param value - The value to read
 * @param readText - How a text block becomes text, `trim` when it is not given
 * @internal Shared by the packages, not part of the API.
 */
export function nodeContent(
  value: Value,
  readText = (text: string): string => text.trim()
): Value | undefined {
  const node: unknown = value;
  if (!isContentNode(node) || node.type === 'TextContent') return undefined;
  if (node.type === 'ArrayContent') return node.elements;
  const text: TextContent | undefined = node.type === 'MixedContent' ? node.text : undefined;
  const fields = Object.entries(node.properties);
  const items = node.listItems ?? [];
  if (!text && fields.length === 0 && items.length > 0) return items;
  if (text && fields.length === 0 && items.length === 0) return readText(text.value);
  const entries = new Map<string, Value>(fields);
  // A field of the same name stays next to the text or the entries of the node
  const add = (key: string, added: Value): void => {
    const field = entries.get(key);
    entries.set(key, field === undefined ? added : [added, field]);
  };
  if (items.length > 0) entries.set('items', entriesFirst(items, entries.get('items')));
  if (!text) return Object.fromEntries(entries);
  add('text', readText(text.value));
  // The text is written above the fields
  const { text: first, ...rest } = Object.fromEntries(entries);
  return { text: first!, ...rest };
}

/**
 * A value without the nodes of the parser, for an output which writes a value as data. A text
 * block is its text, and a text with fields is an object with the text as the field `text`.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function plainValue(value: Value): Value {
  const text = textField(value) ?? nodeText(value);
  if (text !== undefined) return text;
  const content = nodeContent(value);
  if (content !== undefined) return plainValue(content);
  if (Array.isArray(value)) return value.map(plainValue);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => [name, plainValue(field as Value)])
  );
}

/**
 * A value as text for a line of an output: a text as it is, a list or an object as JSON.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function valueText(value: Value): string {
  const plain = plainValue(value);
  return typeof plain === 'object' ? JSON.stringify(plain) : String(plain);
}
