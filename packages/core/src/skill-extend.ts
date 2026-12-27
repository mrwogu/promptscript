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
import { isFilledMap, listElements, objectFields } from './utils/items-list.js';
import {
  deepClone,
  itemsPartFor,
  itemsPartIndex,
  keepsText,
  mergeNamedFields,
  uniqueConcat,
} from './utils/merge.js';
import { appendText, joinedLocation, reshapedLocation } from './utils/source-location.js';
import { textList } from './utils/text-field.js';
import { skillTools } from './utils/tool-list.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
 * Merge the object of an `@extend` into a plain value, its dash entries included. An `items`
 * map or text is merged as without the entries, and they go in front of the result.
 *
 * @param merge - Merges the fields into the target
 * @returns what `merge` returns, with the entries in `items`
 * @internal Shared by the resolvers.
 */
export function mergeWithEntries<T extends Value | undefined>(
  target: Value | undefined,
  ext: ObjectContent,
  merge: (fields: Record<string, Value>) => T
): T {
  const items = isRecord(target) ? target['items'] : undefined;
  const written = ext.properties['items'];
  // Entries alone go in front of a map which is there
  if (ext.listItems && written === undefined && isFilledMap(items)) {
    const fields = merge(ext.properties) as Record<string, Value>;
    return { ...fields, items: [...uniqueConcat([], ext.listItems), items] } as unknown as T;
  }
  const isBeside = ext.listItems && written !== undefined && !Array.isArray(written);
  // Over a list the entries are appended, unless the list has an element which takes `written`
  const isInPlace = Array.isArray(items) ? itemsPartFor(items, written) >= 0 : items !== undefined;
  if (!isBeside) return merge(plainFields(ext));
  // Equal entries next to a map are one, also when the target has no `items` to take it
  if (!isInPlace) {
    return merge(plainFields({ ...ext, listItems: uniqueConcat([], ext.listItems!) }));
  }
  const properties = merge(ext.properties) as Record<string, Value>;
  const merged = properties['items'];
  const part = itemsPartIndex(merged);
  if (part < 0) {
    const once = uniqueConcat([], ext.listItems!);
    return plainFields({ ...ext, listItems: once, properties }) as T;
  }
  const list = merged as Value[];
  const before = list.slice(0, part);
  const entries = uniqueConcat(before, ext.listItems!);
  return { ...properties, items: [...entries, list[part]!] } as unknown as T;
}

/** The list with the result of `write` in place of one element. */
function writeElement(list: Value[], index: number, write: (element: Value) => Value): Value {
  return list.map((element, at) => (at === index ? write(element) : element));
}

/**
 * What an `@extend` with a path writes into a list `items`: a list joins it, and a map or a
 * text goes into the element which takes it.
 *
 * @param write - Merges the extension into a value
 * @returns undefined when neither applies, so the caller writes to the list itself
 * @internal Shared by the resolvers.
 */
export function mergeIntoItems(
  name: string,
  list: Value | undefined,
  ext: BlockContent,
  write: (element: Value, content: BlockContent) => Value
): Value | undefined {
  if (name !== 'items' || !Array.isArray(list)) return undefined;
  if (ext.type === 'ArrayContent') {
    const items = { items: ext.elements };
    return mergeNamedFields<Record<string, Value>>({ items: list }, items, ext.loc)['items'];
  }
  // Dash entries next to fields or a text are entries of the list, the rest is for its element
  const { listItems, ...content } = ext as ObjectContent;
  const rest = content as BlockContent;
  const written = rest.type === 'ObjectContent' ? rest.properties : rest;
  const part = itemsPartFor(list, written);
  if (part < 0) return undefined;
  const element = write(list[part]!, rest);
  // The element which takes a write is the last one
  const before = list.slice(0, part);
  return [...(listItems ? uniqueConcat(before, listItems) : before), element];
}

/**
 * A path below a list `items` goes into the element which takes a map.
 *
 * @param write - Writes at the rest of the path
 * @returns undefined when the list has no such element
 * @internal Shared by the resolvers.
 */
export function stepIntoItems(
  name: string,
  list: Value,
  write: (element: Value) => Value
): Value | undefined {
  if (name !== 'items' || !Array.isArray(list)) return undefined;
  const part = itemsPartIndex(list);
  return part < 0 ? undefined : writeElement(list, part, write);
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
 * The tools of a skill after an `@extend` whose list has an item with `!` in front. Such an item
 * removes the tool with the same name, and the other items are added.
 *
 * @returns undefined when no item has a `!`, so the list replaces the one of the skill
 * @internal Shared by the resolvers.
 */
export function changedSkillTools(base: Value | undefined, ext: Value): string[] | undefined {
  const items = textList(skillTools(ext));
  const removed = new Set(removedTools(items));
  if (removed.size === 0) return undefined;
  const kept = textList(skillTools(base)).filter((tool) => !removed.has(tool));
  return [...new Set([...kept, ...items.filter((item) => !item.startsWith('!'))])];
}

/**
 * The names of the tools which a list removes with a `!` in front.
 *
 * @internal Shared by the resolvers.
 */
export function removedTools(items: readonly string[]): string[] {
  return items.filter((item) => item.startsWith('!')).map((item) => item.slice(1).trim());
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
  // A skill or a field written twice has the value of the last one
  const entries = [...(block.canonicalBody?.entries ?? [])].reverse();
  const skill = entries.find((entry) => entry.type === 'FieldEntry' && entry.name === name);
  if (skill?.type !== 'FieldEntry' || skill.value.type !== 'ObjectValueNode') return undefined;
  const fields = [...skill.value.fields].reverse();
  return fields.find((field) => field.name === 'content')?.value.loc;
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
