/**
 * Two equal definitions of a skill name are one skill. The first one stays as it is, and the
 * skill keeps the places of the other ones: their texts are the same, only their files are new.
 */
import type { Block, FieldEntry, Program, SourceLocation, Value } from './types/index.js';
import { SEALED_BY_KEY, skillSeals, type SkillSeal } from './skill-seals.js';
import { isPlainObject } from './utils/index.js';
import { isParserNode } from './utils/content-nodes.js';
import { DEFINITION_BASES_KEY, definitionBases, type SkillLayerEntry } from './skill-layers.js';

/**
 * Skill data with the places of the equal definitions of the skill.
 *
 * @internal Used by the resolver and the validator.
 */
export const EQUAL_DEFINITIONS_KEY = '__equalDefinitions';

/**
 * A definition of a skill, or of a phase of it, and the other places which define the same.
 *
 * @internal Used by the resolver and the validator.
 */
export interface EqualSkillCopies {
  /** Files which hold the texts of the definition that is part of the output */
  files: string[];
  /** Places of the equal definitions, each of another file */
  places: SourceLocation[];
}

/**
 * The file which writes an entry of a block. A block which is composed of several files has
 * the place of one of them.
 *
 * @internal Used by the resolver for @use imports.
 */
export function entryFile(program: Program, blockName: string, name: string): string {
  const block = program.blocks.find((candidate) => candidate.name === blockName);
  // The caller names an entry of the block, so the program has the block
  return (fieldEntry(block, name) ?? block!).loc.file;
}

function fieldEntry(block: Block | undefined, name: string): FieldEntry | undefined {
  return [...(block?.canonicalBody?.entries ?? [])]
    .reverse()
    .find(
      (candidate): candidate is FieldEntry =>
        candidate.type === 'FieldEntry' && candidate.name === name
    );
}

function skillFields(program: Program): Record<string, Value> | undefined {
  const content = program.blocks.find((block) => block.name === 'skills')?.content;
  return content && 'properties' in content ? content.properties : undefined;
}

/**
 * The equal definitions which a skill keeps.
 *
 * @param skill - A skill of a `@skills` block
 *
 * @internal Used by the resolver and the validator.
 */
export function equalCopies(skill: Value | undefined): EqualSkillCopies[] {
  const value: unknown = isPlainObject(skill) ? skill[EQUAL_DEFINITIONS_KEY] : undefined;
  return Array.isArray(value) ? (value as EqualSkillCopies[]) : [];
}

/**
 * Add the first place of each file of a value or a canonical node, with the places which a
 * joined text keeps under a symbol.
 */
function addPlaces(value: unknown, places: Map<string, SourceLocation>): void {
  if (typeof value !== 'object' || value === null) return;
  const { file, line, column, offset } = value as Partial<SourceLocation>;
  if (typeof file === 'string' && typeof line === 'number' && !places.has(file)) {
    // A place may have no offset, and a skill value holds no `undefined`
    const at = { file, line, column: column ?? 1 };
    places.set(file, offset === undefined ? at : { ...at, offset });
  }
  for (const key of Reflect.ownKeys(value)) {
    addPlaces((value as Record<PropertyKey, unknown>)[key], places);
  }
}

/**
 * A place in each file which holds a part of the definition of a skill, the one of its entry
 * first. A definition can be made up of several files, such as one with `@inherit`.
 */
function definitionPlaces(
  program: Program,
  name: string,
  skill: Record<string, Value>
): SourceLocation[] {
  const block = program.blocks.find((candidate) => candidate.name === 'skills')!;
  const places = new Map<string, SourceLocation>();
  addPlaces((fieldEntry(block, name) ?? block).loc, places);
  addPlaces(skill['content'], places);
  for (const entry of block.canonicalBody?.entries ?? []) {
    if (entry.type === 'FieldEntry' && entry.name === name) addPlaces(entry, places);
  }
  const base = skill['__baseSource'];
  if (typeof base === 'string') addPlaces({ file: base, line: 1, column: 1, offset: 0 }, places);
  return [...places.values()];
}

/** The places of records, each file once and none of the files which are left out. */
function placesOfOtherFiles(
  places: readonly SourceLocation[],
  leftOut: readonly string[]
): SourceLocation[] {
  const known = new Set(leftOut);
  // A skill folder is named where its `SKILL.md` is, which is the place to report
  const isFolder = ({ file }: SourceLocation): boolean =>
    places.some((other) =>
      other.file.replaceAll('\\', '/').startsWith(`${file.replaceAll('\\', '/')}/`)
    );
  return places.filter((place) => {
    if (known.has(place.file) || isFolder(place)) return false;
    known.add(place.file);
    return true;
  });
}

/** The records with one for each set of files. */
function joinedByFiles(records: readonly EqualSkillCopies[]): EqualSkillCopies[] {
  const joined = new Map<string, EqualSkillCopies>();
  for (const { files, places } of records) {
    const key = JSON.stringify([...files].sort((a, b) => a.localeCompare(b)));
    const all = [...(joined.get(key)?.places ?? []), ...places];
    joined.set(key, { files, places: placesOfOtherFiles(all, []) });
  }
  return [...joined.values()];
}

/** The copies of a skill with the ones of an equal skill of an imported program. */
function joinedCopies(
  target: Program,
  source: Program,
  name: string,
  skill: Record<string, Value>,
  other: Record<string, Value>
): EqualSkillCopies[] {
  const kept = definitionPlaces(target, name, skill).map(({ file }) => file);
  const added = definitionPlaces(source, name, other);
  const defined = new Set([...kept, ...added.map(({ file }) => file)]);
  const records = [...equalCopies(skill), ...equalCopies(other)];
  const isOfSkill = ({ files }: EqualSkillCopies): boolean =>
    files.some((file) => defined.has(file));
  const placesIn = (copies: EqualSkillCopies[]): SourceLocation[] =>
    copies.filter(isOfSkill).flatMap((record) => record.places);
  const places = placesOfOtherFiles(
    [...placesIn(equalCopies(skill)), ...added, ...placesIn(equalCopies(other))],
    kept
  );
  const rest = joinedByFiles(records.filter((copies) => !isOfSkill(copies)));
  return places.length > 0 ? [{ files: kept, places }, ...rest] : rest;
}

/** The history of a skill, with the definitions which each change was made to. */
function historyOf(skill: Record<string, Value>): SkillLayerEntry[] {
  const trace = skill['__layerTrace'];
  if (!Array.isArray(trace)) return [];
  const bases = definitionBases(skill);
  return (trace as unknown as SkillLayerEntry[]).map((entry) => ({
    ...entry,
    bases: entry.bases ?? bases,
  }));
}

function sameChange({ bases: _, ...entry }: SkillLayerEntry): string {
  return JSON.stringify(entry);
}

/**
 * The histories of `@extend` of two equal skills, so a policy checks each change of each one
 * against the definitions it was made to.
 */
function joinedTraces(
  skill: Record<string, Value>,
  other: Record<string, Value>
): Value[] | undefined {
  // Each history stays whole: an entry can repeat in one, and only the other side's ones are new
  const kept = historyOf(skill);
  const known = new Map(kept.map((entry) => [sameChange(entry), entry]));
  const added: SkillLayerEntry[] = [];
  for (const entry of historyOf(other)) {
    const same = known.get(sameChange(entry));
    if (same) same.bases = [...new Set([...same.bases!, ...entry.bases!])];
    else added.push(entry);
  }
  const joined = [...kept, ...added];
  return joined.length > 0 ? (joined as unknown as Value[]) : undefined;
}

/** The files which seal two equal skills, so a change is checked against the seals of both. */
function joinedSeals(
  skill: Record<string, Value>,
  other: Record<string, Value>
): SkillSeal[] | undefined {
  const own = skillSeals(skill);
  const known = new Set(own.map((seal) => JSON.stringify(seal)));
  const added = skillSeals(other).filter((seal) => !known.has(JSON.stringify(seal)));
  return added.length > 0 ? [...own, ...added] : undefined;
}

/**
 * Take from an imported program the skills which the target already has. The caller has
 * checked that two skills of one name are equal.
 *
 * @param target - The program which imports
 * @param source - The imported program
 * @param merged - The imported program as it is merged, with the same skills
 *
 * @internal Used by the resolver for @use imports.
 */
export function withoutEqualSkills(
  target: Program,
  source: Program,
  merged: Program
): { target: Program; source: Program } {
  const targetSkills = skillFields(target);
  const sourceSkills = skillFields(source);
  const names = new Set(
    Object.keys(sourceSkills ?? {}).filter((name) => Object.hasOwn(targetSkills ?? {}, name))
  );
  if (!targetSkills || !sourceSkills || names.size === 0) return { target, source: merged };

  const properties = { ...targetSkills };
  for (const name of names) {
    const skill = targetSkills[name];
    const other = sourceSkills[name];
    if (!isPlainObject(skill) || !isPlainObject(other) || isParserNode(skill)) continue;
    const copies = joinedCopies(target, source, name, skill, other);
    const traces = joinedTraces(skill, other);
    const seals = joinedSeals(skill, other);
    const bases = [...new Set([...definitionBases(skill), ...definitionBases(other)])];
    const isOneFile = bases.length === 1 && bases[0] === skill['__baseSource'];
    if (copies.length === 0 && !traces && !seals && isOneFile) continue;
    properties[name] = {
      ...(skill as Record<string, Value>),
      ...(!isOneFile && { [DEFINITION_BASES_KEY]: bases }),
      ...(traces && { __layerTrace: traces }),
      ...(seals && { [SEALED_BY_KEY]: seals as unknown as Value }),
      ...(copies.length > 0 && { [EQUAL_DEFINITIONS_KEY]: copies as unknown as Value }),
    };
  }

  return {
    target: withSkills(target, (block) => ({
      ...block,
      content: { ...block.content, properties } as Block['content'],
    })),
    source: withSkills(merged, (block) => ({
      ...block,
      content: {
        ...block.content,
        properties: Object.fromEntries(
          Object.entries(skillFields(merged)!).filter(([name]) => !names.has(name))
        ),
      } as Block['content'],
      ...(block.canonicalBody
        ? {
            canonicalBody: {
              ...block.canonicalBody,
              entries: block.canonicalBody.entries.filter(
                (entry) => entry.type !== 'FieldEntry' || !names.has(entry.name)
              ),
            },
          }
        : {}),
    })),
  };
}

function withSkills(program: Program, change: (block: Block) => Block): Program {
  return {
    ...program,
    blocks: program.blocks.map((block) => (block.name === 'skills' ? change(block) : block)),
  };
}
