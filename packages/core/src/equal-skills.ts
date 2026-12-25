/**
 * Two equal definitions of a skill name are one skill. The first one stays as it is, and each
 * other one leaves a small record on it: its file, its texts and their places.
 */
import type {
  Block,
  FieldEntry,
  Program,
  SourceLocation,
  Value,
  ValueNode,
} from './types/index.js';
import { isInternalSkillKey } from './skill-internal-keys.js';
import { isPlainObject, isTextContent } from './utils/index.js';
import { isParserNode } from './utils/content-nodes.js';

/**
 * The key of a skill which holds its equal definitions of other files.
 *
 * @internal Used by the resolver and the validator.
 */
export const EQUAL_DEFINITIONS_KEY = '__equalDefinitions';

/**
 * A text of a skill and its place.
 *
 * @internal Used by the resolver and the validator.
 */
export interface SkillText {
  text: string;
  loc: SourceLocation;
}

/**
 * An equal definition of a skill which is not part of the output.
 *
 * @internal Used by the resolver and the validator.
 */
export interface EqualSkillDefinition {
  /** File which writes it */
  file: string;
  /** Its texts */
  texts: SkillText[];
}

/** The fields of a definition which hold no text of its own. */
function isUnread(key: string): boolean {
  return key === 'resources' || (isInternalSkillKey(key) && key !== '__rawFrontmatter');
}

/** The places of the fields or items of a canonical node, by name or position. */
function childNodes(
  node: ValueNode | undefined
): Map<string, { value: ValueNode; loc: SourceLocation }> {
  if (node?.type === 'ObjectValueNode') {
    return new Map(node.fields.map((field) => [field.name, field]));
  }
  const elements = node?.type === 'ArrayValueNode' ? node.elements : [];
  return new Map(elements.map((element, index) => [String(index), element]));
}

/**
 * The texts of a skill, each with its place, or with `loc` when its place is not known. A skill
 * resource is no text of a definition.
 *
 * @param skill - A skill of a `@skills` block
 * @param loc - Place of the skill
 * @param node - Canonical node of the skill, which has the places of its values
 *
 * @internal Used by the resolver and the validator.
 */
export function skillTexts(skill: Value, loc: SourceLocation, node?: ValueNode): SkillText[] {
  if (typeof skill === 'string') return [{ text: skill, loc }];
  if (isTextContent(skill)) return [{ text: skill.value, loc: skill.loc }];
  if (skill === null || typeof skill !== 'object') return [];
  const nodes = childNodes(node);
  return Object.entries(skill).flatMap(([key, value]) => {
    if (isUnread(key) || (key === 'loc' && isParserNode(skill))) return [];
    const child = nodes.get(key);
    return skillTexts(value as Value, child?.loc ?? loc, child?.value);
  });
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

/**
 * The records of a skill. Each one is kept as a string, so no step of a resolver copies or
 * compares its parts.
 *
 * @param skill - A skill of a `@skills` block
 *
 * @internal Used by the resolver and the validator.
 */
export function equalDefinitions(skill: Value | undefined): EqualSkillDefinition[] {
  const value: unknown = isPlainObject(skill) ? skill[EQUAL_DEFINITIONS_KEY] : undefined;
  return Array.isArray(value)
    ? (value as string[]).map((record) => JSON.parse(record) as EqualSkillDefinition)
    : [];
}

/** The definitions of a skill with the ones of an equal skill of an imported program. */
function joinedDefinitions(
  target: Program,
  source: Program,
  name: string,
  skill: Record<string, Value>,
  other: Record<string, Value>
): EqualSkillDefinition[] {
  const block = source.blocks.find((candidate) => candidate.name === 'skills')!;
  const entry = fieldEntry(block, name);
  const file = entryFile(source, 'skills', name);
  const known = new Set([entryFile(target, 'skills', name)]);
  const own = { file, texts: skillTexts(other, (entry ?? block).loc, entry?.value) };
  return [...equalDefinitions(skill), own, ...equalDefinitions(other)].filter((definition) => {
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
    const definitions = joinedDefinitions(target, source, name, skill, other);
    if (definitions.length === 0) continue;
    properties[name] = {
      ...(skill as Record<string, Value>),
      [EQUAL_DEFINITIONS_KEY]: definitions.map((definition) => JSON.stringify(definition)),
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
