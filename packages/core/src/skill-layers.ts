/**
 * The records of the layers of a skill, which the policies read. Both resolvers write them.
 */
import { SKILL_REPLACE_PROPERTY_NAMES } from './block-override.js';
import type {
  Block,
  BlockContent,
  ExtendBlock,
  MixedContent,
  ObjectContent,
  Program,
  Value,
} from './types/index.js';
import { isNodeOfType, isParserNode } from './utils/content-nodes.js';
import { compareCodeUnits } from './utils/canonical-json.js';
import { textList } from './utils/text-field.js';
import { skillTools } from './utils/tool-list.js';
import { comparable, namedFiles } from './skill-definition.js';
import { isInternalSkillKey } from './skill-internal-keys.js';

/**
 * Properties where array elements are appended (deduplicated), and examples by name.
 *
 * @internal Used by the resolvers.
 */
export const SKILL_APPEND_PROPERTIES: ReadonlySet<string> = new Set([
  'references',
  'examples',
  'requires',
  'scripts',
]);

/**
 * Properties where objects are shallow-merged (extension wins per key).
 *
 * @internal Used by the resolvers.
 */
export const SKILL_MERGE_PROPERTIES: ReadonlySet<string> = new Set(['params', 'inputs', 'outputs']);

/**
 * One change of a property of a skill by an `@extend`.
 *
 * @internal Used by the resolvers.
 */
export interface SkillLayerEntry {
  property: string;
  source: string;
  strategy: string;
  action: string;
  /** Bases of the definitions the change was made to. Without them it changes every one */
  bases?: string[];
  /** The change is an argument which the line of `source` gives to a parameter */
  argument?: boolean;
  /** The change is no change for a skill which only the project defines: it is its text */
  ownText?: boolean;
}

/** Skill data with the files whose definitions a skill is: more than one after a join. */
export const DEFINITION_BASES_KEY = '__definitionBases';

/**
 * The files which define a skill: the base of each definition it was joined from, or of the
 * one it replaced. Without a record it is the file of the skill.
 *
 * @internal Used by the resolvers and the validator.
 */
export function definitionBases(skill: Record<string, unknown>): string[] {
  const recorded = skill[DEFINITION_BASES_KEY];
  const bases: unknown[] = Array.isArray(recorded) ? recorded : [];
  return [...new Set([...bases, skill['__baseSource']])].filter((file) => typeof file === 'string');
}

/**
 * How an `@extend` changes a property of a skill.
 *
 * @internal Used by the resolvers.
 */
export function skillStrategy(property: string): Pick<SkillLayerEntry, 'strategy' | 'action'> {
  if ((SKILL_REPLACE_PROPERTY_NAMES as readonly string[]).includes(property)) {
    return { strategy: 'replace', action: 'replaced' };
  }
  if (SKILL_APPEND_PROPERTIES.has(property)) return { strategy: 'append', action: 'appended' };
  if (SKILL_MERGE_PROPERTIES.has(property)) return { strategy: 'merge', action: 'merged' };
  return { strategy: 'unknown', action: 'merged' };
}

/**
 * The skill with the entries added to its trace of the `@extend` blocks.
 *
 * @internal Used by the resolvers.
 */
export function withLayerTrace(
  skill: Record<string, Value>,
  trace: readonly SkillLayerEntry[]
): Record<string, Value> {
  if (trace.length === 0) return skill;
  const existing = Array.isArray(skill['__layerTrace']) ? (skill['__layerTrace'] as unknown[]) : [];
  return { ...skill, __layerTrace: [...existing, ...trace] as unknown as Value };
}

function hasProperties(content: BlockContent): content is ObjectContent | MixedContent {
  return content.type === 'ObjectContent' || content.type === 'MixedContent';
}

/** A map of fields, or a node with properties. A text or a type name is no skill. */
function isSkill(value: Value | undefined): value is Record<string, Value> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  return !isParserNode(value) || isNodeOfType(value, 'ObjectContent');
}

/**
 * Record an `@extend` with a path into a property of a skill. A skill which the
 * `@extend` creates has no layer below, so it gets no trace.
 *
 * @param before - Content of the `@skills` block before the merge
 * @param merged - Content after the merge
 * @param path - Path below `@skills`: the skill, the property and what follows
 * @param ext - The `@extend`
 *
 * @internal Used by the resolvers.
 */
export function traceSkillProperty(
  before: BlockContent,
  merged: BlockContent,
  path: readonly string[],
  ext: ExtendBlock
): BlockContent {
  const [skillName, property] = path as [string, string];
  if (!hasProperties(before) || !hasProperties(merged)) return merged;
  const skill = merged.properties[skillName];
  if (!isSkill(skill) || !isSkill(before.properties[skillName])) return merged;
  // A text at the content path goes after the text of the skill
  const appends = property === 'content' && path.length === 2 && ext.content.type === 'TextContent';
  const how = appends ? { strategy: 'append', action: 'appended' } : skillStrategy(property);
  const traced = withLayerTrace(skill, [{ property, source: ext.loc.file, ...how }]);
  return { ...merged, properties: { ...merged.properties, [skillName]: traced } };
}

type SkillsBlock = Block & { content: ObjectContent | MixedContent };

function isSkillsBlock(block: Block): block is SkillsBlock {
  return block.name === 'skills' && hasProperties(block.content);
}

/**
 * Record the file that defines each skill, so the layer-boundary policy can
 * measure how far an @extend is from the base definition. Runs before imports
 * are merged, so it only sees this file's own skills, and it overwrites any
 * `__baseSource` written by hand so a file cannot claim another layer. A
 * hand-written `__referenceSources` is dropped, as only a resolver sets it. A
 * skill which is a text gets no such field: it has no fields, and a block merge
 * would take it for a map.
 *
 * @param ast - A parsed file
 * @param source - Its path
 * @param prepare - Changes the record of each skill
 *
 * @internal Used by the resolvers.
 */
export function stampSkillBaseSource(
  ast: Program,
  source: string,
  prepare: (skill: Record<string, Value>) => Record<string, Value> = (skill) => skill
): Program {
  let changed = false;
  const blocks = ast.blocks.map((block) => {
    if (!isSkillsBlock(block)) return block;

    changed = true;
    const properties: Record<string, Value> = {};
    for (const [name, skill] of Object.entries(block.content.properties)) {
      if (
        typeof skill !== 'object' ||
        skill === null ||
        Array.isArray(skill) ||
        isNodeOfType(skill, 'TextContent')
      ) {
        properties[name] = skill;
        continue;
      }
      const own = prepare({ ...(skill as Record<string, Value>), __baseSource: source });
      delete own['__referenceSources'];
      properties[name] = own;
    }
    return { ...block, content: { ...block.content, properties } };
  });

  return changed ? { ...ast, blocks } : ast;
}

/**
 * The values of a property, or for `references` the files which they name. A merge records
 * each file which lists a path. The lockfile check reads the first of them which exists;
 * this comparison has no file system and takes the first one.
 */
function written(skill: Record<string, Value>, key: string): string {
  const value = skill[key];
  // The order of the tools, a tool named twice and the form of the list say nothing
  if (key === 'allowedTools') {
    const tools = skillTools(value);
    return JSON.stringify(tools ? [...new Set(tools)].sort(compareCodeUnits) : null);
  }
  // Nothing is read from a path of `scripts` next to a file, so its text says what it names
  if (key === 'scripts') return JSON.stringify(textList(value));
  if (key === 'references') {
    const base = definitionBases(skill)[0] ?? '';
    return JSON.stringify(textList(value).map((path) => namedFiles(skill, base, path)[0]));
  }
  const text = value !== undefined && isNodeOfType(value, 'TextContent') ? value.value : value;
  return JSON.stringify(text ?? null, comparable);
}

/**
 * The properties which the frontmatter of the `SKILL.md` of a skill has a value for.
 *
 * @internal Used by the resolver.
 */
export type SkillFileValues = (skill: Record<string, Value>) => Record<string, Value>;

/** A skill with the values which only its `SKILL.md` has. */
function withFileValues(
  skill: Record<string, Value>,
  fileValues: SkillFileValues
): Record<string, Value> {
  const own = Object.entries(skill).filter(([, value]) => (value ?? null) !== null);
  return { ...fileValues(skill), ...Object.fromEntries(own) };
}

function traceOf(skill: Record<string, Value>): Value[] {
  const trace = skill['__layerTrace'];
  return Array.isArray(trace) ? trace : [];
}

function phaseSources(skill: Record<string, Value>): string[] {
  const phases = skill['__composedFrom'];
  return Array.isArray(phases) ? phases.map((phase) => (phase as { source: string }).source) : [];
}

/**
 * The files a change of a property comes from: the statement which replaces the value, and
 * for a skill which it brings from other files, the files which define that skill and the
 * ones which changed the property.
 */
function changeSources(
  incoming: Record<string, Value> | undefined,
  property: string,
  source: string
): string[] {
  if (!incoming) return [source];
  const changes = traceOf(incoming) as unknown as SkillLayerEntry[];
  const files = [
    ...definitionBases(incoming),
    ...phaseSources(incoming),
    ...changes.filter((entry) => entry.property === property).map((entry) => entry.source),
  ];
  return [...new Set([source, ...files])];
}

/** A skill which a later statement of another file writes again. */
function redefinedSkill(
  old: Record<string, Value>,
  now: Record<string, Value>,
  source: string,
  incoming: Record<string, Value> | undefined,
  fileValues: SkillFileValues
): Record<string, Value> {
  const [was, is] = [withFileValues(old, fileValues), withFileValues(now, fileValues)];
  const previous = definitionBases(old);
  const changed = [...new Set([...Object.keys(was), ...Object.keys(is)])].filter(
    (key) => !isInternalSkillKey(key) && written(was, key) !== written(is, key)
  );
  const lost = now['__composedFrom'] === undefined ? phaseSources(old) : [];
  // A change made to the skill before stays one of the phases which the statement loses
  const before = traceOf(old).map((entry) => {
    const { bases } = entry as unknown as SkillLayerEntry;
    return bases && lost.length > 0
      ? { ...(entry as object), bases: [...new Set([...bases, ...lost])] }
      : entry;
  });
  const known = new Set(traceOf(old).map((entry) => JSON.stringify(entry)));
  const trace = [
    ...before,
    ...traceOf(now).filter((entry) => !known.has(JSON.stringify(entry))),
    ...changed.flatMap((property) =>
      changeSources(incoming, property, source).map((file) => ({
        property,
        source: file,
        strategy: 'replace',
        action: is[property] === undefined ? 'negated' : 'replaced',
        bases: [...new Set([...previous, ...lost])],
      }))
    ),
  ];
  return {
    ...now,
    ...(trace.length > 0 && { __layerTrace: trace }),
    [DEFINITION_BASES_KEY]: [...new Set([...previous, ...definitionBases(now), ...lost])],
  };
}

/**
 * Record on each skill which a statement writes again the change of each property and the
 * files which defined the skill before, so a policy still checks it. An equal value is no
 * change. A change is judged by every file which gives the value, and by the file whose
 * statement replaces it.
 *
 * @param before - Blocks before the statement
 * @param after - Blocks after it
 * @param source - File of the statement
 * @param incoming - Blocks which the statement brings from other files
 * @param fileValues - Reads the properties of a skill from its `SKILL.md`
 *
 * @internal Used by the resolvers.
 */
export function recordRedefinedSkills(
  before: Block[],
  after: Block[],
  source: string,
  incoming: Block[] = [],
  fileValues: SkillFileValues = () => ({})
): Block[] {
  const previous = before.find(isSkillsBlock)?.content.properties;
  if (!previous) return after;
  const brought = incoming.find(isSkillsBlock)?.content.properties ?? {};
  const own = (skills: Record<string, Value>, name: string): Value | undefined =>
    Object.hasOwn(skills, name) ? skills[name] : undefined;
  return after.map((block) => {
    if (!isSkillsBlock(block)) return block;
    const properties = Object.fromEntries(
      Object.entries(block.content.properties).map(([name, now]): [string, Value] => {
        const old = own(previous, name);
        if (old === now || !isSkill(old) || !isSkill(now)) return [name, now];
        const passed = own(brought, name);
        const brings = isSkill(passed) ? passed : undefined;
        return [name, redefinedSkill(old, now, source, brings, fileValues)];
      })
    );
    return { ...block, content: { ...block.content, properties } };
  });
}
