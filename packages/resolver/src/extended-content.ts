import { createHash } from 'node:crypto';
import type { BlockContent, ExtendBlock, Value } from '@promptscript/core';

/**
 * The key on a skill which tells that an `@extend` wrote its content. It is a key, not a symbol,
 * so the merges of the layers carry it. Its value is the digest of the written text, so a later
 * declaration with another content is not taken for the one of the `@extend`.
 */
const EXTENDED_CONTENT = '__extendedContent';

function isRecord(value: unknown): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function digest(content: Value | undefined): string {
  const text = isRecord(content) ? content['value'] : content;
  return createHash('sha256')
    .update(JSON.stringify(text) ?? '')
    .digest('hex');
}

/** Whether an `@extend` wrote the content the skill has now, not a declaration of it. */
export function hasExtendedContent(skill: Record<string, Value>): boolean {
  return skill[EXTENDED_CONTENT] === digest(skill['content']);
}

/** The skill with its content marked as one which an `@extend` wrote. */
export function markExtendedContent(skill: Record<string, Value>): Record<string, Value> {
  return { ...skill, [EXTENDED_CONTENT]: digest(skill['content']) };
}

/** The skills whose content the extension writes, for a path below `@skills`. */
function writtenSkills(path: readonly string[], ext: ExtendBlock): string[] {
  const [name, property] = path;
  if (property !== undefined) return property === 'content' ? [name!] : [];
  if (ext.content.type !== 'ObjectContent') return [];
  const fields = ext.content.properties;
  if (name !== undefined) return Object.hasOwn(fields, 'content') ? [name] : [];
  return Object.entries(fields)
    .filter(([, value]) => {
      if (!isRecord(value)) return false;
      const own = value['type'] === 'ObjectContent' ? value['properties'] : value;
      return isRecord(own) && Object.hasOwn(own, 'content');
    })
    .map(([skill]) => skill);
}

/** Mark the skills of a merged `@skills` block whose content the extension wrote. */
export function markExtendedSkills(
  content: BlockContent,
  path: readonly string[],
  ext: ExtendBlock
): BlockContent {
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return content;
  const names = writtenSkills(path, ext);
  if (names.length === 0) return content;

  const properties = { ...content.properties };
  for (const name of names) {
    const skill = properties[name];
    if (isRecord(skill)) properties[name] = markExtendedContent(skill);
  }
  return { ...content, properties };
}
