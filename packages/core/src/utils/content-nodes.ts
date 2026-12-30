import type {
  ArrayContent,
  BlockContent,
  MixedContent,
  ObjectContent,
  TemplateExpression,
  TextContent,
  TypeExpression,
  Value,
} from '../types/index.js';
import { isSourceLocation } from './source-location.js';

/**
 * The nodes which the parser puts between the values of an author.
 *
 * @internal Shared by the packages, not part of the API.
 */
export interface ValueNodes {
  TextContent: TextContent;
  ObjectContent: ObjectContent;
  ArrayContent: ArrayContent;
  MixedContent: MixedContent;
  TemplateExpression: TemplateExpression;
  TypeExpression: TypeExpression;
}

const isMap = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): boolean => typeof value === 'string';

/** The field which each node always has, and what it holds. */
const NODE_FIELDS: ReadonlyMap<unknown, readonly [string, (value: unknown) => boolean]> = new Map<
  keyof ValueNodes,
  readonly [string, (value: unknown) => boolean]
>([
  ['TextContent', ['value', isText]],
  ['ObjectContent', ['properties', isMap]],
  ['ArrayContent', ['elements', Array.isArray]],
  ['MixedContent', ['properties', isMap]],
  ['TemplateExpression', ['name', isText]],
  ['TypeExpression', ['kind', isText]],
]);

/**
 * Whether a value is a node of the parser. An author can write a map with a field
 * `type: "TextContent"`, so the type alone does not tell: a node also has a position
 * and the field with its content.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function isParserNode(value: unknown): value is ValueNodes[keyof ValueNodes] {
  if (typeof value !== 'object' || value === null) return false;
  const node = value as Record<string, unknown>;
  const field = NODE_FIELDS.get(node['type']);
  return field !== undefined && isSourceLocation(node['loc']) && field[1](node[field[0]]);
}

/**
 * Whether a value is a node of the parser with this type.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function isNodeOfType<T extends keyof ValueNodes>(
  value: unknown,
  type: T
): value is ValueNodes[T] {
  return isParserNode(value) && value.type === type;
}

/**
 * The first node of the parser with this type in a value, at any depth.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function findNodeOfType<T extends keyof ValueNodes>(
  value: unknown,
  type: T
): ValueNodes[T] | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  if (isNodeOfType(value, type)) return value;
  for (const nested of Object.values(value)) {
    const found = findNodeOfType(nested, type);
    if (found) return found;
  }
  return undefined;
}

/**
 * Whether a value is the content of a block: a text, an object, a list or a mix.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function isContentNode(value: unknown): value is BlockContent {
  return isParserNode(value) && value.type.endsWith('Content');
}

/**
 * The fields which an author wrote in a value: a map, or the fields of an object or of a text
 * with fields. Undefined for a list, a primitive and any other node of the parser.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function authoredFields(value: unknown): Record<string, Value> | undefined {
  if (isNodeOfType(value, 'ObjectContent') || isNodeOfType(value, 'MixedContent')) {
    return value.properties;
  }
  return isMap(value) && !isParserNode(value) ? (value as Record<string, Value>) : undefined;
}

/** What an author can write into a placeholder and into a type name. */
const EXPRESSION_FIELDS: ReadonlyMap<unknown, ReadonlySet<string>> = new Map([
  ['TemplateExpression', new Set(['name'])],
  ['TypeExpression', new Set(['kind', 'params', 'constraints'])],
]);

/**
 * Whether written fields take the place of `value`, because it is a placeholder or a type name
 * and one of the fields is not its own. Such a node cannot hold a field of an author.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function isReplacedByFields(value: unknown, names: readonly string[]): boolean {
  const own = isParserNode(value) ? EXPRESSION_FIELDS.get(value.type) : undefined;
  return own !== undefined && names.some((name) => !own.has(name));
}
