import { basename } from 'node:path';
import {
  appendSkillContent,
  authoredFields,
  FILE_VALUES_KEY,
  isTextContent,
  joinReferenceFiles,
  joinSkillText,
  normalizePath,
  REPLACED_TEXT_KEY,
  SEALED_BY_KEY,
  removedTools,
  sealedNames,
  sealedProperties,
  skillReferenceFiles,
  skillSeals,
  skillTools,
  TEXT_PARTS,
  textField,
  textList,
  textPartSpans,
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
/** A fragment introduced this disk skill for a metadata-only extension. */
export const IMPLICIT_SKILL_REFERENCE = '__implicitSkillReference';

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
 * The tools which phases gave to a skill without tools of its own, so they go after the ones of
 * `SKILL.md`. It is null when a layer writes `allowedTools`, also with the same tools.
 */
const PHASE_TOOLS = '__phaseTools';

/** The tools which an `@extend` removed with a `!` in front, so the ones of `SKILL.md` go too. */
const REMOVED_TOOLS = '__removedTools';

/**
 * The paths in `references` which `@extend` blocks and phases added, so they stay when the
 * `references` of `SKILL.md` take the place of the ones in the `.prs` file.
 */
const ADDED_REFERENCES = '__addedReferences';

/**
 * The paths which each file removed from the `references`, so a removal of a base does not hold for
 * the `SKILL.md` of the project which uses it.
 */
const REMOVED_REFERENCES = '__removedReferences';

/** Stands for all paths which an `@override` of the list does not have. */
const ALL_PATHS = '*';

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

/** Whether two texts are the same without the line ends and the white space around them. */
export function isSameText(left: Value | undefined, right: Value | undefined): boolean {
  const [a, b] = [left, right].map((value) => textField(value)?.replaceAll('\r\n', '\n').trim());
  return a !== undefined && a === b;
}

/**
 * What the body of a `SKILL.md` is compared with when a later layer reads the file again: the
 * contents which the skill can have `before` the file, without the appended texts, and the
 * appended texts which the body already has.
 */
interface ReplacedText {
  readonly file: string;
  readonly before: readonly string[];
  readonly appended: string;
  /** The `SKILL.md` which the skill had before the file */
  readonly replacedFile: string | null;
}

/** The content of the skill without the appended texts. */
export function textBefore(skill: Record<string, Value>): string {
  const text = textField(skill['content']) ?? '';
  const appended = appendedContent(skill)?.value ?? '';
  return (text.endsWith(appended) ? text.slice(0, text.length - appended.length) : text).trimEnd();
}

/** Whether the skill has appended texts and no other content, so a `SKILL.md` can still give it. */
export function hasOnlyAppendedContent(skill: Record<string, Value>): boolean {
  return appendedContent(skill) !== undefined && textBefore(skill) === '';
}

/** What a layer below recorded when it read this `SKILL.md` for the skill. */
function replacedText(skill: Record<string, Value>, file: string): ReplacedText | undefined {
  const content = skill['content'];
  if (!isTextContent(content) || content.loc.file !== file) return undefined;
  const record = skill[REPLACED_TEXT_KEY] as unknown as ReplacedText | undefined;
  return record?.file === file ? record : { file, before: [], appended: '', replacedFile: null };
}

/** The `SKILL.md` which the skill had before a layer below read this one. */
export function replacedSkillFile(skill: Record<string, Value>, file: string): string | null {
  return replacedText(skill, file)?.replacedFile ?? null;
}

/**
 * The start of the appended texts which the body of a `SKILL.md` already has. A body has them only
 * when it is the whole text of the skill, with or without what `source` appends.
 *
 * @param bodies - The body with and without the values of its params
 */
function appendedInBody(
  bodies: readonly string[],
  { before, appended: known }: ReplacedText,
  skill: Record<string, Value>,
  source: string
): string {
  const appended = appendedContent(skill)?.value ?? '';
  const own = ownAppendedText(skill, source);
  const inherited = appended.slice(0, appended.length - own.length);
  const isWhole = (texts: string): boolean =>
    before.some((text) => bodies.some((body) => isSameText(`${text}\n\n${texts}`, body)));
  const found = [appended, inherited].find((texts) => texts.trim() !== '' && isWhole(texts));
  return found ?? (appended.startsWith(known) ? known : '');
}

/** The text without its first `length` characters and without the parts which are in them. */
function textAfter(text: TextContent, length: number): TextContent {
  if (length === 0) return text;
  const parts = [...textPartSpans(text.loc[TEXT_PARTS] ?? [], text.value)]
    .filter(({ start }) => start >= length)
    .map(({ part }) => part);
  const value = text.value.slice(length).replace(/^(?:[ \t]*\r?\n)+/, '');
  return { ...text, value, loc: { ...text.loc, [TEXT_PARTS]: parts } };
}

/**
 * The content of a skill with a `SKILL.md`: its body with the appended texts after it. The ones
 * which the body already has are not added again.
 *
 * @param body - The body with the values of its params
 * @param written - The body as the file has it
 * @param imported - The path and the bodies of the `SKILL.md` which this one replaces
 * @param source - The file which is resolved
 */
export function withFileBody(
  { body, written }: { readonly body: TextContent; readonly written: string },
  skill: Record<string, Value>,
  imported: { readonly file: string | null; readonly bodies: readonly string[] },
  source: string
): Record<string, Value> {
  const { file } = body.loc;
  const { bodies, file: replacedFile } = imported;
  // Without a text of its own the skill has only the appended ones, so a body can be just these
  const first = {
    file,
    before: [...new Set([textBefore(skill), ...bodies])],
    appended: '',
    replacedFile,
  };
  const replaced = replacedText(skill, file) ?? first;
  const appended = appendedInBody([body.value, written], replaced, skill, source);
  const all = appendedContent(skill);
  const rest = all && textAfter(all, appended.length);
  return {
    content: rest?.value ? joinSkillText(body, rest) : body,
    [REPLACED_TEXT_KEY]: { ...replaced, before: [...replaced.before], appended },
  };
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
  const own = new Map(references.map((path) => [path, [file]]));
  const files = skillReferenceFiles({ ...skill, references: added }, prs.blockFile);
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

/** Record the paths which `file` removed from the `references` of the skill. */
export function recordRemovedReferences(
  skill: Record<string, Value>,
  paths: readonly string[],
  file: string
): Record<string, Value> {
  if (paths.length === 0) return skill;
  const files = isRecord(skill[REMOVED_REFERENCES]) ? skill[REMOVED_REFERENCES] : {};
  const removed = [...new Set([...textList(files[file]), ...paths.map(normalizePath)])];
  return { ...skill, [REMOVED_REFERENCES]: { ...files, [file]: removed } };
}

/**
 * The `references` of a skill with the ones of the `SKILL.md` of the project which only other files
 * than `reader` removed. They removed the file of an import, and this is another one.
 *
 * @param references - The paths in the `SKILL.md`
 * @param file - The path of the `SKILL.md`
 */
export function withOwnReferences(
  references: readonly string[],
  file: string,
  skill: Record<string, Value>,
  reader: string
): Record<string, Value> {
  if (!isRecord(skill[REMOVED_REFERENCES])) return {};
  const { [reader]: here, ...others } = skill[REMOVED_REFERENCES];
  const isIn = (removed: readonly string[], path: string): boolean =>
    removed.includes(ALL_PATHS) || removed.includes(normalizePath(path));
  const removedHere = textList(here);
  const removedBefore = Object.values(others).flatMap((paths) => textList(paths));
  const current = textList(skill['references']);
  const known = new Set(current.map(normalizePath));
  const back = references.filter(
    (path) =>
      !known.has(normalizePath(path)) && isIn(removedBefore, path) && !isIn(removedHere, path)
  );
  if (back.length === 0) return {};
  return {
    references: [...current, ...back],
    __referenceSources: {
      ...(skill['__referenceSources'] as Record<string, Value> | undefined),
      ...Object.fromEntries(back.map((path) => [path, file])),
    },
  };
}

/**
 * A skill which a file declares with a content or tools of its own starts over: the merge of the
 * layers takes these keys over the ones of the layer below.
 */
export function withoutContentChanges(skill: Record<string, Value>): Record<string, Value> {
  return {
    ...skill,
    ...(skill['content'] !== undefined && {
      [REPLACED_CONTENT]: false,
      [APPENDED_CONTENT]: null,
      [INHERITED_CONTENT]: null,
    }),
    ...(skill['allowedTools'] !== undefined && { [PHASE_TOOLS]: null, [REMOVED_TOOLS]: null }),
  };
}

function withOwnTools(skill: Record<string, Value>): Record<string, Value> {
  return { ...skill, [PHASE_TOOLS]: null, [REMOVED_TOOLS]: null };
}

function asReplaced(skill: Record<string, Value>): Record<string, Value> {
  return {
    ...skill,
    [REPLACED_CONTENT]: true,
    [APPENDED_CONTENT]: null,
    [INHERITED_CONTENT]: null,
  };
}

/** The skills whose body the extension writes, for a path below `@skills`. */
export function writtenSkillBodies(path: readonly string[], ext: ExtendBlock): string[] {
  const [name, property] = path;
  if (name !== undefined && property !== undefined) return property === 'content' ? [name] : [];
  if (ext.content.type !== 'ObjectContent') return [];
  const { properties: fields } = ext.content;
  if (name !== undefined) return Object.hasOwn(fields, 'content') ? [name] : [];
  return Object.keys(fields).filter((skill) =>
    Object.hasOwn(authoredFields(fields[skill]) ?? {}, 'content')
  );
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
 * The fields for the `allowedTools` which an `@extend` writes. A list with a `!` item changes the
 * tools of the skill, and any other value replaces them.
 *
 * @param skill - The skill before the `@extend`
 */
export function recordWrittenTools(
  skill: Record<string, Value>,
  written: Value
): Record<string, Value> {
  const items = textList(skillTools(written));
  const removed = removedTools(items);
  if (removed.length === 0) return { [PHASE_TOOLS]: null, [REMOVED_TOOLS]: null };
  if (hasOwnTools(skill) && !phaseTools(skill)) return {};
  const added = items.filter((item) => !item.startsWith('!'));
  const tools = [...(phaseTools(skill) ?? []), ...added].filter((tool) => !removed.includes(tool));
  const before = [...removedNames(skill), ...removed].filter((tool) => !added.includes(tool));
  return { [PHASE_TOOLS]: [...new Set(tools)], [REMOVED_TOOLS]: [...new Set(before)] };
}

/** The tools which an `@extend` removed from the ones of the skill. */
export function removedNames(skill: Record<string, Value>): string[] {
  return textList(skill[REMOVED_TOOLS]);
}

/**
 * The tools of a skill whose `SKILL.md` has the given ones: they come first, then the ones which
 * phases and an `@extend` added. Undefined when nothing changes the ones of the file.
 */
export function toolsWithFile(
  native: readonly string[] | undefined,
  skill: Record<string, Value>
): string[] | undefined {
  const added = phaseTools(skill);
  const removed = removedNames(skill);
  if (!added || (added.length === 0 && (removed.length === 0 || !native))) return undefined;
  return [...new Set([...(native ?? []).filter((tool) => !removed.includes(tool)), ...added])];
}

/**
 * Record on the skills of a merged `@skills` block what the extension did to their content: a text at the `content` path appends, anything else replaces.
 *
 * @param target - The block which the extension was applied to
 */
export function recordContentChanges(
  target: Block,
  merged: BlockContent,
  path: readonly string[],
  ext: ExtendBlock
): BlockContent {
  const names = writtenSkillBodies(path, ext);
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

/** Whether the tools of a skill are not only the ones which a skill file gave. */
function hasOwnTools(skill: Record<string, Value>): boolean {
  // A value which is no list of tools gives none, and the ones of a file are read again with it
  return skillTools(skill['allowedTools']) !== undefined && !hasToolsOfFile(skill);
}

/** Whether the tools are the ones which a skill file gave. */
function hasToolsOfFile(skill: Record<string, Value>): boolean {
  const known = skill[FILE_VALUES_KEY];
  return (
    isRecord(known) &&
    JSON.stringify(known['allowedTools']) === JSON.stringify(skill['allowedTools'])
  );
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

/** Record the tools which the phases of `file` added to the ones of the skill. */
function recordAddedTools(
  skill: Record<string, Value>,
  composed: Record<string, Value>,
  file: string
): Record<string, Value> {
  const own = skillTools(skill['allowedTools']) ?? [];
  const added = textList(composed['allowedTools']).filter((tool) => !own.includes(tool));
  if (added.length === 0) return composed;
  const files = isRecord(skill[ADDED_TOOLS]) ? skill[ADDED_TOOLS] : {};
  const tools = [...new Set([...textList(files[file]), ...added])];
  return { ...composed, [ADDED_TOOLS]: { ...files, [file]: tools } };
}

/**
 * The tools which `.prs` files write for a skill, without the ones which only phases gave.
 * Undefined when the skill has no tools of its own.
 */
export function toolsWithoutPhases(skill: Record<string, Value>): string[] | undefined {
  const tools = phaseTools(skill) ? undefined : skillTools(skill['allowedTools']);
  const files = isRecord(skill[ADDED_TOOLS]) ? Object.values(skill[ADDED_TOOLS]) : [];
  const added = new Set(files.flatMap((names) => textList(names)));
  return tools?.filter((tool) => !added.has(tool));
}

/** The seals which other files than `file` have on the skill. */
function sealsOfOthers(skill: Record<string, Value>, file: string): Value[] {
  return skillSeals(skill).flatMap((seal) => (seal.file === file ? [] : [seal.sealed]));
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
  const tools = hasOwnTools(skill) ? phaseTools(skill) : (phaseTools(skill) ?? []);
  const removed = removedNames(skill).filter((tool) => !phases.tools.includes(tool));
  const withTools = recordAddedTools(skill, composed, phases.content.loc.file);
  const result = {
    ...recordAddedReferences(withTools, phases.references),
    [PHASE_TOOLS]: tools ? [...new Set([...tools, ...phases.tools])] : null,
    [REMOVED_TOOLS]: removed,
  };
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

/**
 * Record the skills of a `@skills` block whose `references` an `@override` in `file` wrote.
 *
 * @param path - The path below the block, empty when the whole block was replaced
 */
export function recordOverriddenReferences(
  blocks: Block[],
  path: readonly string[],
  file: string
): Block[] {
  const [name, property] = path;
  if (property !== undefined && property !== 'references') return blocks;

  return blocks.map((block) => {
    if (block.name !== 'skills' || !('properties' in block.content)) return block;
    const skills = block.content.properties;
    const names = name === undefined ? Object.keys(skills) : [name];
    const written = names.filter((skill) => {
      const value = skills[skill];
      return isRecord(value) && value['references'] !== undefined;
    });
    const content = changeSkills(block.content, written, (skill) =>
      recordRemovedReferences(skill, [ALL_PATHS], file)
    );
    return { ...block, content };
  });
}

const isContentKey = (key: string): boolean =>
  [
    REPLACED_CONTENT,
    IMPLICIT_SKILL_REFERENCE,
    APPENDED_CONTENT,
    INHERITED_CONTENT,
    ADDED_REFERENCES,
    REMOVED_REFERENCES,
    ADDED_TOOLS,
    PHASE_TOOLS,
    REMOVED_TOOLS,
    LISTS_FILE,
    REPLACED_TEXT_KEY,
    SEALED_BY_KEY,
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
