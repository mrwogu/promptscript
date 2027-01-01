import { isTable, tableOf, type Table } from './foreign-project.js';
import { NO_READERS, targetOf, type SharedReaders } from './rulesync-tools.js';

/** Fields with a limit, in the section of a tool. PromptScript has one value for all tools. */
const LIMIT_KEYS = [
  'tools',
  'allowedTools',
  'disallowed-tools',
  'disallowedTools',
  'permission',
  'permissions',
  'permissionMode',
  'sandbox_mode',
  'readonly',
  'groups',
  'excludeAgent',
];
const GLOB_KEYS = ['globs', 'paths', 'applyTo', 'fileMatchPattern'];
const EVERY_FILE = new Set(['**', '**/*']);
/** Fields which say when a tool loads a rule */
const MODE_KEYS = ['trigger', 'type', 'inclusion', 'apply'];
/** The rule is always there, or for the globs which are checked on their own */
const PLAIN_MODES = new Set([
  'always_on',
  'always',
  'always_apply',
  'glob',
  'fileMatch',
  'by file patterns',
]);

/** Whether the value of a field keeps a tool from something. */
export function isLimit(value: unknown): boolean {
  if (isTable(value)) return Object.values(value).some((item) => item !== true);
  return ![undefined, null, false, 'danger-full-access', 'bypassPermissions'].includes(
    value as string
  );
}

/** A switch which keeps something on the disk, but the tool does not load it. */
function isSwitchedOff(section: Table): boolean {
  return (
    section['enabled'] === false || section['disabled'] === true || section['disable'] === true
  );
}

/** Whether the model or the user cannot start it. */
function isHidden(fields: Table): boolean {
  return (
    fields['disable-model-invocation'] === true ||
    fields['user-invocable'] === false ||
    tableOf(fields['policy'])['allow_implicit_invocation'] === false
  );
}

/** The globs of a field, and none when it is for every file. */
function globsOf(value: unknown): string[] {
  const items: unknown[] = typeof value === 'string' ? value.split(',') : [value ?? []].flat();
  const globs = items.map((item) => String(item).trim()).filter((glob) => glob !== '');
  return globs.some((glob) => EVERY_FILE.has(glob)) ? [] : globs;
}

/** Whether a section is for other files than the shared fields. */
function hasOwnGlobs(section: Table, shared: readonly string[]): boolean {
  return GLOB_KEYS.map((key) => globsOf(section[key])).some(
    (globs) => globs.length > 0 && globs.join() !== shared.join()
  );
}

/** Whether a tool loads a rule in another way than always or for its globs. */
function isOnDemand(section: Table, shared: readonly string[]): boolean {
  // A channel makes it a prompt of /loop, an output style or another file with a use of its own
  if (section['channel'] !== undefined) return true;
  if (section['alwaysApply'] === false && shared.length === 0) return true;
  return MODE_KEYS.some((key) => isLimit(section[key]) && !PLAIN_MODES.has(String(section[key])));
}

/** Shared fields which narrow a file, and which PromptScript cannot write. */
export function sharedLimits(fields: Table, carried: readonly string[] = []): string[] {
  return [
    ...GLOB_KEYS.filter((key) => globsOf(fields[key]).length > 0),
    ...LIMIT_KEYS.filter((key) => isLimit(fields[key])),
  ].filter((key) => !carried.includes(key));
}

/** The sections of a file for one target. Two tools of rulesync can be the same target. */
function sectionsOf(fields: Table, target: string): Table[] {
  return Object.entries(fields)
    .filter(([tool, section]) => isTable(section) && targetOf(tool) === target)
    .map(([, section]) => tableOf(section));
}

/** Whether the `targets` of a file have the target. */
function isListed({ targets }: Table, target: string, readers = NO_READERS): boolean {
  if (!Array.isArray(targets)) return true;
  if (targets.includes(readers.name) && readers.targets.includes(target)) return true;
  return targets.some((name) => name === '*' || targetOf(String(name)) === target);
}

/** The targets which do not get a file of rulesync, or get it switched off. */
export function targetsWithout(fields: Table, targets: readonly string[]): string[] {
  return targets.filter(
    (target) => !isListed(fields, target) || sectionsOf(fields, target).some(isSwitchedOff)
  );
}

/**
 * The same, also with the targets whose section makes the file narrower. The section is not taken,
 * so these would get more than from rulesync.
 */
export function targetsWithoutFile(
  fields: Table,
  targets: readonly string[],
  { globKey = 'globs', readers = NO_READERS }: { globKey?: string; readers?: SharedReaders } = {}
): string[] {
  const shared = globsOf(fields[globKey]);
  const isNarrow = (section: Table): boolean =>
    isSwitchedOff(section) ||
    isHidden(section) ||
    hasOwnGlobs(section, shared) ||
    LIMIT_KEYS.some((key) => isLimit(section[key]));
  return targets.filter(
    (target) => !isListed(fields, target, readers) || sectionsOf(fields, target).some(isNarrow)
  );
}

/** The same for a rule, which a tool can also load on demand. */
export function targetsWithoutRule(
  fields: Table,
  targets: readonly string[],
  readers: SharedReaders
): string[] {
  const shared = globsOf(fields['globs']);
  const without = targetsWithoutFile(fields, targets, { readers });
  return targets.filter(
    (target) =>
      without.includes(target) ||
      sectionsOf(fields, target).some((section) => isOnDemand(section, shared))
  );
}
