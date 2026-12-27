import { ErrorCode, PSError } from '../errors/base.js';
import { ResolveError } from '../errors/resolve.js';
import type { MixedContent, SourceLocation, TextContent, Value } from '../types/index.js';
import { authoredFields, isNodeOfType, isParserNode, isReplacedByFields } from './content-nodes.js';
import { isFilledMap, joinItems, objectFields } from './items-list.js';
import { isSourceLocation, joinedLocation } from './source-location.js';

/**
 * Keys a merge refuses. Assigning `__proto__` sets the prototype of the merged object
 * instead of adding a key, so a value from YAML or JSON would hide in the prototype;
 * `constructor` and `prototype` are the other names prototype pollution goes through.
 */
const RESERVED_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** A text, or a text with fields. */
function holdsText(value: unknown): boolean {
  return isTextContent(value) || isNodeOfType(value, 'MixedContent');
}

/**
 * The element of a list `items` which the next map or text of an `@extend` goes into. This is
 * the map at the end of a list, when it is the only map there, or the text at the end of a list
 * without a map. Only the value counts, as in `joinItems`.
 *
 * @returns -1 when the list has no such element
 * @internal Shared by the merges, not part of the API.
 */
export function itemsPartIndex(list: unknown): number {
  if (!Array.isArray(list)) return -1;
  const last: unknown = list.at(-1);
  const maps = list.filter(objectFields).length;
  const isPart = maps === 0 ? holdsText(last) : maps === 1 && isFilledMap(last);
  return isPart ? list.length - 1 : -1;
}

/**
 * The index of the element which this write goes into: a map goes into a map or a text, and a
 * text only into a text, since over a map it would replace the map.
 *
 * @internal Shared by the merges, not part of the API.
 */
export function itemsPartFor(list: unknown, written: unknown): number {
  const index = itemsPartIndex(list);
  if (index < 0 || !(objectFields(written) || holdsText(written))) return -1;
  return isTextContent(written) && !holdsText((list as unknown[])[index]) ? -1 : index;
}

/** `joinItems`, also in front of the text at the end of a list without a map. */
function joinList(base: readonly unknown[], added: readonly unknown[]): unknown[] {
  const isText = holdsText(base[itemsPartIndex(base)]);
  return isText && !added.some((item) => objectFields(item) || holdsText(item))
    ? [...base.slice(0, -1), ...added, base.at(-1)]
    : joinItems(base, added);
}

/** A list `items` with what an `@extend` writes to it. */
function mergeItems(base: unknown[], written: unknown, opts: MergeOptions, path: string): unknown {
  if (Array.isArray(written)) return deduplicateArray(joinList(base, written));
  const part = itemsPartFor(base, written);
  if (part < 0) return mergeValue(base, written, opts, path);
  return base.map((item, index) => (index === part ? mergeValue(item, written, opts, path) : item));
}

/** The one key which cannot be a name of the author, see `mergeNamedFields`. */
const PROTOTYPE_KEY: ReadonlySet<string> = new Set(['__proto__']);

/**
 * Options for deep merge behavior.
 * @internal Used by the resolver for inheritance merging.
 */
export interface MergeOptions {
  /** How to merge arrays */
  arrayStrategy: 'replace' | 'concat' | 'unique';
  /** How to merge text content */
  textStrategy: 'replace' | 'concat' | 'prepend';
  /** Separator for concatenated text */
  textSeparator: string;
  /** Where the child was written. A parsed node that it writes into moves there. */
  childLoc?: SourceLocation;
}

/**
 * Default merge options following PromptScript inheritance rules.
 * @internal Used by the resolver for inheritance merging.
 */
export const DEFAULT_MERGE_OPTIONS: MergeOptions = {
  arrayStrategy: 'unique',
  textStrategy: 'concat',
  textSeparator: '\n\n',
};

/**
 * Deep merge two objects following PromptScript inheritance rules.
 *
 * Rules:
 * - Objects: deep merge (child wins on conflict)
 * - Arrays: strategy-dependent (default: unique concat)
 * - TextContent: concatenate (parent + child)
 * - Primitives: child wins
 *
 * Only own properties are read and written, so nothing comes from or goes to a prototype.
 *
 * @param parent - Parent object
 * @param child - Child object (takes precedence)
 * @param options - Merge options
 * @returns Merged object
 * @throws PSError (`INVALID_VALUE`) when either side has a `__proto__`, `constructor` or
 * `prototype` key in an object that is merged, at the top or at a path both sides share
 * @internal Shared helper, not part of the API.
 */
export function deepMerge<T extends Record<string, unknown>>(
  parent: T,
  child: Partial<T>,
  options: Partial<MergeOptions> = {}
): T {
  const opts = { ...DEFAULT_MERGE_OPTIONS, ...options };
  return mergeObjects(parent, child, opts, '') as T;
}

/**
 * Deep merge two maps whose keys are names of the author, such as the fields of a skill
 * contract. A field may be called `constructor` or `prototype`, since each key is set as an
 * own key. Below the fields the rules of `deepMerge` hold.
 *
 * @throws PSError (`INVALID_VALUE`) when a map has the key `__proto__`
 * @internal Shared by the resolvers.
 */
export function mergeNamedFields<T extends Record<string, unknown>>(
  parent: T,
  child: Partial<T>,
  childLoc: SourceLocation
): T {
  const opts = { ...DEFAULT_MERGE_OPTIONS, childLoc };
  return mergeObjects(parent, child, opts, '', PROTOTYPE_KEY) as T;
}

function refuseReservedKeys(
  value: Record<string, unknown>,
  path: string,
  reserved: ReadonlySet<string>
): void {
  const key = Object.keys(value).find((name) => reserved.has(name));
  if (key === undefined) return;
  const where = path === '' ? 'at the top level' : `under "${path}"`;
  throw new PSError(
    `The key "${key}" ${where} is reserved, so it cannot be merged. Rename or remove it.`,
    ErrorCode.INVALID_VALUE
  );
}

function mergeObjects(
  parent: Record<string, unknown>,
  child: Record<string, unknown>,
  opts: MergeOptions,
  path: string,
  reserved: ReadonlySet<string> = RESERVED_KEYS
): Record<string, unknown> {
  refuseReservedKeys(parent, path, reserved);
  refuseReservedKeys(child, path, reserved);
  if (isTextContent(parent)) {
    const { own, fields } = splitTextFields(child);
    if (Object.keys(fields).length > 0) {
      const text = mergeObjects({ ...parent }, own, opts, path, reserved);
      return { ...addFieldsToText(text as unknown as TextContent, fields, opts.childLoc) };
    }
  }
  // Spread copies own properties only; every key that can reach it is checked above.
  const result: Record<string, unknown> = { ...parent };

  for (const key of Object.keys(child)) {
    const childVal = child[key];

    // Skip undefined child values
    if (childVal === undefined) {
      continue;
    }

    const parentVal = Object.hasOwn(parent, key) ? parent[key] : undefined;
    const keyPath = path === '' ? key : `${path}.${key}`;
    // Only an `@extend` has the place of its statement
    const isItems = key === 'items' && opts.childLoc && opts.arrayStrategy === 'unique';
    result[key] =
      isItems && Array.isArray(parentVal)
        ? mergeItems(parentVal, childVal, opts, keyPath)
        : mergeValue(parentVal, childVal, opts, keyPath);
  }

  return repositionNode(parent, result, opts.childLoc);
}

/**
 * Split what an object writes into a text: `own` is the `value` of the text, and `fields` are
 * fields of the author, also a `type` or a `loc`.
 *
 * @internal Shared by the merges, not part of the API.
 */
export function splitTextFields<T>(written: Record<string, T>): {
  own: Record<string, T>;
  fields: Record<string, T>;
} {
  const pick = (isOwn: boolean): Record<string, T> =>
    Object.fromEntries(Object.entries(written).filter(([name]) => (name === 'value') === isOwn));
  return { own: pick(true), fields: pick(false) };
}

/**
 * A text cannot hold fields, so a text which gets some becomes a value with a text and fields.
 *
 * @internal Shared by the merges, not part of the API.
 */
export function addFieldsToText(
  text: TextContent,
  fields: Record<string, unknown>,
  source: SourceLocation | undefined
): MixedContent {
  return {
    type: 'MixedContent',
    text,
    properties: deepClone(fields) as Record<string, Value>,
    loc: source ?? text.loc,
  };
}

/** Merge into or from a value with a text and fields, undefined when none is one. */
function mergeMixedValue(
  parentVal: unknown,
  childVal: unknown,
  opts: MergeOptions,
  path: string
): unknown {
  const parent = isNodeOfType(parentVal, 'MixedContent') ? parentVal : undefined;
  if (isTextContent(childVal)) {
    return parent && { ...parent, text: mergeTextContent(parent.text, childVal, opts) };
  }
  if (isNodeOfType(childVal, 'MixedContent')) {
    const text = parent?.text ?? (isTextContent(parentVal) ? parentVal : undefined);
    const fields = authoredFields(parentVal) ?? {};
    return {
      ...childVal,
      ...(childVal.text || text
        ? { text: childVal.text ? mergeTextContent(text, childVal.text, opts) : text }
        : {}),
      properties: mergeObjects(fields, childVal.properties, opts, path),
    };
  }
  if (!parent || !isPlainObject(childVal) || isParserNode(childVal)) return undefined;
  return { ...parent, properties: mergeObjects(parent.properties, childVal, opts, path) };
}

/** Value types the parser builds with a position of their own. */
const PARSED_TYPES: ReadonlySet<unknown> = new Set([
  'TextContent',
  'TypeExpression',
  'TemplateExpression',
]);

/**
 * Whether `value` was built by the parser. A merge can leave a node with other content than the
 * parser gives it, so only the type and the position count here, unlike in `isParserNode`.
 */
function isParsedNode(value: unknown): value is { type: string; loc: SourceLocation } {
  if (typeof value !== 'object' || value === null) return false;
  const node = value as { type?: unknown; loc?: unknown };
  return PARSED_TYPES.has(node.type) && isSourceLocation(node.loc);
}

/**
 * Whether `key` is a field of a parsed node that an author cannot set.
 * The node and its position belong together.
 *
 * @internal Shared by the merges of the resolvers.
 */
export function isFixedNodeField(target: unknown, key: string): boolean {
  return (key === 'loc' || key === 'type') && isParsedNode(target);
}

function isTextBlock(value: unknown): value is TextContent {
  return isParsedNode(value) && value.type === 'TextContent';
}

/** The text block below maps which hold only a `value`, such as `{ value: """T""" }`. */
function unwrapTextBlock(written: unknown): unknown {
  let inner = written;
  while (isPlainObject(inner) && !isParsedNode(inner) && Object.keys(inner).join() === 'value') {
    inner = inner['value'];
  }
  return isTextBlock(inner) ? inner : written;
}

/**
 * Keep a parsed node and its position together: a node that was written into moves to the
 * place of the writing statement. A text node moves only when its text changed, since
 * other keys keep positions of their own.
 *
 * @throws ResolveError when something that is not text is written as the value of a text
 * @internal Shared by the merges of the resolvers.
 */
export function repositionNode<T extends object>(
  before: unknown,
  after: T,
  source: SourceLocation | undefined
): T {
  const written = after as Record<string, unknown>;
  if (!isParsedNode(before)) return after;
  if (before.type !== 'TextContent') {
    const previous = before as unknown as Record<string, unknown>;
    const changed = Object.keys(written).some((key) => written[key] !== previous[key]);
    return source && changed ? { ...after, loc: source } : after;
  }
  const value = unwrapTextBlock(written['value']);
  // A text block written as the value is the new text, with its own position.
  if (isTextBlock(value)) {
    return { ...after, ...value };
  }
  if (typeof value !== 'string') {
    throw new ResolveError('The value of a text can only be replaced with text.', source);
  }
  // A node which has a new position already, such as from a text block, keeps it
  const isMoved = JSON.stringify(written['loc']) !== JSON.stringify(before.loc);
  return source && !isMoved && value !== (before as unknown as { value: unknown }).value
    ? { ...after, loc: source }
    : after;
}

/**
 * Whether a written object leaves a text as it is, because it has no fields.
 *
 * @internal Shared by the merges, not part of the API.
 */
export function keepsText(existing: unknown, written: unknown): boolean {
  if (typeof existing !== 'string' && !isTextContent(existing)) return false;
  const fields = isNodeOfType(written, 'MixedContent') ? undefined : authoredFields(written);
  return fields !== undefined && Object.keys(fields).length === 0;
}

/** Merge an object into any value. */
function mergeObjectInto(
  parentVal: unknown,
  childVal: Record<string, unknown>,
  opts: MergeOptions,
  path: string
): unknown {
  if (opts.childLoc && keepsText(parentVal, childVal)) return parentVal;
  const isNode = isParserNode(childVal);
  // Fields take the place of a placeholder or a type name
  if (isReplacedByFields(parentVal, Object.keys(childVal))) {
    return isNode ? childVal : mergeObjects({}, childVal, opts, path);
  }
  const isWithText = isTextContent(parentVal) || isNodeOfType(parentVal, 'MixedContent');
  if (!isPlainObject(parentVal) || (isWithText && isNode)) return childVal;
  return mergeObjects(parentVal, childVal, opts, path);
}

/**
 * Merge a single value based on its type.
 */
function mergeValue(
  parentVal: unknown,
  childVal: unknown,
  opts: MergeOptions,
  path: string
): unknown {
  // Null explicitly overwrites
  if (childVal === null) {
    return null;
  }

  // Arrays
  if (Array.isArray(childVal)) {
    return mergeArrays(Array.isArray(parentVal) ? parentVal : [], childVal, opts.arrayStrategy);
  }

  // A value with a text and fields
  const mixed = mergeMixedValue(parentVal, childVal, opts, path);
  if (mixed !== undefined) return mixed;

  // TextContent special handling
  if (isTextContent(childVal)) {
    return mergeTextContent(isTextContent(parentVal) ? parentVal : undefined, childVal, opts);
  }

  // Objects (recursive merge)
  if (isPlainObject(childVal)) {
    return mergeObjectInto(parentVal, childVal, opts, path);
  }

  // Primitives - child wins
  return childVal;
}

/**
 * Merge two arrays based on strategy.
 */
function mergeArrays(
  parent: unknown[],
  child: unknown[],
  strategy: MergeOptions['arrayStrategy']
): unknown[] {
  switch (strategy) {
    case 'replace':
      return [...child];
    case 'concat':
      return [...parent, ...child];
    case 'unique':
      return deduplicateArray([...parent, ...child]);
  }
}

/**
 * A copy of both lists in their order, with each value once. The number 1 and the text "1"
 * are two values.
 *
 * @internal Shared by the merges of the resolvers.
 */
export function uniqueConcat<T>(base: readonly T[], incoming: readonly T[]): T[] {
  return deepClone(deduplicateArray([...base, ...incoming]));
}

/**
 * The place of each node in an equality key. It is a valid place, so a map of an author with
 * the same fields never gets the key of a node: with this `loc` it would be a node itself.
 */
const NO_PLACE: SourceLocation = { file: '', line: 0, column: 0 };

/**
 * What a value holds, as a text to compare it with another one. The place where a text, a map
 * with a text or a placeholder is written does not count, at any depth.
 *
 * @internal Shared by the merges of the resolvers.
 */
export function equalityKey(value: unknown): string {
  return JSON.stringify(value, (_key, nested: unknown) =>
    isParserNode(nested) ? { ...nested, loc: NO_PLACE } : nested
  );
}

/**
 * Deduplicate an array while preserving order. The first of equal elements stays, not copied.
 *
 * @internal Shared by the merges, not part of the API.
 */
export function deduplicateArray<T>(arr: readonly T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];

  for (const item of arr) {
    const key = `${typeof item}:${equalityKey(item)}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }

  return result;
}

/**
 * Merge text content based on strategy.
 */
function mergeTextContent(
  parent: TextContent | undefined,
  child: TextContent,
  opts: MergeOptions
): TextContent {
  if (!parent) {
    return child;
  }

  switch (opts.textStrategy) {
    case 'replace':
      return child;
    case 'concat':
      return joinedText(child, `${parent.value}${opts.textSeparator}${child.value}`, parent, child);
    case 'prepend':
      return joinedText(child, `${child.value}${opts.textSeparator}${parent.value}`, child, parent);
  }
}

/** `own` with the joined `value` of `first` and `second`. */
function joinedText(
  own: TextContent,
  value: string,
  first: TextContent,
  second: TextContent
): TextContent {
  const joined = { ...own, value };
  if (own.loc) joined.loc = joinedLocation(own.loc, first, second);
  return joined;
}

/**
 * Type guard for TextContent. A map of the author with `type: "TextContent"` is none.
 */
export function isTextContent(val: unknown): val is TextContent {
  return isNodeOfType(val, 'TextContent');
}

/**
 * Type guard for plain objects.
 *
 * @internal Shared helper, not part of the API.
 */
export function isPlainObject(val: unknown): val is Record<string, unknown> {
  return (
    typeof val === 'object' &&
    val !== null &&
    !Array.isArray(val) &&
    Object.getPrototypeOf(val) === Object.prototype
  );
}

/**
 * Deep clone a value.
 *
 * @internal Shared helper, not part of the API.
 */
export function deepClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(deepClone) as T;
  }

  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    if (key === '__proto__') {
      // An own "__proto__" key stays an own key; assigning it would set the prototype.
      Object.defineProperty(result, key, {
        value: deepClone(val),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else {
      result[key] = deepClone(val);
    }
  }
  // Symbol keys hold what outputs must not print, such as the parts of a text.
  for (const key of Object.getOwnPropertySymbols(value)) {
    Object.assign(result, { [key]: deepClone((value as Record<symbol, unknown>)[key]) });
  }
  return result as T;
}
