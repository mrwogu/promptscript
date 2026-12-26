import type { Block, BlockBody, Program, Value } from './types/index.js';
import { sealedNames } from './block-override.js';
import { isPlainObject } from './utils/index.js';

/**
 * The key of a skill with the files which seal it. Only the resolvers write it.
 *
 * @internal Shared by the resolvers.
 */
export const SEALED_BY_KEY = '__sealedBy';

/**
 * A file and what it seals, as `sealed` has it.
 *
 * @internal Shared by the resolvers.
 */
export interface SkillSeal {
  readonly file: string;
  readonly sealed: Value;
}

type SkillFields = Record<string, Value>;

/**
 * The files which seal a skill.
 *
 * @internal Shared by the resolvers.
 */
export function skillSeals(skill: Record<string, Value>): SkillSeal[] {
  const seals = skill[SEALED_BY_KEY];
  return Array.isArray(seals) ? (seals as unknown as SkillSeal[]) : [];
}

function mapSkills(
  blocks: readonly Block[],
  change: (skill: SkillFields, name: string) => SkillFields
): Block[] {
  return blocks.map((block) => {
    const { content } = block;
    if (block.name !== 'skills') return block;
    if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return block;

    let isChanged = false;
    const properties = Object.fromEntries(
      Object.entries(content.properties).map(([name, value]) => {
        if (!isPlainObject(value)) return [name, value];
        const next = change(value, name);
        isChanged ||= next !== value;
        return [name, next];
      })
    );
    return isChanged ? { ...block, content: { ...content, properties } } : block;
  });
}

function isSealedBy(seals: readonly SkillSeal[], sealed: Value): boolean {
  if (seals.some((seal) => seal.sealed === true)) return true;
  if (sealed === true) return false;
  const known = new Set(seals.flatMap((seal) => sealedNames(seal.sealed)));
  return sealedNames(sealed).every((name) => known.has(name));
}

/**
 * Record the file as the one which seals a skill, when no file below it seals the same names.
 * Call this after the statements of the file are applied.
 *
 * @internal Shared by the resolvers.
 */
export function recordSeals(ast: Program, file: string): Program {
  const blocks = mapSkills(ast.blocks, (skill) => {
    const sealed = skill['sealed'];
    const seals = skillSeals(skill);
    if (sealed === undefined || isSealedBy(seals, sealed)) return skill;
    return { ...skill, [SEALED_BY_KEY]: [...seals, { file, sealed }] as unknown as Value };
  });
  return blocks.some((block, index) => block !== ast.blocks[index]) ? { ...ast, blocks } : ast;
}

/**
 * Keep who seals a skill after an `@override` which replaces the whole skill.
 *
 * @internal Shared by the resolvers.
 */
export function keepSeals(before: readonly Block[], after: readonly Block[]): Block[] {
  const seals = new Map<string, Value>();
  mapSkills(before, (skill, name) => {
    const value = skill[SEALED_BY_KEY];
    if (value !== undefined) seals.set(name, value);
    return skill;
  });
  return mapSkills(after, (skill, name) => {
    const value = seals.get(name);
    return value === undefined || skill[SEALED_BY_KEY] !== undefined
      ? skill
      : { ...skill, [SEALED_BY_KEY]: value };
  });
}

/**
 * What the seals have together, as one value of `sealed`.
 *
 * @internal Shared by the resolvers.
 */
export function joinedSeal(seals: readonly SkillSeal[]): Value | undefined {
  if (seals.length === 0) return undefined;
  const names: Value = [...new Set(seals.flatMap(({ sealed }) => sealedNames(sealed)))];
  return seals.some(({ sealed }) => sealed === true) ? true : names;
}

/**
 * The blocks with only the seals of the files which `isForeign` selects.
 *
 * @internal Shared by the resolvers.
 */
export function withForeignSeals(
  blocks: readonly Block[],
  isForeign: (file: string) => boolean
): Block[] {
  return mapSkills(blocks, (skill) => {
    if (skill['sealed'] === undefined) return skill;
    const sealed = joinedSeal(skillSeals(skill).filter(({ file }) => isForeign(file)));
    if (sealed !== undefined) return { ...skill, sealed };
    return Object.fromEntries(Object.entries(skill).filter(([key]) => key !== 'sealed'));
  });
}

function bodyWithoutSeals(body: BlockBody): BlockBody {
  const entries = body.entries.map((entry) => {
    if (entry.type !== 'FieldEntry' || entry.value.type !== 'ObjectValueNode') return entry;
    const fields = entry.value.fields.filter(({ name }) => name !== SEALED_BY_KEY);
    return fields.length === entry.value.fields.length
      ? entry
      : { ...entry, value: { ...entry.value, fields } };
  });
  return { ...body, entries };
}

/**
 * The program without the files which seal its skills. Only an importing file needs them.
 *
 * @internal Shared by the resolvers.
 */
export function withoutSeals(ast: Program): Program {
  const blocks = mapSkills(ast.blocks, (skill) =>
    skill[SEALED_BY_KEY] === undefined
      ? skill
      : Object.fromEntries(Object.entries(skill).filter(([key]) => key !== SEALED_BY_KEY))
  ).map((block, index) =>
    block === ast.blocks[index] || !block.canonicalBody
      ? block
      : { ...block, canonicalBody: bodyWithoutSeals(block.canonicalBody) }
  );
  return blocks.some((block, index) => block !== ast.blocks[index]) ? { ...ast, blocks } : ast;
}
