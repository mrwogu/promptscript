import { withFrontmatter } from './frontmatter.js';
import { readHeader } from './rulesync-header.js';
import { targetsWithoutLimits } from './agent-limits.js';
import { isTable, tableOf, type Table } from './foreign-project.js';
import {
  isLimit,
  sharedSwitches,
  targetsWithLimits,
  targetsWithout,
  targetsWithoutModel,
} from './rulesync-switches.js';
import { targetOf, type RulesyncTools } from './rulesync-tools.js';

/** Decides which targets get a file. */
export interface FileLimits {
  /** The targets of the project which can have such a file */
  targets: readonly string[];
  /** The only targets for a file, undefined for all and empty for none */
  listFor(file: string, off: readonly string[]): string[] | undefined;
}

/** The forms of a field which a compile reads. */
type Shape = 'text' | 'list' | 'switch' | 'number' | 'texts';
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
    case 'number':
      return typeof value === 'number' ? value : undefined;
    case 'texts':
      return isTable(value) ? textsOf(value, where, notes) : undefined;
  }
}

/** Switches of a section which decide who gets the file, so they are not lost. */
const SECTION_SWITCHES = ['enabled', 'disabled', 'disable'];

/** The names of a field without a place, or of each one below it. */
function pathsOf(key: string, value: unknown): string[] {
  const names = Object.keys(tableOf(value));
  return names.length === 0 ? [key] : names.map((name) => `${key}.${name}`);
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

const GRANT = 'allowed-tools';

interface FlatOptions {
  file: string;
  /** The targets which get the file */
  readers: readonly string[];
  /** Fields which are read in another place */
  used: readonly string[];
  notes: string[];
}

/** Fields without those which are read in another place, also in the sections of the tools. */
function withoutUsed(fields: Table, used: readonly string[]): Table {
  const entries = Object.entries(without(fields, ['targets', ...used]));
  return Object.fromEntries(
    entries.map(([key, value]) => {
      if (targetOf(key) === undefined || !isTable(value)) return [key, value];
      const rest = without(value, [...SECTION_SWITCHES, ...used]);
      return [key, Object.keys(rest).length > 0 ? rest : undefined];
    })
  );
}

/**
 * Fields of the file itself. A compile writes one value for every target, so those of the Claude Code
 * section replace them only where Claude Code alone gets the file.
 */
function flatFile(
  fields: Table,
  shapes: Shapes,
  { file, readers, used, notes }: FlatOptions
): Table {
  const lost: string[] = [];
  const { claudecode, ...own } = withoutUsed(fields, used);
  const shared = pick(own, shapes, { prefix: '', file, lost, notes });
  const claude = tableOf(claudecode);
  const section = pick(claude, shapes, { prefix: 'claudecode.', file, lost, notes });
  noteLost(lost, file, notes);
  const isForOthers = readers.some((name) => name !== 'claude');
  const other = Object.keys(section).filter(
    (key) => key !== GRANT && JSON.stringify(section[key]) !== JSON.stringify(shared[key])
  );
  if (isForOthers && other.length > 0) {
    const names = other.map((key) => `claudecode.${key}`);
    notes.push(
      `${file}: ${names.join(', ')} was not taken, because ` +
        'PromptScript has one value for all targets, and other tools read the file too.'
    );
  }
  const left = [
    ...(GRANT in shared ? [GRANT] : []),
    ...(isForOthers && GRANT in section ? [`claudecode.${GRANT}`] : []),
  ];
  if (left.length > 0) {
    notes.push(
      `${file}: ${left.join(' and ')} was not taken, because PromptScript would also allow these ` +
        'tools where rulesync does not. The tools ask for them now.'
    );
  }
  return { ...without(shared, [GRANT]), ...(isForOthers ? {} : section) };
}

const COMMAND_SWITCHES = ['disable-model-invocation'];
const COMMAND_SHAPES: Shapes = {
  description: 'text',
  'argument-hint': 'text',
  'allowed-tools': 'list',
  model: 'text',
};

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
  // A command has no field which keeps the model from it
  const off = [
    ...targetsWithout(fields, limits.targets),
    ...targetsWithoutModel(fields, limits.targets),
    ...targetsWithLimits(fields, limits.targets),
  ];
  const list = limits.listFor(file, off);
  if (list?.length === 0) return undefined;
  const readers = list ?? limits.targets;
  const options = { file, readers, used: COMMAND_SWITCHES, notes };
  return withList(flatFile(fields, COMMAND_SHAPES, options), list);
}

const SKILL_SWITCHES = ['disable-model-invocation', 'user-invocable', 'policy'];
const SKILL_SHAPES: Shapes = {
  name: 'text',
  description: 'text',
  'allowed-tools': 'list',
  license: 'text',
  compatibility: 'text',
  metadata: 'texts',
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
  // Codex reads the switch for the model from a file which PromptScript does not write
  const ofCodex = targetsWithoutModel(source, limits.targets).filter((name) => name === 'codex');
  const list = limits.listFor(file, [
    ...targetsWithout(source, limits.targets),
    ...ofCodex,
    ...targetsWithLimits(source, limits.targets),
  ]);
  if (list?.length === 0) return undefined;
  const readers = list ?? limits.targets;
  const taken = flatFile(source, SKILL_SHAPES, { file, readers, used: SKILL_SWITCHES, notes });
  const fields = { ...taken, ...sharedSwitches(source, readers, file, notes) };
  return withFrontmatter(withList(fields, list), header.body);
}

/** Fields of a subagent which PromptScript can set for one target. */
const TARGET_SHAPES: Shapes = {
  tools: 'list',
  disallowedTools: 'list',
  model: 'text',
  reasoningEffort: 'text',
};
/** Other fields, which only Claude Code has in the files of rulesync. */
const CLAUDE_SHAPES: Shapes = {
  permissionMode: 'text',
  memory: 'text',
  isolation: 'text',
  skills: 'list',
  maxTurns: 'number',
  background: 'switch',
};
/** Fields which can keep an agent from something. */
const LIMIT_KEYS = [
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

/** Targets which also write a field of Claude Code, because it has one value for all targets. */
function otherWriters(key: string, { targets }: RulesyncTools): string[] {
  const writers: string[] = [];
  if (key === 'skills' && targets.includes('codex')) writers.push('codex');
  // Grok reads the agent files of Claude Code, so with both targets there is only one file
  if (targets.includes('grok') && !targets.includes('claude')) writers.push('grok');
  return writers;
}

function claudeOnly(shared: Table, tools: RulesyncTools, file: string, notes: string[]): Table {
  const leaked = Object.keys(shared)
    .map((key) => ({ key, others: otherWriters(key, tools) }))
    .filter(({ others }) => others.length > 0);
  for (const { key, others } of leaked) {
    notes.push(
      `${file}: claudecode.${key} was not taken, because PromptScript would also write it for ` +
        `${others.join(' and ')}.`
    );
  }
  return without(
    shared,
    leaked.map(({ key }) => key)
  );
}

/** Whether a target would give the agent more than its section in the file allows. */
function losesLimit(target: string, section: Table, taken: Table): boolean {
  const isLost = LIMIT_KEYS.some((key) => !(key in taken) && isLimit(section[key]));
  return isLost || targetsWithoutLimits(taken).includes(target);
}

/** PromptScript skips an agent without a description. */
function descriptionOf(name: string, fields: Table, file: string, notes: string[]): string {
  const { description } = fields;
  if (typeof description === 'string' && description.trim() !== '') return description;
  notes.push(`${file} has no description. Write one in .promptscript/agents/${name}.md.`);
  return name;
}

/** The fields of a subagent, or undefined when none of the targets can have it. */
export function agentFields(
  name: string,
  source: Table,
  tools: RulesyncTools,
  { targets: writers, listFor }: FileLimits,
  file: string,
  notes: string[]
): Table | undefined {
  const targets: Record<string, Table> = {};
  const seen = new Set<string>();
  const takenOf = new Map<string, Table>();
  const lost: string[] = [];
  let shared: Table = {};
  const sections = Object.entries(without(source, ['name', 'description', 'targets']));
  for (const [tool, value] of sections) {
    const target = isTable(value) ? targetOf(tool) : undefined;
    if (target === undefined || seen.has(target)) {
      lost.push(...pathsOf(tool, value));
      continue;
    }
    seen.add(target);
    const section = without(tableOf(value), SECTION_SWITCHES);
    const isClaude = target === 'claude';
    const shapes = isClaude ? { ...TARGET_SHAPES, ...CLAUDE_SHAPES } : TARGET_SHAPES;
    const taken = pick(section, shapes, { prefix: `${tool}.`, file, lost, notes });
    const own = without(taken, Object.keys(CLAUDE_SHAPES));
    if (isClaude) {
      shared = claudeOnly(without(taken, Object.keys(TARGET_SHAPES)), tools, file, notes);
    }
    if (Object.keys(own).length > 0) targets[target] = own;
    takenOf.set(tool, { ...own, ...shared });
  }
  noteLost(lost, file, notes);
  // Of two tools with one target only the first section is taken, but the limits of both count
  const limited = sections.flatMap(([tool, value]) => {
    const target = targetOf(tool);
    if (target === undefined || !isTable(value)) return [];
    return losesLimit(target, value, takenOf.get(tool) ?? {}) ? [target] : [];
  });
  const off = new Set([...limited, ...targetsWithout(source, writers)]);
  const list = listFor(
    file,
    writers.filter((it) => off.has(it))
  );
  if (list?.length === 0) return undefined;
  // Fields for a target which does not get the agent have no effect
  const kept = Object.entries(targets).filter(([target]) => list?.includes(target) ?? true);
  const fields = {
    name,
    description: descriptionOf(name, source, file, notes),
    ...shared,
    ...(kept.length > 0 ? { targets: Object.fromEntries(kept) } : {}),
  };
  return withList(fields, list);
}
