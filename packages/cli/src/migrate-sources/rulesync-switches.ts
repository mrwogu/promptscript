import { isTable, tableOf, type Table } from './foreign-project.js';
import { targetOf } from './rulesync-tools.js';

/** A switch which keeps something on the disk, but the tool does not load it. */
function isSwitchedOff(section: Table): boolean {
  return (
    section['enabled'] === false || section['disabled'] === true || section['disable'] === true
  );
}

/** Fields of a rule which a tool loads only when the user asks for it, or never. */
const MODE_KEYS = ['trigger', 'type', 'inclusion', 'apply'];
const NOT_LOADED = new Set(['manual', 'manually', 'off']);

/** Whether a rule is no part of the instructions which a tool always has. */
function isNoInstruction(section: Table): boolean {
  // A channel makes it a prompt of /loop, an output style or another file with a use of its own
  if (section['channel'] !== undefined) return true;
  return MODE_KEYS.some((key) => NOT_LOADED.has(String(section[key])));
}

/** The sections of a file for one target. Two tools of rulesync can be the same target. */
function sectionsOf(fields: Table, target: string): Table[] {
  return Object.entries(fields)
    .filter(([tool, section]) => isTable(section) && targetOf(tool) === target)
    .map(([, section]) => tableOf(section));
}

/** Whether the `targets` of a file have the target. */
function isListed({ targets }: Table, target: string): boolean {
  if (!Array.isArray(targets)) return true;
  return targets.some((name) => name === '*' || targetOf(String(name)) === target);
}

/** Limits in the section of a tool which no file of PromptScript has a place for. */
const FILE_LIMITS = [
  'disallowed-tools',
  'disallowedTools',
  'permission',
  'permissions',
  'sandbox_mode',
  'readonly',
];

/** The targets where a skill or a command could do more without its limits. */
export function targetsWithLimits(fields: Table, targets: readonly string[]): string[] {
  return targets.filter((target) =>
    sectionsOf(fields, target).some((section) => FILE_LIMITS.some((key) => isLimit(section[key])))
  );
}

/** Whether the value of a field keeps a tool from something. */
export function isLimit(value: unknown): boolean {
  if (isTable(value)) return Object.values(value).some((item) => item !== true);
  return ![undefined, null, false, 'danger-full-access', 'bypassPermissions'].includes(
    value as string
  );
}

/** The targets which do not get a file of rulesync, or get it switched off. */
export function targetsWithout(fields: Table, targets: readonly string[]): string[] {
  return targets.filter(
    (target) => !isListed(fields, target) || sectionsOf(fields, target).some(isSwitchedOff)
  );
}

/** The same for a rule, which has more ways to be off. */
export function targetsWithoutRule(fields: Table, targets: readonly string[]): string[] {
  return targets.filter(
    (target) =>
      !isListed(fields, target) ||
      sectionsOf(fields, target).some((it) => isSwitchedOff(it) || isNoInstruction(it))
  );
}

const MODEL_SWITCH = 'disable-model-invocation';
const USER_SWITCH = 'user-invocable';

/** The targets where a switch has a value. The section of a tool wins over the shared one. */
function targetsWith(
  fields: Table,
  key: string,
  off: boolean,
  targets: readonly string[]
): string[] {
  return targets.filter((target) => {
    const own = sectionsOf(fields, target)
      .map((section) => section[key])
      .filter((value) => value !== undefined);
    return (own.length > 0 ? own : [fields[key]]).includes(off);
  });
}

/** The targets where the model must not start a skill or a command by itself. */
export function targetsWithoutModel(fields: Table, targets: readonly string[]): string[] {
  const ofCodex = sectionsOf(fields, 'codex').map(
    ({ policy }) => tableOf(policy)['allow_implicit_invocation']
  );
  // Codex has a file for this switch, and the policy in the section decides it
  const policy = ofCodex.find((value) => typeof value === 'boolean');
  const off = targetsWith(fields, MODEL_SWITCH, true, targets);
  if (policy === undefined || !targets.includes('codex')) return off;
  return [...off.filter((name) => name !== 'codex'), ...(policy ? [] : ['codex'])];
}

/** The two switches of a skill as one value for all targets, off when one target has it off. */
export function sharedSwitches(
  fields: Table,
  targets: readonly string[],
  file: string,
  notes: string[]
): Table {
  const result: Table = {};
  const switches = [
    { key: MODEL_SWITCH, off: true },
    { key: USER_SWITCH, off: false },
  ];
  for (const { key, off } of switches) {
    const without = targetsWith(fields, key, off, targets);
    if (without.length === 0) continue;
    result[key] = off;
    if (without.length === targets.length) continue;
    notes.push(
      `${file} has "${key}: ${off}" only for ${without.join(', ')}. PromptScript has one value ` +
        'for all targets, so now it is so in each of them.'
    );
  }
  return result;
}
