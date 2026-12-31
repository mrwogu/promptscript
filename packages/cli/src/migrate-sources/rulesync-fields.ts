import { parseFrontmatter, withFrontmatter } from './frontmatter.js';
import { targetsWithoutLimits } from './agent-limits.js';
import { isTable, tableOf, type Table } from './foreign-project.js';
import { sharedSwitches, targetsWithout, targetsWithoutModel } from './rulesync-switches.js';
import { targetOf, type RulesyncTools } from './rulesync-tools.js';
import { writesKind } from './foreign-targets.js';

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
      if (key === 'model' && Array.isArray(value)) return firstModel(value, where, notes);
      if (key === 'compatibility' && isTextList(value)) return value;
      return isScalar(value) ? String(value) : undefined;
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
    if (taken === undefined) lost.push(prefix + key);
    else result[key] = taken;
  }
  return result;
}

function without(fields: Table, keys: readonly string[]): Table {
  return Object.fromEntries(Object.entries(fields).filter(([key]) => !keys.includes(key)));
}

function noteTargets({ targets }: Table, file: string, notes: string[]): void {
  if (!Array.isArray(targets) || targets.length === 0 || targets.includes('*')) return;
  notes.push(
    `${file} was only for ${targets.join(', ')}. A target which you add later gets it too.`
  );
}

function noteLost(keys: string[], file: string, notes: string[]): void {
  if (keys.length > 0) notes.push(`${file}: these fields were not taken: ${keys.join(', ')}.`);
}

/** Fields of the file itself, then those of its Claude Code section. */
function flatFile(fields: Table, shapes: Shapes, file: string, notes: string[]): Table {
  noteTargets(fields, file, notes);
  const lost: string[] = [];
  const own = without(fields, ['targets', 'claudecode']);
  const shared = pick(own, shapes, { prefix: '', file, lost, notes });
  const claude = tableOf(fields['claudecode']);
  const section = pick(claude, shapes, { prefix: 'claudecode.', file, lost, notes });
  noteLost(lost, file, notes);
  return { ...shared, ...section };
}

const COMMAND_SHAPES: Shapes = {
  description: 'text',
  'argument-hint': 'text',
  'allowed-tools': 'list',
  model: 'text',
};

/** The fields of a command, or undefined when a target would get one which it must not have. */
export function commandFields(
  fields: Table,
  tools: RulesyncTools,
  file: string,
  notes: string[]
): Table | undefined {
  const targets = tools.targets.filter((name) => writesKind('commands', name));
  // A command has no field which keeps the model from it
  const off = new Set([
    ...targetsWithout(fields, targets),
    ...targetsWithoutModel(fields, targets),
  ]);
  if (off.size === 0) return flatFile(fields, COMMAND_SHAPES, file, notes);
  notes.push(
    `${file} was left out: rulesync does not give it to ${[...off].join(', ')}, or only without a ` +
      'use by the model, and PromptScript writes a command for every target. To have it in all of ' +
      'them, copy it to .promptscript/commands.'
  );
  return undefined;
}

const SKILL_SWITCHES = ['disable-model-invocation', 'user-invocable'];
const SKILL_SHAPES: Shapes = {
  name: 'text',
  description: 'text',
  'allowed-tools': 'list',
  'disable-model-invocation': 'switch',
  'user-invocable': 'switch',
  license: 'text',
  compatibility: 'text',
  metadata: 'texts',
};

/** The targets which must not have a skill, or cannot keep the model from it. */
export function skillLimits(fields: Table, tools: RulesyncTools): string[] {
  const targets = tools.targets.filter((name) => writesKind('skills', name));
  // Codex reads this switch from a file which PromptScript does not write
  const lost = targetsWithoutModel(fields, targets).filter((name) => name === 'codex');
  return [...new Set([...targetsWithout(fields, targets), ...lost])];
}

export function skillFile(
  file: string,
  text: string,
  tools: RulesyncTools,
  notes: string[]
): string {
  const header = parseFrontmatter(text);
  if (!header) return text;
  const taken = flatFile(header.fields, SKILL_SHAPES, file, notes);
  const limited = skillLimits(header.fields, tools);
  const targets = tools.targets.filter(
    (name) => writesKind('skills', name) && !limited.includes(name)
  );
  const switches = sharedSwitches(header.fields, targets, file, notes);
  const fields = { ...without(taken, SKILL_SWITCHES), ...switches };
  return withFrontmatter(fields, text.slice(header.bodyStart));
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

function isLimit(value: unknown): boolean {
  if (isTable(value)) return Object.values(value).some((item) => item !== true);
  return ![undefined, null, false, 'danger-full-access', 'bypassPermissions'].includes(
    value as string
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

export interface AgentFields {
  fields: Table;
  /** Targets which would let the agent do more than rulesync did */
  limits: string[];
}

export function agentFields(
  name: string,
  source: Table,
  tools: RulesyncTools,
  file: string,
  notes: string[]
): AgentFields {
  noteTargets(source, file, notes);
  const targets: Record<string, Table> = {};
  const seen = new Set<string>();
  const takenOf = new Map<string, Table>();
  const lost: string[] = [];
  let shared: Table = {};
  const sections = Object.entries(without(source, ['name', 'description', 'targets']));
  for (const [tool, value] of sections) {
    const target = isTable(value) ? targetOf(tool) : undefined;
    if (target === undefined || seen.has(target)) {
      lost.push(tool);
      continue;
    }
    seen.add(target);
    const section = tableOf(value);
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
  const limits = sections.flatMap(([tool, value]) => {
    const target = targetOf(tool);
    if (target === undefined || !isTable(value)) return [];
    return losesLimit(target, value, takenOf.get(tool) ?? {}) ? [target] : [];
  });
  const writers = tools.targets.filter((it) => writesKind('agents', it));
  limits.push(...targetsWithout(source, writers));
  const fields = {
    name,
    description: descriptionOf(name, source, file, notes),
    ...shared,
    ...(Object.keys(targets).length > 0 ? { targets } : {}),
  };
  return { fields, limits: [...new Set(limits)] };
}
