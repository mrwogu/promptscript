import { isNodeOfType, isParserNode } from './content-nodes.js';

/**
 * The elements of a list or of a list node of the parser.
 *
 * @internal Shared by the merges, not part of the API.
 */
export function listElements(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) return value;
  return isNodeOfType(value, 'ArrayContent') ? value.elements : undefined;
}

/**
 * The fields of an object, undefined for a list, a text or another node.
 *
 * @internal Shared by the merges, not part of the API.
 */
export function objectFields(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || listElements(value)) return undefined;
  if (isNodeOfType(value, 'ObjectContent')) return value.properties;
  return isParserNode(value) ? undefined : (value as Record<string, unknown>);
}

/**
 * Whether a value is a map with fields.
 *
 * @internal Shared by the merges, not part of the API.
 */
export function isFilledMap(value: unknown): boolean {
  return Object.keys(objectFields(value) ?? {}).length > 0;
}

/**
 * The list `items` of a value with the list which an `@extend` adds. A list without maps goes in
 * front of the map at the end of a list, when it is the only map there. Only the value counts, not
 * the statement which wrote it, so the order is the same for each form of `@extend`, over an
 * import and after a copy.
 *
 * @internal Shared by the merges, not part of the API.
 */
export function joinItems(base: readonly unknown[], added: readonly unknown[]): unknown[] {
  const last = base.at(-1);
  const isLastMap = isFilledMap(last) && base.filter(objectFields).length === 1;
  return isLastMap && !added.some(objectFields)
    ? [...base.slice(0, -1), ...added, last]
    : [...base, ...added];
}
