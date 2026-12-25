import { basename } from 'node:path';
import {
  appendSkillContent,
  isTextContent,
  joinReferenceFiles,
  joinSkillText,
  normalizePath,
  skillReferenceFiles,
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
 * The paths in `references` which `@extend` blocks and phases added, so they stay when the
 * `references` of `SKILL.md` take the place of the ones in the `.prs` file.
 */
const ADDED_REFERENCES = '__addedReferences';

/** The tools which phases added to the ones of a skill, by the file with the inline `@use`. */
const ADDED_TOOLS = '__addedTools';

/**
 * The key on a skill with the `SKILL.md` which its `references` and `scripts` were read from. The
 * content tells this too, but an `@extend` can replace it.
 */
const LISTS_FILE = '__listsFile';

function isRecord(value: unknown): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether an `@extend` or an `@override` replaced the content of the skill. */
export function hasReplacedContent(skill: Record<string, Value>): boolean {
  return skill[REPLACED_CONTENT] === true;
}

/** Whether the lists of a skill, whose content was replaced later, are from this `SKILL.md`. */
export function hasListsOf(skill: Record<string, Value>, file: string): boolean {
  return hasReplacedContent(skill) && skill[LISTS_FILE] === file;
}

/** Record the `SKILL.md` which the lists of the skill are read from. */
export function recordListsFile(file: string): Record<string, Value> {
  return { [LISTS_FILE]: file };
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
 * added paths of the skill after them.
 *
 * @param file - The path of the `SKILL.md`
 */
export function withAddedReferences(
  references: readonly string[],
  file: string,
  skill: Record<string, Value>
): Record<string, Value> {
  const current = textList(skill['references']);
  const added = textList(skill[ADDED_REFERENCES]).filter((path) => current.includes(path));
  if (added.length === 0) return { references: [...references] };
  const own = new Map(references.map((path) => [path, [file]]));
  const files = skillReferenceFiles({ ...skill, references: added }, '');
  return {
    references: [...new Set([...references, ...added])],
    __referenceSources: Object.fromEntries(joinReferenceFiles(own, files)),
  };
}

/**
 * The fields for the `references` of a skill whose `SKILL.md` was read before. A path which a layer
 * removed and another one added again is still the file next to the `SKILL.md`.
 *
 * @param references - The paths in the `SKILL.md`
 * @param file - The path of the `SKILL.md`
 */
export function withNativeSources(
  references: readonly string[],
  file: string,
  skill: Record<string, Value>
): Record<string, Value> {
  const recorded = skill['__referenceSources'];
  if (!isRecord(recorded)) return {};
  const native = new Set(references.map(normalizePath));
  const paths = textList(skill['references']).filter(
    (path) => native.has(normalizePath(path)) && Object.hasOwn(recorded, path)
  );
  if (paths.length === 0) return {};
  const own = new Map(paths.map((path) => [path, [file]]));
  const files = skillReferenceFiles({ ...skill, references: paths }, '');
  return {
    __referenceSources: { ...recorded, ...Object.fromEntries(joinReferenceFiles(own, files)) },
  };
}

/**
 * A skill which a file declares with a content of its own starts over: the merge of the layers
 * takes these keys over the ones of the layer below.
 */
export function withoutContentChanges(skill: Record<string, Value>): Record<string, Value> {
  if (skill['content'] === undefined) return skill;
  return { ...skill, [REPLACED_CONTENT]: false, [APPENDED_CONTENT]: null };
}

function asReplaced(skill: Record<string, Value>): Record<string, Value> {
  return { ...skill, [REPLACED_CONTENT]: true, [APPENDED_CONTENT]: null };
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
 * Record on the skills of a merged `@skills` block what the extension did to their content: a
 * text at the `content` path appends, anything else replaces.
 *
 * @param target - The block which the extension was applied to
 */
export function recordContentChanges(
  target: Block,
  merged: BlockContent,
  path: readonly string[],
  ext: ExtendBlock
): BlockContent {
  const names = writtenSkills(path, ext);
  if (path.length !== 2 || ext.content.type !== 'TextContent') {
    return changeSkills(merged, names, asReplaced);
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

/** Record the tools which the phases of `file` added to the ones of the skill. */
function recordAddedTools(
  skill: Record<string, Value>,
  composed: Record<string, Value>,
  file: string
): Record<string, Value> {
  const own = textList(skill['allowedTools']);
  const added = textList(composed['allowedTools']).filter((tool) => !own.includes(tool));
  if (added.length === 0) return composed;
  const files = isRecord(skill[ADDED_TOOLS]) ? skill[ADDED_TOOLS] : {};
  const tools = [...new Set([...textList(files[file]), ...added])];
  return { ...composed, [ADDED_TOOLS]: { ...files, [file]: tools } };
}

/**
 * Forget the added tools which a parent also gives, as they are not only of the phases then.
 *
 * @param blocks - The blocks after the merge with the parent
 */
export function withoutToolsOfParent(blocks: readonly Block[], parent: readonly Block[]): Block[] {
  const given = new Map(
    parent
      .filter(({ name, content }) => name === 'skills' && 'properties' in content)
      .flatMap(({ content }) => Object.entries((content as ObjectContent).properties))
      .map(([name, skill]) => [name, isRecord(skill) ? textList(skill['allowedTools']) : []])
  );
  return blocks.map((block) => {
    if (block.name !== 'skills') return block;
    const content = changeSkills(block.content, [...given.keys()], (skill, name) => {
      const files = skill[ADDED_TOOLS];
      if (!isRecord(files)) return skill;
      const left = Object.entries(files).map(([file, tools]) => [
        file,
        textList(tools).filter((tool) => !given.get(name)!.includes(tool)),
      ]);
      return { ...skill, [ADDED_TOOLS]: Object.fromEntries(left) };
    });
    return { ...block, content };
  });
}

/**
 * The skill without the text and the tools of the phases which `file` composed into it, to compare
 * it with its `SKILL.md`. The phases of another file are a part of the skill which that file gives.
 */
export function withoutOwnPhases(
  skill: Record<string, Value>,
  file: string
): Record<string, Value> {
  const result = { ...skill };
  const content = skill['content'];
  const text = isTextContent(content) ? content.value : undefined;
  const appended = appendedContent(skill);
  if (appended?.loc.file === file && text?.endsWith(appended.value)) {
    const own = text.slice(0, -appended.value.length).trimEnd();
    if (own === '') delete result['content'];
    else result['content'] = own;
  }
  const files = skill[ADDED_TOOLS];
  const added = new Set(isRecord(files) ? textList(files[file]) : []);
  if (added.size > 0) {
    const tools = textList(skill['allowedTools']).filter((tool) => !added.has(tool));
    if (tools.length === 0) delete result['allowedTools'];
    else result['allowedTools'] = tools;
  }
  return result;
}

/**
 * Record what a composition added to a skill, so the phases go after the body of `SKILL.md` and
 * their paths after its `references`.
 *
 * @param skill - The skill before the composition
 * @param phases - The text and the paths of the phases
 */
export function recordPhases(
  skill: Record<string, Value>,
  composed: Record<string, Value>,
  phases: { readonly content: TextContent; readonly references: readonly string[] }
): Record<string, Value> {
  const withTools = recordAddedTools(skill, composed, phases.content.loc.file);
  const result = recordAddedReferences(withTools, phases.references);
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
 * Record the skills of a `@skills` block whose content an `@override` replaced.
 *
 * @param path - The path below the block, empty when the whole block was replaced
 */
export function recordOverriddenContent(blocks: Block[], path: readonly string[]): Block[] {
  const [name, property] = path;
  if (property !== undefined && property !== 'content') return blocks;

  return blocks.map((block) => {
    if (block.name !== 'skills' || !('properties' in block.content)) return block;
    const skills = block.content;
    const names = name === undefined ? Object.keys(skills.properties) : [name];
    const written = names.filter((skill) => {
      const value = skills.properties[skill];
      return isRecord(value) && value['content'] !== undefined;
    });
    return { ...block, content: changeSkills(block.content, written, asReplaced) };
  });
}

const isContentKey = (key: string): boolean =>
  [REPLACED_CONTENT, APPENDED_CONTENT, ADDED_REFERENCES, ADDED_TOOLS, LISTS_FILE].includes(key);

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
