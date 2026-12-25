import { basename } from 'node:path';
import {
  appendSkillContent,
  isTextContent,
  joinReferenceFiles,
  joinSkillText,
  sealedNames,
  sealedProperties,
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
 * The start of the appended texts which is from the files below the one with the last text. The
 * joined text has one location, so it does not tell where the texts of a parent end.
 */
const INHERITED_CONTENT = '__inheritedContent';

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

/** The key on a skill with the files which seal it, and what each of them seals. */
const SEALED_BY = '__sealedBy';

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

/** The fields for a text which its file appends to the content, after the ones of the skill. */
function withAppendedText(
  appended: TextContent | undefined,
  text: TextContent,
  skill: Record<string, Value>
): Record<string, Value> {
  const isSameFile = appended?.loc.file === text.loc.file;
  const inherited = isSameFile ? skill[INHERITED_CONTENT] : appended?.value;
  return {
    [REPLACED_CONTENT]: false,
    [APPENDED_CONTENT]: appended ? joinSkillText(appended, text) : text,
    [INHERITED_CONTENT]: inherited ?? null,
  };
}

/** The appended texts of the skill which `file` adds, without the ones of its parents. */
function ownAppendedText(skill: Record<string, Value>, file: string): string {
  const appended = appendedContent(skill);
  if (appended?.loc.file !== file) return '';
  const inherited = skill[INHERITED_CONTENT];
  return appended.value.slice(typeof inherited === 'string' ? inherited.length : 0);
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
 * A skill which a file declares with a content of its own starts over: the merge of the layers
 * takes these keys over the ones of the layer below.
 */
export function withoutContentChanges(skill: Record<string, Value>): Record<string, Value> {
  if (skill['content'] === undefined) return skill;
  return {
    ...skill,
    [REPLACED_CONTENT]: false,
    [APPENDED_CONTENT]: null,
    [INHERITED_CONTENT]: null,
  };
}

function asReplaced(skill: Record<string, Value>): Record<string, Value> {
  return {
    ...skill,
    [REPLACED_CONTENT]: true,
    [APPENDED_CONTENT]: null,
    [INHERITED_CONTENT]: null,
  };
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
    return { ...skill, ...withAppendedText(appendedContent(before), text, before) };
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

/** The seals which other files than `file` have on the skill. */
function sealsOfOthers(skill: Record<string, Value>, file: string): Value[] {
  const seals = skill[SEALED_BY];
  if (!Array.isArray(seals)) return [];
  return seals.filter(isRecord).flatMap((seal) => (seal['file'] === file ? [] : [seal['sealed']!]));
}

/** Whether one of the seals has the property. A name without a value can be any property. */
function hasSeal(seals: readonly Value[], property: string): boolean {
  return seals.some(
    (sealed) =>
      sealedProperties(sealed).has(property) ||
      sealedNames(sealed).some((name) => name.includes('{{'))
  );
}

/**
 * Record on each skill what `file` seals and the files below it do not. A merge joins these, but
 * `sealed` does not tell which file it is from. Call this after the statements of the file.
 */
export function recordSeals(ast: Program, file: string): Program {
  const blocks = ast.blocks.map((block) => {
    if (block.name !== 'skills') return block;
    const names = Object.keys((block.content as ObjectContent).properties ?? {});
    const content = changeSkills(block.content, names, (skill) => {
      const sealed = skill['sealed'];
      const seals = sealsOfOthers(skill, file);
      if (sealed === undefined || seals.includes(true)) return skill;
      const known = new Set(seals.flatMap((seal) => sealedNames(seal)));
      if (sealed !== true && sealedNames(sealed).every((name) => known.has(name))) return skill;
      const before = Array.isArray(skill[SEALED_BY]) ? skill[SEALED_BY] : [];
      return { ...skill, [SEALED_BY]: [...before, { file, sealed }] };
    });
    return content === block.content ? block : { ...block, content };
  });
  return { ...ast, blocks };
}

/** Keep who seals a skill when an `@override` replaces the whole skill. */
export function keepSeals(before: readonly Block[], after: Block[]): Block[] {
  const skillsOf = (blocks: readonly Block[]): Record<string, Value> => {
    const content = blocks.find(({ name }) => name === 'skills')?.content;
    return (content as ObjectContent | undefined)?.properties ?? {};
  };
  const skills = skillsOf(before);
  return after.map((block) => {
    if (block.name !== 'skills') return block;
    const content = changeSkills(block.content, Object.keys(skills), (skill, name) => {
      const previous = skills[name];
      const seals = isRecord(previous) ? previous[SEALED_BY] : undefined;
      return seals === undefined ? skill : { ...skill, [SEALED_BY]: seals };
    });
    return content === block.content ? block : { ...block, content };
  });
}

/**
 * The skill without the text and the tools of the phases which `file` composed into it, to compare
 * it with its `SKILL.md`. A phase of a parent is compared as part of the skill.
 * A property which another file seals stays as it is, because that file can have the same phases.
 */
export function withoutOwnPhases(
  skill: Record<string, Value>,
  file: string
): Record<string, Value> {
  const result = { ...skill };
  const seals = sealsOfOthers(skill, file);
  const content = hasSeal(seals, 'content') ? undefined : skill['content'];
  const text = isTextContent(content) ? content.value : undefined;
  const added = ownAppendedText(skill, file);
  if (added !== '' && text?.endsWith(added)) {
    const rest = text.slice(0, -added.length).trimEnd();
    if (rest === '') delete result['content'];
    else result['content'] = rest;
  }
  const files = hasSeal(seals, 'allowedTools') ? undefined : skill[ADDED_TOOLS];
  const addedTools = new Set(isRecord(files) ? textList(files[file]) : []);
  if (addedTools.size > 0) {
    const tools = textList(skill['allowedTools']).filter((tool) => !addedTools.has(tool));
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
    ...withAppendedText(isCurrent ? appended : undefined, phases.content, skill),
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
  [
    REPLACED_CONTENT,
    APPENDED_CONTENT,
    INHERITED_CONTENT,
    ADDED_REFERENCES,
    ADDED_TOOLS,
    LISTS_FILE,
    SEALED_BY,
  ].includes(key);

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
