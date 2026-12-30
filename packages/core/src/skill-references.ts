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
  const recorded = reference === undefined ? [] : recordedSources(skill, reference);
  if (recorded.length > 0) return recorded;
  return fileNames([(skill as Record<string, unknown>)['__baseSource'], blockFile]);
}

function recordedSources(skill: object, reference: string): string[] {
  const { __referenceSources: added } = skill as Record<string, unknown>;
  if (typeof added !== 'object' || added === null || !Object.hasOwn(added, reference)) return [];
  const recorded = (added as Record<string, unknown>)[reference];
  return fileNames(Array.isArray(recorded) ? recorded : [recorded]);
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

/**
 * The files which each path in `references` of the skill is relative to: the files which list
 * the path, so each one can have a file of its own. The file of the block counts only for a
 * skill without a file.
 *
 * @param skill - Skill properties
 * @param blockFile - File of the `@skills` block
 *
 * @internal Shared by the resolvers.
 */
export function skillReferenceFiles(
  skill: Readonly<Record<string, Value>>,
  blockFile: string
): Map<string, string[]> {
  return new Map(
    textList(skill['references']).map((path) => {
      const recorded = recordedSources(skill, path);
      if (recorded.length > 0) return [path, recorded];
      const [base] = fileNames([skill['__baseSource'], blockFile]);
      return [path, fileNames([base])];
    })
  );
}

function referenceFiles(skill: PlacedSkill | undefined): Map<string, string[]> {
  return skill ? skillReferenceFiles(skill.fields, skill.blockFile) : new Map();
}

/**
 * The files of the paths of several skills. The files of the first one come first.
 *
 * @internal
 */
export function joinReferenceFiles(
  ...all: readonly ReadonlyMap<string, string[]>[]
): Map<string, string[]> {
  const joined = new Map<string, string[]>();
  for (const [path, files] of all.flatMap((map) => [...map])) {
    joined.set(path, fileNames([...(joined.get(path) ?? []), ...files]));
  }
  return joined;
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
    return joinReferenceFiles(referenceFiles(lower), referenceFiles(upper));
  });
}

/**
 * Record the files which the reference paths of a skill are relative to after an
 * `@override`. A path which the skill had keeps its files. A new path is looked up next
 * to the `@override` first, then next to the skill which it replaces.
 *
 * @param isThere - Tells whether the path exists next to the file. The first file with one is
 *   the only one which is recorded.
 *
 * @internal Used by the resolver.
 */
export function recordOverrideReferenceSources(
  before: readonly Block[],
  after: readonly Block[],
  file: string,
  isThere: (file: string, path: string) => boolean = () => false
): Block[] {
  return withReferenceFiles(after, (name, skill) => {
    const replaced = placedSkill(before, name);
    const kept = referenceFiles(replaced);
    const paths = textList(skill.fields['references']);
    const { __baseSource: base } = replaced?.fields ?? {};
    if (skill.fields['__baseSource'] === base && paths.every((path) => kept.has(path))) {
      return undefined;
    }
    const files = fileNames([file, base, replaced?.blockFile]);
    return new Map(
      paths.map((path) => {
        const found = files.find((candidate) => isThere(candidate, path));
        return [path, kept.get(path) ?? (found ? [found] : files)];
      })
    );
  });
}

/**
 * Record the file of an `@extend` for the reference paths of the skills which it creates. The
 * `@skills` block can be of another file.
 *
 * @internal Used by the resolver.
 */
export function recordCreatedReferenceSources(before: Block, after: Block, file: string): Block {
  const [block] = withReferenceFiles([after], (name, skill) =>
    placedSkill([before], name)
      ? undefined
      : new Map(textList(skill.fields['references']).map((path) => [path, fileNames([file])]))
  );
  return block!;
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
