import { basename } from 'node:path';
import {
  appendSkillContent,
  joinReferenceFiles,
  joinSkillText,
  skillReferenceFiles,
  skillTools,
  TEXT_PARTS,
  textList,
} from '@promptscript/core';
import type {
  Block,
  BlockContent,
  ExtendBlock,
  ObjectContent,
  Program,
  TextContent,
  Value,
  ValueNode,
} from '@promptscript/core';

/**
 * The key on a skill which tells that an `@extend` or an `@override` replaced its content, so
 * the body of `SKILL.md` does not take its place. It is a key, not a symbol, so the merges of the
 * layers carry it.
 */
const REPLACED_CONTENT = '__replacedContent';

/**
 * The texts which `@extend` blocks appended to the content, kept apart so they go after the body
 * of `SKILL.md` each time it is read.
 */
const APPENDED_CONTENT = '__appendedContent';

/**
 * The tools which phases gave to a skill without tools of its own, so they go after the ones of
 * `SKILL.md`. It is null when a layer writes `allowedTools`, also with the same tools.
 */
const PHASE_TOOLS = '__phaseTools';

/** The tools of all phases, also of a skill with tools of its own. */
const COMPOSED_TOOLS = '__composedTools';

/**
 * The paths in `references` which `@extend` blocks and phases added, so they stay when the
 * `references` of `SKILL.md` take the place of the ones in the `.prs` file.
 */
const ADDED_REFERENCES = '__addedReferences';

function isRecord(value: unknown): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether an `@extend` or an `@override` replaced the content of the skill. */
export function hasReplacedContent(skill: Record<string, Value>): boolean {
  return skill[REPLACED_CONTENT] === true;
}

/** The texts which `@extend` blocks appended to the content of the skill. */
export function appendedContent(skill: Record<string, Value>): TextContent | undefined {
  return (skill[APPENDED_CONTENT] ?? undefined) as TextContent | undefined;
}

/** The body of `SKILL.md` with the appended texts of the skill after it. */
export function withAppendedContent(body: TextContent, skill: Record<string, Value>): TextContent {
  const appended = appendedContent(skill);
  return appended ? joinSkillText(body, appended) : body;
}

/** Record the paths which an `@extend` or a composition added to the `references` of the skill. */
export function recordAddedReferences(
  skill: Record<string, Value>,
  paths: readonly string[]
): Record<string, Value> {
  if (paths.length === 0) return skill;
  const added = [...new Set([...textList(skill[ADDED_REFERENCES]), ...paths])];
  return { ...skill, [ADDED_REFERENCES]: added };
}

/**
 * The fields for the `references` of a `SKILL.md` which is read for the first time, with the
 * paths of the `.prs` files and the added ones of the skill after them.
 *
 * @param file - The path of the `SKILL.md`
 * @param prs - The paths which `.prs` files write, and the file of the `@skills` block
 */
export function withAddedReferences(
  references: readonly string[],
  file: string,
  skill: Record<string, Value>,
  prs: { readonly paths: readonly string[]; readonly blockFile: string }
): Record<string, Value> {
  const known = new Set([...textList(skill[ADDED_REFERENCES]), ...prs.paths]);
  const added = textList(skill['references']).filter((path) => known.has(path));
  if (added.length === 0) return { references: [...references] };
  const own = new Map(references.map((path) => [path, [file]]));
  const files = skillReferenceFiles({ ...skill, references: added }, prs.blockFile);
  return {
    references: [...new Set([...references, ...added])],
    __referenceSources: Object.fromEntries(joinReferenceFiles(own, files)),
  };
}

/**
 * A skill which a file declares with a content or tools of its own starts over: the merge of the
 * layers takes these keys over the ones of the layer below.
 */
export function withoutContentChanges(skill: Record<string, Value>): Record<string, Value> {
  return {
    ...skill,
    ...(skill['content'] !== undefined && { [REPLACED_CONTENT]: false, [APPENDED_CONTENT]: null }),
    ...(skill['allowedTools'] !== undefined && { [PHASE_TOOLS]: null }),
  };
}

function withOwnTools(skill: Record<string, Value>): Record<string, Value> {
  return { ...skill, [PHASE_TOOLS]: null };
}

function asReplaced(skill: Record<string, Value>): Record<string, Value> {
  return { ...skill, [REPLACED_CONTENT]: true, [APPENDED_CONTENT]: null };
}

/**
 * The skills whose field the extension writes, for a path below `@skills`. `applyExtend`
 * takes only named objects above the fields of a skill.
 */
function writtenSkills(path: readonly string[], ext: ExtendBlock, field: string): string[] {
  const [name, property] = path;
  if (property !== undefined) return property === field ? [name!] : [];
  const fields = (ext.content as ObjectContent).properties;
  if (name !== undefined) return Object.hasOwn(fields, field) ? [name] : [];
  return Object.keys(fields).filter((skill) => Object.hasOwn(fields[skill] as object, field));
}

/** Change each of the skills of a `@skills` content which `names` lists. */
function changeSkills(
  content: BlockContent,
  names: readonly string[],
  change: (skill: Record<string, Value>, name: string) => Record<string, Value>
): BlockContent {
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return content;
  const skills = names.filter((name) => isRecord(content.properties[name]));
  if (skills.length === 0) return content;

  const properties = { ...content.properties };
  for (const name of skills) {
    properties[name] = change(properties[name] as Record<string, Value>, name);
  }
  return { ...content, properties };
}

/**
 * Record on the skills of a merged `@skills` block what the extension did to their content and
 * their tools: a text at the `content` path appends, anything else replaces.
 *
 * @param target - The block which the extension was applied to
 */
export function recordContentChanges(
  target: Block,
  merged: BlockContent,
  path: readonly string[],
  ext: ExtendBlock
): BlockContent {
  const names = writtenSkills(path, ext, 'content');
  if (path.length !== 2 || ext.content.type !== 'TextContent') {
    const withTools = writtenSkills(path, ext, 'allowedTools');
    return changeSkills(changeSkills(merged, names, asReplaced), withTools, withOwnTools);
  }

  const text = ext.content;
  return changeSkills(appendSkillContent(target, merged, path, ext), names, (skill, name) => {
    const previous = (target.content as ObjectContent).properties[name];
    const before = isRecord(previous) ? previous : {};
    if (hasReplacedContent(before)) return asReplaced(skill);
    const appended = appendedContent(before);
    return {
      ...skill,
      [REPLACED_CONTENT]: false,
      [APPENDED_CONTENT]: appended ? joinSkillText(appended, text) : text,
    };
  });
}

/** The tools of all phases of a skill. */
export function composedToolNames(skill: Record<string, Value>): string[] {
  return textList(skill[COMPOSED_TOOLS]);
}

/** The skill with the given tools as the ones of its phases, or without when it has its own. */
export function withPhaseTools(
  skill: Record<string, Value>,
  tools: readonly string[] | undefined
): Record<string, Value> {
  return { ...skill, [PHASE_TOOLS]: tools ? [...tools] : null };
}

/** The tools of the phases, or undefined when the skill has tools of its own. */
export function phaseTools(skill: Record<string, Value>): string[] | undefined {
  return Array.isArray(skill[PHASE_TOOLS]) ? textList(skill[PHASE_TOOLS]) : undefined;
}

/**
 * The composed content of a skill, placed in the `SKILL.md` which its own text comes from. The
 * composition places it in the file with the inline `@use`, but a later layer reads the body of
 * that `SKILL.md` again, with the parameters which it gives.
 */
function placedInSkillFile(
  own: TextContent | undefined,
  composed: Record<string, Value>
): Record<string, Value> {
  if (!own?.loc || basename(own.loc.file) !== 'SKILL.md') return composed;
  const content = composed['content'] as TextContent;
  const loc = { ...own.loc, [TEXT_PARTS]: content.loc[TEXT_PARTS] };
  return { ...composed, content: { ...content, loc } };
}

/**
 * Record what a composition added to a skill, so the phases go after the body and the tools of
 * `SKILL.md`, and their paths after its `references`.
 *
 * @param skill - The skill before the composition
 * @param phases - The text, the paths and the tools of the phases
 */
export function recordPhases(
  skill: Record<string, Value>,
  composed: Record<string, Value>,
  phases: {
    readonly content: TextContent;
    readonly references: readonly string[];
    readonly tools: readonly string[];
  }
): Record<string, Value> {
  const tools = skillTools(skill['allowedTools']) ? phaseTools(skill) : [];
  const result = {
    ...recordAddedReferences(composed, phases.references),
    [PHASE_TOOLS]: tools ? [...new Set([...tools, ...phases.tools])] : null,
    [COMPOSED_TOOLS]: [...new Set([...composedToolNames(skill), ...phases.tools])],
  };
  if (hasReplacedContent(skill)) return result;
  const content = skill['content'] as TextContent | undefined;
  const value = content?.value ?? '';
  const appended = appendedContent(skill);
  // A merge can bring the content of another layer without the text which was appended here
  const isCurrent = appended !== undefined && value.includes(appended.value);
  return {
    ...placedInSkillFile(content, result),
    [REPLACED_CONTENT]: false,
    [APPENDED_CONTENT]: isCurrent ? joinSkillText(appended, phases.content) : phases.content,
  };
}

/**
 * Record the skills of a `@skills` block whose content or tools an `@override` replaced.
 *
 * @param path - The path below the block, empty when the whole block was replaced
 */
export function recordOverriddenContent(blocks: Block[], path: readonly string[]): Block[] {
  const [name, property] = path;
  const isWritten = (field: string): boolean => property === undefined || property === field;
  if (!isWritten('content') && !isWritten('allowedTools')) return blocks;

  return blocks.map((block) => {
    if (block.name !== 'skills' || !('properties' in block.content)) return block;
    const skills = block.content;
    const names = name === undefined ? Object.keys(skills.properties) : [name];
    const content = changeSkills(skills, names, (skill) => {
      const replaced =
        isWritten('content') && skill['content'] !== undefined ? asReplaced(skill) : skill;
      return isWritten('allowedTools') ? withOwnTools(replaced) : replaced;
    });
    return { ...block, content };
  });
}

const isContentKey = (key: string): boolean =>
  [REPLACED_CONTENT, APPENDED_CONTENT, PHASE_TOOLS, COMPOSED_TOOLS, ADDED_REFERENCES].includes(key);

/** The node of a skill, without the content keys among its fields. */
function withoutContentFields(node: ValueNode): ValueNode {
  if (node.type !== 'ObjectValueNode') return node;
  return { ...node, fields: node.fields.filter((field) => !isContentKey(field.name)) };
}

/** The program without the content keys, which only the layers of a resolution read. */
export function withoutContentKeys(ast: Program): Program {
  const blocks = ast.blocks.map((block) => {
    if (block.name !== 'skills') return block;
    const names = Object.keys((block.content as ObjectContent).properties ?? {});
    const content = changeSkills(block.content, names, (skill) =>
      Object.fromEntries(Object.entries(skill).filter(([key]) => !isContentKey(key)))
    );
    const body = block.canonicalBody;
    if (!body) return { ...block, content };
    const entries = body.entries.map((entry) =>
      entry.type === 'FieldEntry' ? { ...entry, value: withoutContentFields(entry.value) } : entry
    );
    return { ...block, content, canonicalBody: { ...body, entries } };
  });
  return { ...ast, blocks };
}
