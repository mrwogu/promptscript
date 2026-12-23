import type { Logger } from './logger.js';
import { normalizePath } from './skill-references.js';
import type { BlockContent, SourceLocation, Value } from './types/index.js';
import { deepClone, mergeNamedFields } from './utils/merge.js';
import { isSourceLocation } from './utils/source-location.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The elements of a list or of a list node of the parser. */
function listElements(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) return value;
  const isNode = isRecord(value) && value['type'] === 'ArrayContent';
  return isNode && Array.isArray(value['elements']) ? value['elements'] : undefined;
}

/** An author can write a field `type`, but only a node of the parser has a position too. */
function isNode(value: Record<string, unknown>): boolean {
  return typeof value['type'] === 'string' && isSourceLocation(value['loc']);
}

/** The fields of an object, undefined for a list, a text or another node. */
function objectFields(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value) || listElements(value)) return undefined;
  if (!isNode(value)) return value;
  const { type, properties } = value;
  return type === 'ObjectContent' && isRecord(properties) ? properties : undefined;
}

/**
 * Merge an object into a field of a skill. An object gets the fields, and a value with a text and
 * fields gets them next to its own. Nothing else has fields.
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
  if (!isRecord(base) || !fields) return undefined;
  if (!isNode(base)) return mergeSkillFields(base, fields, loc);
  // Only a value with fields has properties
  const { properties } = base;
  return isRecord(properties)
    ? { ...deepClone(base), properties: mergeSkillFields(properties, fields, loc) }
    : undefined;
}

/**
 * Merge the fields of an object in a skill, such as `metadata` or a field of `inputs`. An object
 * replaces a text, since a text has no fields.
 *
 * @internal Shared by the resolvers.
 */
export function mergeSkillFields(
  base: Record<string, Value>,
  ext: Record<string, Value>,
  loc: SourceLocation
): Record<string, Value> {
  const isOverNode = (name: string): boolean => {
    const field = Object.hasOwn(base, name) ? base[name] : undefined;
    return isRecord(field) && isNode(field) && objectFields(ext[name]) !== undefined;
  };
  const overNodes = Object.keys(ext).filter(isOverNode);
  // The merge takes a null in the base for no value, so the place of the field stays
  const kept = { ...base, ...Object.fromEntries(overNodes.map((name) => [name, null])) };
  const merged = mergeNamedFields(kept, deepClone(ext), loc);
  for (const name of overNodes) {
    const value = mergeSkillField(base[name], ext[name]!, loc);
    if (value !== undefined) merged[name] = value;
  }
  return merged;
}

/**
 * The texts of a list property of a skill, such as `references`.
 *
 * @returns undefined when the value is no list
 * @internal Shared by the resolvers.
 */
export function skillListItems(value: unknown): string[] | undefined {
  return listElements(value)?.filter((item): item is string => typeof item === 'string');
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
