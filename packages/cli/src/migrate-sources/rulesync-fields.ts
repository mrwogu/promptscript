import { withFrontmatter } from './frontmatter.js';
import { readHeader } from './rulesync-header.js';
import { targetsWithoutLimits } from './agent-limits.js';
import { isTable, tableOf, type Table } from './foreign-project.js';
import { isLimit, sharedLimits, targetsWithout, targetsWithoutFile } from './rulesync-switches.js';
import { targetOf, type SharedReaders } from './rulesync-tools.js';

/** Decides which targets get a file. */
export interface FileLimits {
  /** The targets of the project which can have such a file */
  targets: readonly string[];
  /** Those which are in a list of targets with the name of `agentsskills` */
  readers: SharedReaders;
  /** The only targets for a file, undefined for all and empty for none */
  listFor(file: string, off: readonly string[]): string[] | undefined;
}

/** The forms of a field which a compile reads. */
type Shape = 'text' | 'list' | 'switch' | 'texts';
type Shapes = Readonly<Record<string, Shape>>;

function isScalar(value: unknown): value is string | number | boolean {
  return ['string', 'number', 'boolean'].includes(typeof value);
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** A list of models is an order of preference, and only one model has a place. */
function firstModel(value: unknown[], where: string, notes: string[]): string | undefined {
  const first = value.find((item) => typeof item === 'string');
  if (first !== undefined) notes.push(`${where}: only the first model, ${first}, was taken.`);
  return first;
}

function textsOf(value: Table, where: string, notes: string[]): Table | undefined {
  const entries = Object.entries(value);
  const lost = entries.filter(([, item]) => !isScalar(item)).map(([name]) => name);
  if (lost.length > 0) {
    notes.push(`${where}: only texts have a place, so these were not taken: ${lost.join(', ')}.`);
  }
  const kept = entries.filter(([, item]) => isScalar(item));
  return Object.fromEntries(kept.map(([name, item]) => [name, String(item)]));
}

function fittingText(key: string, value: unknown, where: string, notes: string[]): unknown {
  if (key === 'model' && Array.isArray(value)) return firstModel(value, where, notes);
  if (key === 'compatibility' && isTextList(value)) return value;
  return isScalar(value) ? String(value) : undefined;
}

/** The value in a form which a compile reads, or undefined when it has none. */
function fitting(
  key: string,
  shape: Shape,
  value: unknown,
  where: string,
  notes: string[]
): unknown {
  switch (shape) {
    case 'text':
      return fittingText(key, value, where, notes);
    case 'list':
      return typeof value === 'string' || isTextList(value) ? value : undefined;
    case 'switch':
      return typeof value === 'boolean' ? value : undefined;
    case 'texts':
      return isTable(value) ? textsOf(value, where, notes) : undefined;
  }
}

/** Switches of a section which decide who gets the file, so they are not lost. */
const SECTION_SWITCHES = ['enabled', 'disabled', 'disable'];

/** The names of a field without a place, or of each one below it. */
function pathsOf(key: string, value: unknown): string[] {
  return isTable(value) ? Object.keys(value).map((name) => `${key}.${name}`) : [key];
}

/** The known fields in their forms. The others go to `lost`. */
function pick(
  fields: Table,
  shapes: Shapes,
  { prefix, file, lost, notes }: { prefix: string; file: string; lost: string[]; notes: string[] }
): Table {
  const result: Table = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    const shape = Object.hasOwn(shapes, key) ? shapes[key] : undefined;
    const taken = shape && fitting(key, shape, value, `${file}: ${prefix}${key}`, notes);
    if (taken !== undefined) result[key] = taken;
    else if (shape) lost.push(prefix + key);
    else lost.push(...pathsOf(prefix + key, value));
  }
  return result;
}

function without(fields: Table, keys: readonly string[]): Table {
  return Object.fromEntries(Object.entries(fields).filter(([key]) => !keys.includes(key)));
}

function noteLost(keys: string[], file: string, notes: string[]): void {
  if (keys.length > 0) notes.push(`${file}: these fields were not taken: ${keys.join(', ')}.`);
}

const COMMAND_SHAPES: Shapes = {
  description: 'text',
  'argument-hint': 'text',
  model: 'text',
};

const MODEL_SWITCH = 'disable-model-invocation';

/** The shared fields of a file in a form which a compile reads. The others are named. */
function sharedFields(fields: Table, shapes: Shapes, file: string, notes: string[]): Table {
  const lost: string[] = [];
  const own = Object.fromEntries(
    Object.entries(without(fields, ['targets'])).map(([key, value]) => [
      key,
      isTable(value) && targetOf(key) ? without(value, SECTION_SWITCHES) : value,
    ])
  );
  const taken = pick(own, shapes, { prefix: '', file, lost, notes });
  noteLost(lost, file, notes);
  return taken;
}

/** Whether a file has a limit for all tools which is lost. It is left out then. */
function hasLostLimit(
  fields: Table,
  file: string,
  notes: string[],
  carried: readonly string[] = []
): boolean {
  const keys = sharedLimits(fields, carried);
  if (keys.length > 0) {
    notes.push(
      `${file} was left out: PromptScript has no place for ${keys.join(', ')}, and without it the ` +
        'file would allow more than before.'
    );
  }
  return keys.length > 0;
}

/** Fields with the list of the only targets, if there is one. */
function withList(fields: Table, list: readonly string[] | undefined): Table {
  return list ? { ...fields, 'only-for': list } : fields;
}

/** The fields of a command, or undefined when none of the targets can have it. */
export function commandFields(
  fields: Table,
  limits: FileLimits,
  file: string,
  notes: string[]
): Table | undefined {
  if (hasLostLimit(fields, file, notes)) return undefined;
  // A command has no field which keeps the model from it
  const off = fields[MODEL_SWITCH] === true ? limits.targets : [];
  const list = limits.listFor(file, [...off, ...targetsWithoutFile(fields, limits.targets)]);
  if (list?.length === 0) return undefined;
  return withList(sharedFields(fields, COMMAND_SHAPES, file, notes), list);
}

const SKILL_SHAPES: Shapes = {
  name: 'text',
  description: 'text',
  license: 'text',
  compatibility: 'text',
  metadata: 'texts',
  paths: 'list',
  'disable-model-invocation': 'switch',
  'user-invocable': 'switch',
};

/** The text of a SKILL.md, or undefined when none of the targets can have the skill. */
export function skillFile(
  file: string,
  text: string,
  limits: FileLimits,
  notes: string[]
): string | undefined {
  const header = readHeader(text, file, notes);
  if (!header) return undefined;
  const source = header.fields;
  if (hasLostLimit(source, file, notes, ['paths'])) return undefined;
  // Codex reads this switch from a file which PromptScript does not write
  const ofCodex = source[MODEL_SWITCH] === true ? ['codex'] : [];
  const off = targetsWithoutFile(source, limits.targets, {
    globKey: 'paths',
    readers: limits.readers,
  });
  const list = limits.listFor(file, [...ofCodex, ...off]);
  if (list?.length === 0) return undefined;
  const fields = sharedFields(source, SKILL_SHAPES, file, notes);
  return withFrontmatter(withList(fields, list), header.body);
}

/** Fields of a subagent which PromptScript can set for one target. */
const TARGET_SHAPES: Shapes = {
  tools: 'list',
  disallowedTools: 'list',
  model: 'text',
};
/** Fields which can keep an agent from something. */
const AGENT_LIMITS = [
  'tools',
  'disallowedTools',
  'permission',
  'permissions',
  'permissionMode',
  'sandbox_mode',
  'readonly',
  'groups',
  'allowedTools',
  'disable-model-invocation',
];

/** Whether a target would give the agent more than its section in the file allows. */
function losesLimit(target: string, section: Table, taken: Table): boolean {
  const isLost = AGENT_LIMITS.some((key) => !(key in taken) && isLimit(section[key]));
  return isLost || targetsWithoutLimits(taken).includes(target);
}

/** PromptScript skips an agent without a description. */
function descriptionOf(name: string, fields: Table, file: string, notes: string[]): string {
  const { description } = fields;
  if (typeof description === 'string' && description.trim() !== '') return description;
  notes.push(`${file} has no description. Write one in .promptscript/agents/${name}.md.`);
  return name;
}

interface AgentSource {
  name: string;
  file: string;
  fields: Table;
}

/**
 * The fields of a subagent, or undefined when none of the targets can have it. Its limits stand only
 * in the sections of the tools, and PromptScript has the same fields for one target.
 */
export function agentFields(
  { name, file, fields: source }: AgentSource,
  { targets: writers, listFor }: FileLimits,
  notes: string[]
): Table | undefined {
  if (hasLostLimit(source, file, notes)) return undefined;
  const targets: Record<string, Table> = {};
  const limited: string[] = [];
  const lost: string[] = [];
  const others = Object.entries(without(source, ['name', 'description', 'targets']));
  for (const [tool, value] of others) {
    const target = isTable(value) ? targetOf(tool) : undefined;
    if (target === undefined) {
      lost.push(...pathsOf(tool, value));
      continue;
    }
    const section = without(tableOf(value), SECTION_SWITCHES);
    // Of two tools with one target only the first section is taken, but the limits of both count
    const isFirst = !Object.hasOwn(targets, target);
    const shapes = isFirst ? TARGET_SHAPES : {};
    const taken = pick(section, shapes, { prefix: `${tool}.`, file, lost, notes });
    if (losesLimit(target, section, taken)) limited.push(target);
    if (isFirst) targets[target] = taken;
  }
  noteLost(lost, file, notes);
  const open = writers.filter((target) => limited.includes(target));
  if (open.length > 0) {
    notes.push(
      `Agent ${name} was left out for ${open.join(' and ')}: PromptScript cannot write its limits ` +
        'there, so it could do more.'
    );
  }
  const list = listFor(file, [...limited, ...targetsWithout(source, writers)]);
  if (list?.length === 0) return undefined;
  // Fields for a target which does not get the agent have no effect
  const kept = Object.entries(targets).filter(
    ([target, taken]) => Object.keys(taken).length > 0 && (list?.includes(target) ?? true)
  );
  const fields = {
    name,
    description: descriptionOf(name, source, file, notes),
    ...(kept.length > 0 ? { targets: Object.fromEntries(kept) } : {}),
  };
  return withList(fields, list);
}
