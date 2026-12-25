/**
 * Two equal definitions of a skill name are one skill. The first one stays as it is, and the
 * record of each other one stays on it, so the validator reads the texts of every file.
 */
import type { Block, FieldEntry, Program, Value } from './types/index.js';
import { isPlainObject } from './utils/index.js';
import { isParserNode } from './utils/content-nodes.js';

/**
 * The key of a skill which holds its equal definitions of other files.
 *
 * @internal Used by the resolver and the validator.
 */
export const EQUAL_DEFINITIONS_KEY = '__equalDefinitions';

/**
 * An equal definition of a skill which is not part of the output.
 *
 * @internal Used by the resolver and the validator.
 */
export interface EqualSkillDefinition {
  /** File which writes it */
  file: string;
  /** Its fields */
  value: Value;
  /** Its entry, which has the places of the values */
  entry?: FieldEntry;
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
  return content?.type === 'ObjectContent' ? content.properties : undefined;
}

function recorded(skill: Record<string, Value>): EqualSkillDefinition[] {
  const value: unknown = skill[EQUAL_DEFINITIONS_KEY];
  return Array.isArray(value) ? (value as EqualSkillDefinition[]) : [];
}

/** The definitions of a skill with the ones of an equal skill of an imported program. */
function joinedDefinitions(
  target: Program,
  source: Program,
  name: string,
  skill: Record<string, Value>,
  other: Record<string, Value>
): EqualSkillDefinition[] {
  const block = source.blocks.find((candidate) => candidate.name === 'skills');
  const entry = fieldEntry(block, name);
  const value = { ...other };
  delete value[EQUAL_DEFINITIONS_KEY];
  const file = entryFile(source, 'skills', name);
  const known = new Set([entryFile(target, 'skills', name)]);
  return [
    ...recorded(skill),
    { file, value, ...(entry ? { entry } : {}) },
    ...recorded(other),
  ].filter((definition) => {
    if (known.has(definition.file)) return false;
    known.add(definition.file);
    return true;
  });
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
    const definitions = joinedDefinitions(
      target,
      source,
      name,
      skill as Record<string, Value>,
      other as Record<string, Value>
    );
    if (definitions.length === 0) continue;
    properties[name] = {
      ...(skill as Record<string, Value>),
      [EQUAL_DEFINITIONS_KEY]: definitions as unknown as Value,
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
