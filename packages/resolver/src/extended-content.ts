import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { appendText } from '@promptscript/core';
import type {
  Block,
  BlockContent,
  ExtendBlock,
  ObjectContent,
  TextContent,
  Value,
} from '@promptscript/core';

/**
 * The key on a skill which tells that an `@extend` or an `@override` wrote its content. It is a
 * key, not a symbol, so the merges of the layers carry it. Its value is the digest of the written
 * text, so a later declaration with another content is not taken for that one.
 */
const EXTENDED_CONTENT = '__extendedContent';

/**
 * The texts which `@extend` blocks appended while the text they belong after, the body of
 * `SKILL.md`, was not read yet. The digest of {@link EXTENDED_CONTENT} then ends with `+`.
 */
const APPENDED_CONTENT = '__appendedContent';

function isRecord(value: unknown): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function digest(content: Value | undefined): string {
  const text = isRecord(content) ? content['value'] : content;
  return createHash('sha256')
    .update(JSON.stringify(text ?? null))
    .digest('hex');
}

/** Whether the content of the skill is final, so the body of `SKILL.md` must not replace it. */
export function hasExtendedContent(skill: Record<string, Value>): boolean {
  return skill[EXTENDED_CONTENT] === digest(skill['content']);
}

/** The texts to append to the body of `SKILL.md`, when the skill still waits for it. */
export function appendedContent(skill: Record<string, Value>): TextContent | undefined {
  if (skill[EXTENDED_CONTENT] !== `${digest(skill['content'])}+`) return undefined;
  return skill[APPENDED_CONTENT] as unknown as TextContent;
}

/** The skill with its content marked as final. */
export function markExtendedContent(skill: Record<string, Value>): Record<string, Value> {
  const marked: Record<string, Value> = { ...skill, [EXTENDED_CONTENT]: digest(skill['content']) };
  delete marked[APPENDED_CONTENT];
  return marked;
}

/** The skill with its content marked as one which waits for the body of `SKILL.md`. */
function markAppendedContent(
  skill: Record<string, Value>,
  appended: TextContent
): Record<string, Value> {
  return {
    ...skill,
    [EXTENDED_CONTENT]: `${digest(skill['content'])}+`,
    [APPENDED_CONTENT]: appended as unknown as Value,
  };
}

/** Whether the content of a skill was read from a `SKILL.md`. */
function isFromSkillFile(content: Value | undefined): boolean {
  const loc = isRecord(content) ? content['loc'] : undefined;
  const file = isRecord(loc) ? loc['file'] : undefined;
  return typeof file === 'string' && basename(file) === 'SKILL.md';
}

/**
 * The skills whose content the extension writes, for a path below `@skills`. `applyExtend`
 * takes only named objects above the fields of a skill.
 */
function writtenSkills(path: readonly string[], ext: ExtendBlock): string[] {
  const [name, property] = path;
  if (property !== undefined) return property === 'content' ? [name!] : [];
  const fields = (ext.content as ObjectContent).properties;
  if (name !== undefined) return Object.hasOwn(fields, 'content') ? [name] : [];
  return Object.keys(fields).filter((skill) => Object.hasOwn(fields[skill] as object, 'content'));
}

/** Mark each of the skills of a `@skills` content which `names` lists. */
function markSkills(
  content: BlockContent,
  names: readonly string[],
  mark: (skill: Record<string, Value>, name: string) => Record<string, Value>
): BlockContent {
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return content;
  const skills = names.filter((name) => isRecord(content.properties[name]));
  if (skills.length === 0) return content;

  const properties = { ...content.properties };
  for (const name of skills) {
    properties[name] = mark(properties[name] as Record<string, Value>, name);
  }
  return { ...content, properties };
}

/**
 * Mark the skills of a merged `@skills` block whose content the extension wrote. A text at the
 * `content` path appends, so for a skill whose `SKILL.md` was not read yet the text waits for it.
 *
 * @param before - The content of the block which the extension was applied to
 */
export function markExtendedSkills(
  before: BlockContent,
  merged: BlockContent,
  path: readonly string[],
  ext: ExtendBlock
): BlockContent {
  const appends = path.length === 2 && ext.content.type === 'TextContent';

  return markSkills(merged, writtenSkills(path, ext), (skill, name) => {
    if (!appends) return markExtendedContent(skill);

    const previous = (before as ObjectContent).properties[name];
    const written = isRecord(previous) ? previous : {};
    if (hasExtendedContent(written) || isFromSkillFile(written['content'])) {
      return markExtendedContent(skill);
    }
    const text = ext.content as TextContent;
    return markAppendedContent(skill, appendText(appendedContent(written), text));
  });
}

/**
 * Mark the skills of a `@skills` block whose content an `@override` wrote.
 *
 * @param path - The path below the block, empty when the whole block was replaced
 */
export function markOverriddenSkills(blocks: Block[], path: readonly string[]): Block[] {
  const [name, property] = path;
  if (property !== undefined && property !== 'content') return blocks;

  return blocks.map((block) => {
    if (block.name !== 'skills') return block;
    const skills = block.content as ObjectContent;
    const names = name === undefined ? Object.keys(skills.properties) : [name];
    const written = names.filter((skill) => {
      const value = skills.properties[skill];
      return isRecord(value) && value['content'] !== undefined;
    });
    return { ...block, content: markSkills(block.content, written, markExtendedContent) };
  });
}
