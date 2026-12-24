import type { Block, ObjectContent, Value } from './types/index.js';
import { isPlainObject } from './utils/index.js';
import { textList } from './utils/text-field.js';

/**
 * Files a skill's `references` paths can be relative to, best first: the file
 * that defines the skill, then the file of the `@skills` block. The block alone
 * is not enough: it can hold skills of several files, and for a skill folder
 * import it is located at the folder. A path that `@extend` added is relative
 * to the file of that `@extend` only. A skill that was merged by name or replaced
 * with `@override` records the files of each path.
 *
 * @param skill - Skill properties
 * @param blockFile - File of the `@skills` block
 * @param reference - The path that is looked up
 * @returns Source files without duplicates
 */
export function skillReferenceSources(
  skill: object,
  blockFile: string,
  reference?: string
): string[] {
  const { __baseSource: base, __referenceSources: added } = skill as Record<string, unknown>;
  if (reference !== undefined && typeof added === 'object' && added !== null) {
    const recorded: unknown = Object.hasOwn(added, reference)
      ? (added as Record<string, unknown>)[reference]
      : undefined;
    const files = fileNames(Array.isArray(recorded) ? recorded : [recorded]);
    if (files.length > 0) return files;
  }
  return fileNames([base, blockFile]);
}

function fileNames(values: readonly unknown[]): string[] {
  return [
    ...new Set(values.filter((file): file is string => typeof file === 'string' && file !== '')),
  ];
}

type SkillFields = Record<string, Value>;

interface PlacedSkill {
  readonly fields: SkillFields;
  readonly blockFile: string;
}

/** The skill of that name in the `@skills` block, with the file of the block. */
function placedSkill(blocks: readonly Block[], name: string): PlacedSkill | undefined {
  const block = blocks.find((candidate) => candidate.name === 'skills');
  const skills = block && blockProperties(block);
  const fields = skills && Object.hasOwn(skills, name) ? skills[name] : undefined;
  return isPlainObject(fields)
    ? { fields: fields as SkillFields, blockFile: block!.loc.file }
    : undefined;
}

function blockProperties(block: Block): SkillFields | undefined {
  const { content } = block;
  return content.type === 'ObjectContent' || content.type === 'MixedContent'
    ? content.properties
    : undefined;
}

/** The files of each reference path of the skill. */
function referenceFiles(skill: PlacedSkill | undefined): Map<string, string[]> {
  const paths = skill ? textList(skill.fields['references']) : [];
  return new Map(
    paths.map((path) => [path, skillReferenceSources(skill!.fields, skill!.blockFile, path)])
  );
}

/** The blocks with the files of the paths which `filesOf` gives for a skill. */
function withReferenceFiles(
  blocks: readonly Block[],
  filesOf: (name: string, skill: PlacedSkill) => ReadonlyMap<string, string[]> | undefined
): Block[] {
  return blocks.map((block) => {
    const skills = block.name === 'skills' ? blockProperties(block) : undefined;
    if (!skills) return block;
    const properties = Object.fromEntries(
      Object.entries(skills).map(([name, value]) => {
        const skill = placedSkill([block], name);
        const files = skill && filesOf(name, skill);
        if (!skill || !files?.size) return [name, value];
        return [name, { ...skill.fields, __referenceSources: Object.fromEntries(files) }];
      })
    );
    return { ...block, content: { ...block.content, properties } } as Block;
  });
}

/**
 * Keep the files which the reference paths of a skill are relative to when an inherited
 * or imported skill is merged with a local skill of the same name. A path of both is
 * looked up next to the inherited skill first.
 *
 * @internal Used by the resolver.
 */
export function keepMergedReferenceSources(
  inherited: readonly Block[],
  local: readonly Block[],
  merged: readonly Block[]
): Block[] {
  return withReferenceFiles(merged, (name) => {
    const lower = placedSkill(inherited, name);
    const upper = placedSkill(local, name);
    if (!lower || !upper) return undefined;
    const files = referenceFiles(lower);
    for (const [path, own] of referenceFiles(upper)) {
      files.set(path, fileNames([...(files.get(path) ?? []), ...own]));
    }
    return files;
  });
}

/**
 * Record the files which the reference paths of a skill are relative to after an
 * `@override`. A path which the skill had keeps its files. A new path is looked up next
 * to the `@override` first, then next to the skill which it replaces.
 *
 * @internal Used by the resolver.
 */
export function recordOverrideReferenceSources(
  before: readonly Block[],
  after: readonly Block[],
  file: string
): Block[] {
  return withReferenceFiles(after, (name, skill) => {
    const replaced = placedSkill(before, name);
    const kept = referenceFiles(replaced);
    const paths = textList(skill.fields['references']);
    const { __baseSource: base } = replaced?.fields ?? {};
    if (skill.fields['__baseSource'] === base && paths.every((path) => kept.has(path))) {
      return undefined;
    }
    return new Map(
      paths.map((path) => [path, kept.get(path) ?? fileNames([file, base, replaced?.blockFile])])
    );
  });
}

/**
 * Each path in `references` of the skills of a program, with its skill and the block of the skill.
 *
 * @internal Shared by the packages.
 */
export function listSkillReferences<T extends { readonly name: string; readonly content: object }>(
  blocks: readonly T[]
): { reference: string; skill: Record<string, Value>; block: T }[] {
  return blocks
    .filter(({ name }) => name === 'skills')
    .flatMap((block) =>
      Object.values((block.content as Partial<ObjectContent>).properties ?? {}).flatMap((value) => {
        if (typeof value !== 'object' || value === null) return [];
        const skill = value as Record<string, Value>;
        return textList(skill['references']).map((reference) => ({ reference, skill, block }));
      })
    );
}

/**
 * Normalize a path for comparison: strip leading ./, resolve ../, collapse //.
 *
 * @internal Shared by the resolvers.
 */
export function normalizePath(path: string): string {
  if (path === '') return '';
  // Strip leading ./
  let result = path.replace(/^\.\//, '');
  // Collapse duplicate slashes
  result = result.replaceAll(/\/\/+/g, '/');
  // Resolve ../ segments
  const parts = result.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === '..') {
      const last = resolved.at(-1);
      // A step above the start stays, as it names another folder. The root has no folder above
      if (last === undefined || last === '..') resolved.push(part);
      else if (last !== '') resolved.pop();
    } else if (part !== '.') {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

/**
 * Whether a key of a skill holds data of the resolver, so no `@extend` may write it: every
 * key with `__` in front, the phases of a composition and the seal of the base.
 *
 * @internal Shared by the resolvers.
 */
export function isResolverSkillKey(name: string): boolean {
  return name.startsWith('__') || name === 'composedFrom' || name === 'sealed';
}
