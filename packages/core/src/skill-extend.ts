import type { Logger } from './logger.js';
import { normalizePath } from './skill-references.js';
import type {
  Block,
  BlockContent,
  ExtendBlock,
  MixedContent,
  ObjectContent,
  SourceLocation,
  TextContent,
  Value,
} from './types/index.js';
import { authoredFields, isNodeOfType, isParserNode } from './utils/content-nodes.js';
import { appendText, joinedLocation, reshapedLocation } from './utils/source-location.js';
import { deepClone, keepsText, mergeNamedFields } from './utils/merge.js';
import { textList } from './utils/text-field.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The elements of a list or of a list node of the parser. */
function listElements(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) return value;
  return isNodeOfType(value, 'ArrayContent') ? value.elements : undefined;
}

/** The fields of an object, undefined for a list, a text or another node. */
function objectFields(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value) || listElements(value)) return undefined;
  if (isNodeOfType(value, 'ObjectContent')) return value.properties;
  return isParserNode(value) ? undefined : value;
}

/**
 * The fields of an object as a plain value. Dash entries are apart from `items` when a field
 * has that name. A plain value has no place for them, so both are its list, the entries first.
 *
 * @internal Shared by the resolvers.
 */
export function plainFields({ listItems, properties }: ObjectContent): Record<string, Value> {
  if (!listItems) return properties;
  return { ...properties, items: [...listItems, ...[properties['items'] ?? []].flat()] };
}

/**
 * Merge the object of an `@extend` into a plain value, its dash entries included. Two `items`
 * maps are merged as always, and the entries go in front of the result.
 *
 * @param merge - Merges the fields into the target
 * @returns what `merge` returns, or the map with the entries
 * @internal Shared by the resolvers.
 */
export function mergeWithEntries<T extends Value | undefined>(
  target: Value | undefined,
  ext: ObjectContent,
  merge: (fields: Record<string, Value>) => T
): T {
  const items = isRecord(target) ? target['items'] : undefined;
  if (!ext.listItems || !objectFields(items) || !objectFields(ext.properties['items'])) {
    return merge(plainFields(ext));
  }
  const properties = merge(ext.properties) as Record<string, Value>;
  return plainFields({ ...ext, properties }) as T;
}

/**
 * Merge an object into a field of a skill. An object gets the fields, and a value with a text and
 * fields gets them next to its own. Nothing else has fields, and an object without fields writes
 * nothing there.
 *
 * @returns undefined when the value of the extension replaces the one of the base
 * @internal Shared by the resolvers.
 */
export function mergeSkillField(
  base: Value | undefined,
  ext: Value,
  loc: SourceLocation
): Value | undefined {
  const fields = objectFields(ext) as Record<string, Value> | undefined;
  if (base !== undefined && keepsText(base, ext)) return base;
  if (!isRecord(base) || !fields) return undefined;
  if (!isParserNode(base)) return mergeSkillFields(base, fields, loc);
  if (!isNodeOfType(base, 'MixedContent') && !isNodeOfType(base, 'ObjectContent')) {
    return Object.keys(fields).length === 0 ? deepClone(base as unknown as Value) : undefined;
  }
  const properties = mergeSkillFields(base.properties, fields, loc);
  return { ...deepClone(base), properties } as unknown as Value;
}

/**
 * Merge the fields of an object in a skill, such as `metadata` or a field of `inputs`. An object
 * replaces a text at each depth, since a text has no fields.
 *
 * @internal Shared by the resolvers.
 */
export function mergeSkillFields(
  base: Record<string, Value>,
  ext: Record<string, Value>,
  loc: SourceLocation
): Record<string, Value> {
  const isObjectOverFields = (name: string): boolean => {
    const field = Object.hasOwn(base, name) ? base[name] : undefined;
    return isRecord(field) && !listElements(field) && objectFields(ext[name]) !== undefined;
  };
  const objects = Object.keys(ext).filter(isObjectOverFields);
  // The merge takes a null in the base for no value, so the place of the field stays
  const kept = { ...base, ...Object.fromEntries(objects.map((name) => [name, null])) };
  const merged = mergeNamedFields(kept, deepClone(ext), loc);
  for (const name of objects) {
    const value = mergeSkillField(base[name], ext[name]!, loc);
    if (value !== undefined) merged[name] = value;
  }
  return merged;
}

/**
 * Merge a text with fields into a value of a skill. The fields have the rules of
 * {@link mergeSkillFields}, the same as without the text.
 *
 * @param mergeText - Merges the extension without its fields into the value
 * @internal Shared by the resolvers.
 */
export function mergeMixedIntoSkillValue(
  existing: Value | undefined,
  ext: MixedContent,
  mergeText: (ext: MixedContent) => Value
): Value {
  const properties = mergeSkillFields(authoredFields(existing) ?? {}, ext.properties, ext.loc);
  return { ...(mergeText({ ...ext, properties: {} }) as object), properties };
}

/**
 * The texts of a list property of a skill, such as `references`.
 *
 * @returns undefined when the value is no list
 * @internal Shared by the resolvers.
 */
export function skillListItems(value: unknown): string[] | undefined {
  const elements = listElements(value);
  return elements && textList(elements as Value[]);
}

/**
 * Append a list to a list property of a skill. An item with `!` in front removes the item with
 * the same path from the base, and each item stays once.
 *
 * @returns undefined when the extension has no list
 * @internal Shared by the resolvers.
 */
export function appendSkillList(
  base: Value | undefined,
  ext: Value,
  logger?: Pick<Logger, 'warn'>
): string[] | undefined {
  const items = skillListItems(ext);
  if (!items) return undefined;
  const added = items.filter((item) => !item.startsWith('!'));
  const baseItems = skillListItems(base);
  if (!baseItems) return [...new Set(added)];

  const removed = new Set(
    items.filter((item) => item.startsWith('!')).map((item) => normalizePath(item.slice(1)))
  );
  const basePaths = new Set(baseItems.map(normalizePath));
  for (const path of removed) {
    if (basePaths.has(path)) continue;
    logger?.warn(`Negation "!${path}" did not match any base entry — it may be stale.`);
  }
  const kept = baseItems.filter((item) => !removed.has(normalizePath(item)));
  return [...new Set([...kept, ...added])];
}

/**
 * Warn when an `@extend` loses the `examples` of a skill: a list and named examples cannot be
 * merged.
 *
 * @internal Shared by the resolvers.
 */
export function warnAboutLostExamples(
  base: Value | undefined,
  ext: Value,
  loc: SourceLocation,
  logger?: Pick<Logger, 'warn'>
): void {
  const list = listElements(base);
  const names = Object.keys(objectFields(base) ?? {});
  const isLost = list ? objectFields(ext) !== undefined : listElements(ext) !== undefined;
  if (!isLost || (list ?? names).length === 0) return;
  logger?.warn(
    `@extend at ${loc.file}:${loc.line} replaces the "examples" of the base skill, ` +
      `because one side is a list and the other an object. Write both as named examples to keep them.`
  );
}

/**
 * Warn like {@link warnAboutLostExamples} for an `@extend` with the path
 * `skills.<name>.examples` and an object.
 *
 * @param skills - The `@skills` block before the `@extend`
 * @param path - The path below the block
 * @internal Shared by the resolvers.
 */
export function warnAboutLostExamplesAtPath(
  skills: BlockContent,
  path: readonly string[],
  ext: BlockContent,
  logger?: Pick<Logger, 'warn'>
): void {
  const [name, property] = path;
  if (path.length !== 2 || property !== 'examples' || ext.type !== 'ObjectContent') return;
  if (skills.type !== 'ObjectContent' && skills.type !== 'MixedContent') return;
  const skill = skills.properties[name!];
  if (!isRecord(skill)) return;
  warnAboutLostExamples(skill[property], ext.properties, ext.loc, logger);
}

/**
 * The content of an `@extend` of a skill without the keys which only the resolver writes. A new
 * skill keeps `sealed` and `composedFrom`, which an author can set.
 *
 * @internal Shared by the resolvers.
 */
export function withoutResolverKeys<T extends BlockContent>(content: T): T {
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return content;
  const fields = Object.entries(content.properties).filter(([key]) => !key.startsWith('__'));
  return { ...content, properties: Object.fromEntries(fields) };
}

/**
 * `second` after `first`, as the content of a skill. A text read from a `SKILL.md` keeps its
 * location, since a later layer reads that file again.
 *
 * @internal Shared by the resolvers.
 */
export function joinSkillText(first: TextContent, second: TextContent): TextContent {
  const joined = appendText(first, second);
  if (!/(^|[\\/])SKILL\.md$/.test(first.loc?.file ?? '')) return joined;
  return { ...joined, loc: joinedLocation(first.loc, first, second) };
}

/** The content of a skill as a text, when it is a string or a text. */
function contentAsText(content: unknown, loc: SourceLocation): TextContent | undefined {
  if (isNodeOfType(content, 'TextContent')) return content;
  if (typeof content !== 'string') return undefined;
  return {
    type: 'TextContent',
    value: content,
    loc: content.includes('\n') ? reshapedLocation(content, loc) : loc,
  };
}

/** Where the block writes the content of a skill. */
function contentLocation(block: Block, name: string): SourceLocation | undefined {
  for (const entry of block.canonicalBody?.entries ?? []) {
    if (entry.type !== 'FieldEntry' || entry.name !== name) continue;
    if (entry.value.type !== 'ObjectValueNode') continue;
    return entry.value.fields.find((field) => field.name === 'content')?.value.loc;
  }
  return undefined;
}

/**
 * Append the text of `@extend skills.<name>.content` to the content of the skill. The content
 * before it may be a text, a quoted string or nothing.
 *
 * @param target - The block which the extension was applied to
 * @param merged - The content of the block after the merge
 * @returns `merged` itself for any other extension
 * @internal Shared by the resolvers.
 */
export function appendSkillContent(
  target: Block,
  merged: BlockContent,
  path: readonly string[],
  ext: ExtendBlock
): BlockContent {
  const [name, property] = path;
  const text = ext.content;
  if (path.length !== 2 || property !== 'content' || text.type !== 'TextContent') return merged;
  if (target.content.type !== 'ObjectContent' && target.content.type !== 'MixedContent') {
    return merged;
  }
  const { properties } = merged as MixedContent;
  const skill = properties[name!];
  if (!isRecord(skill)) return merged;

  const previous = target.content.properties[name!];
  const before = contentAsText(
    isRecord(previous) ? previous['content'] : undefined,
    contentLocation(target, name!) ?? text.loc
  );
  const content = before ? joinSkillText(before, text) : text;
  return {
    ...(merged as MixedContent),
    properties: { ...properties, [name!]: { ...skill, content } },
  };
}
