import type { ForeignBlock, ForeignEntry } from './foreign-blocks.js';
import { canCommandHaveSecret, canHaveSecret } from './mcp-secrets.js';
import { isTable, quoted, tableOf, type Table } from './foreign-project.js';
import { factoryMatcher, isUnclearList, opencodeMatcher, sharedMatcher } from './hook-matchers.js';
import { isNameList } from './rulesync-header.js';
import { targetOf, type RulesyncTools } from './rulesync-tools.js';

const EVENTS = new Map(
  Object.entries({
    sessionStart: 'session-start',
    preToolUse: 'pre-tool-use',
    postToolUse: 'post-tool-use',
    beforeSubmitPrompt: 'user-prompt-submit',
    subagentStart: 'subagent-start',
    beforeShellExecution: 'pre-terminal-command',
    notification: 'notification',
    stop: 'stop',
  })
);

const READ_KEYS = new Set(['type', 'command', 'args', 'matcher', 'timeout', 'enabled']);
/** Fields which change what a hook runs, when it runs or what an error does. */
const CHANGING_KEYS = [
  'if',
  'when',
  'commandRegex',
  'sessionTypes',
  'once',
  'env',
  'shell',
  'source',
  'failClosed',
  'blockOnError',
];

/** Targets which PromptScript writes hooks for. */
const HOOK_TARGETS =
  'claude codex cursor factory gemini github grok opencode vscode windsurf'.split(' ');
const TOOL_EVENTS = new Set(['pre-tool-use', 'post-tool-use']);
const TERMINAL_EVENT = 'pre-terminal-command';
/** Only for these rulesync writes hooks with the event `beforeShellExecution` */
const TERMINAL_TARGETS = ['cursor', 'opencode'];
/** Events with which a hook can block. The OpenCode plugin of PromptScript waits for no hook. */
const BLOCKING_EVENTS = new Set(['pre-tool-use', TERMINAL_EVENT]);

const MIN_TIMEOUT_MS = 100;
const MAX_TIMEOUT_MS = 600_000;
const DEFAULT_TIMEOUT_MS = 600_000;

/** What one target has instead of the shared fields of a hook. */
interface HookOverride {
  enabled?: false;
  matcher?: string;
  timeoutMs?: number;
}

/** A JSON file with its text, to say in which line something is. */
export interface JsonSource {
  path: string;
  text: string;
  json: Table;
}

function isSet(value: unknown): boolean {
  if (isTable(value)) return Object.keys(value).length > 0;
  return ![undefined, null, false, ''].includes(value as string);
}

/** The tools which have all their hooks turned off. */
export function hookSwitches(sources: readonly JsonSource[]): string[] {
  const names = sources.flatMap(({ json }) =>
    Object.keys(json).filter((name) => {
      const { hooksDisabled, disableAllHooks, hooks } = tableOf(json[name]);
      const { enabled = true } = tableOf(hooks);
      // Also with a value which nobody knows
      return isSet(hooksDisabled) || isSet(disableAllHooks) || enabled !== true;
    })
  );
  return [...new Set(names)];
}

/** The tools, where some of the targets have no hooks. */
function withoutHooksFor(names: readonly string[], tools: RulesyncTools): RulesyncTools {
  const off = tools.targets.filter((target) => names.some((name) => targetOf(name) === target));
  return {
    ...tools,
    without: (feature) =>
      feature === 'hooks'
        ? [...new Set([...tools.without(feature), ...off])]
        : tools.without(feature),
  };
}

function sectionsWithHooks(json: Table): string[] {
  return Object.keys(json).filter((key) => isTable(tableOf(json[key])['hooks']));
}

/** The hooks of a tool for an event replace the shared ones. */
function toolsWithOwnHooks(json: Table, event: string): string[] {
  return sectionsWithHooks(json).filter((key) =>
    Object.hasOwn(tableOf(tableOf(json[key])['hooks']), event)
  );
}

/**
 * The hooks as a `@hooks` block. A command of rulesync is a shell line, and `@hooks` takes
 * no shell syntax, so each line becomes a script.
 */
export function readRulesyncHooks(
  source: JsonSource,
  allTools: RulesyncTools,
  switches: readonly string[],
  notes: string[]
): ForeignBlock[] {
  const { json } = source;
  const sections = sectionsWithHooks(json);
  if (switches.length > 0) {
    notes.push(
      `All hooks are turned off for ${switches.join(', ')} in the files of rulesync, so they stay ` +
        'off there.'
    );
  }
  const entries: Record<string, ForeignEntry> = {};
  for (const [event, list] of Object.entries(tableOf(json['hooks']))) {
    const hooks = Array.isArray(list) ? list : [];
    if (hooks.length === 0) continue;
    const replaced = toolsWithOwnHooks(json, event);
    const tools = withoutHooksFor([...switches, ...replaced], allTools);
    if (EVENTS.has(event) && replaced.length > 0) {
      notes.push(
        `${replaced.join(', ')} has its own hooks for ${event}, so the shared ones are off there.`
      );
    }
    Object.assign(entries, eventEntries(event, hooks, { source, tools, notes }));
  }
  if (sections.length > 0) {
    notes.push(`Hooks which only some tools have were not taken: ${sections.join(', ')}.`);
  }
  if (Object.keys(entries).length === 0) return [];
  noteCursorTimeouts(entries, withoutHooksFor(switches, allTools), notes);
  return [{ name: 'hooks', label: 'Hook', entries }];
}

interface HookContext {
  source: JsonSource;
  tools: RulesyncTools;
  notes: string[];
}

/** The shared hooks of one event. */
function eventEntries(
  event: string,
  hooks: readonly unknown[],
  context: HookContext
): Record<string, ForeignEntry> {
  const target = EVENTS.get(event);
  if (target === undefined) {
    context.notes.push(`Hooks of the event ${event} were not taken.`);
    return {};
  }
  const entries: Record<string, ForeignEntry> = {};
  for (const [index, raw] of hooks.entries()) {
    const name = `${target}-${index + 1}`;
    const hook = hookEntry(name, target, raw, context);
    if (hook) entries[name] = hook;
  }
  return entries;
}

function noteLostFields(name: string, hook: Table, notes: string[]): void {
  const lost = Object.keys(hook).filter(
    (key) => !READ_KEYS.has(key) && !CHANGING_KEYS.includes(key)
  );
  if (hook['timeout'] !== undefined && typeof hook['timeout'] !== 'number') lost.push('timeout');
  if (lost.length > 0) notes.push(`Hook ${name}: these fields were not taken: ${lost.join(', ')}.`);
}

function hookEntry(
  name: string,
  event: string,
  raw: unknown,
  { source, tools, notes }: HookContext
): ForeignEntry | undefined {
  const hook = tableOf(raw);
  const { command, type } = hook;
  if (typeof command !== 'string' || (type !== undefined && type !== 'command')) {
    notes.push(`The hook ${name} was not taken: only hooks with a command have a place.`);
    return undefined;
  }
  if (canHaveSecret(command)) {
    notes.push(
      `The hook ${name} was not taken: its command in ${placeOf(command, source)} has a literal ` +
        'secret or a webhook address. Read the value from a variable there and run the command again.'
    );
    return undefined;
  }
  const problem =
    hookProblem(hook) ?? (event === TERMINAL_EVENT ? terminalProblem(hook, tools) : undefined);
  if (problem) {
    notes.push(`The hook ${name} was not taken: ${problem}.`);
    return undefined;
  }
  const usedTargets = HOOK_TARGETS.filter((target) => tools.targets.includes(target));
  const off = offTargetsOf(event, tools);
  if (BLOCKING_EVENTS.has(event) && usedTargets.includes('opencode')) {
    notes.push(
      `The hook ${name} was left out for OpenCode: rulesync can block a tool call with it, and the ` +
        'plugin which PromptScript writes cannot.'
    );
  }
  if (usedTargets.length > 0 && usedTargets.every((target) => off.includes(target))) {
    notes.push(`The hook ${name} was not taken: none of your targets can have it.`);
    return undefined;
  }
  noteLostFields(name, hook, notes);
  const line = commandLine(hook);
  if (line.includes('.rulesync/')) {
    notes.push(
      `Hook ${name} runs a file in .rulesync/. Move that file before you delete the folder, and ` +
        `change its path in .promptscript/scripts/${name}.sh.`
    );
  }
  const matcher = typeof hook['matcher'] === 'string' ? sharedMatcher(hook['matcher']) : undefined;
  const timeoutMs = timeoutOf(name, hook['timeout'], notes);
  const path = `.promptscript/scripts/${name}.sh`;
  const lines = [
    `  ${name}: {`,
    `    event: ${quoted(event)}`,
    ...(matcher === undefined ? [] : [`    matcher: ${quoted(matcher)}`]),
    '    script: {',
    `      path: ${quoted(path)}`,
    '      interpreter: "sh"',
    '    }',
    '    cwd: "project"',
    ...(timeoutMs === undefined ? [] : [`    timeoutMs: ${timeoutMs}`]),
    ...(hook['enabled'] === false ? ['    enabled: false'] : []),
    ...overrideLines(overridesOf({ name, event, matcher, timeoutMs }, off, tools, notes)),
    '  }',
  ];
  return { lines, file: { path, content: `${line}\n`, mode: 0o755 } };
}

/** The file and line of a text. A text with other escapes than usual has only the file. */
function placeOf(command: string, { path, text }: JsonSource): string {
  const offset = text.indexOf(JSON.stringify(command));
  return offset < 0 ? path : `${path}:${text.slice(0, offset).split('\n').length}`;
}

/** A command which is one word, so that `args` can stand after it */
const ONE_WORD = /^[\w./@+-]+$/;

/** Why the arguments of a hook have no place in a script, if they have none. */
function argsProblem({ command, args }: Table): string | undefined {
  if (args === undefined) return undefined;
  if (!isNameList(args)) return 'its "args" are no list of texts';
  const texts = args as string[];
  if (texts.length > 0 && !ONE_WORD.test(command as string)) {
    return 'it has "args", and its command is more than one word';
  }
  // Some tools put a value there before they start the command, and a script does not
  if (texts.some((text) => text.includes('$'))) return 'its "args" have a "$" in them';
  if (canCommandHaveSecret([command as string, ...texts])) {
    return 'its "args" can have a literal secret. Read the value from a variable in a script';
  }
  return undefined;
}

/** Why a hook would not do the same as before, if it would not. */
function hookProblem(hook: Table): string | undefined {
  const { enabled = true, matcher = '' } = hook;
  if (typeof enabled !== 'boolean') return 'the value of "enabled" is unknown';
  if (typeof matcher !== 'string') return 'its "matcher" is no text';
  if (isUnclearList(matcher)) {
    return 'its "matcher" is a list with an expression, which no name of a tool can match';
  }
  const changing = CHANGING_KEYS.filter((key) => isSet(hook[key]));
  if (changing.length > 0) return `PromptScript has no place for ${changing.join(', ')}`;
  return argsProblem(hook);
}

/** A single quote inside of a text in single quotes */
const OPEN_QUOTE = String.raw`'\''`;

/** The command with its arguments, each one as it is. */
function commandLine({ command, args = [] }: Table): string {
  const texts = (args as string[]).map((text) => `'${text.replaceAll("'", OPEN_QUOTE)}'`);
  return [command as string, ...texts].join(' ');
}

/** Why a hook for terminal commands has no place, if it has none. */
function terminalProblem({ matcher }: Table, tools: RulesyncTools): string | undefined {
  if (typeof matcher === 'string' && sharedMatcher(matcher) !== undefined) {
    return 'its matcher is for the text of a command, and in PromptScript it is for the name of a tool';
  }
  const isUsed = TERMINAL_TARGETS.some((name) => tools.targets.includes(name));
  return isUsed
    ? undefined
    : 'rulesync writes the event beforeShellExecution for none of your tools';
}

/** Rulesync has seconds. `@hooks` takes 100 ms to 10 minutes. */
function timeoutOf(name: string, seconds: unknown, notes: string[]): number | undefined {
  if (typeof seconds !== 'number') return undefined;
  const wanted = Math.round(seconds * 1000);
  const allowed = Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, wanted));
  if (allowed !== wanted) {
    notes.push(
      `Hook ${name}: a timeout of ${seconds} s is not possible, now it is ${allowed / 1000} s.`
    );
  }
  return allowed;
}

interface HookFields {
  name: string;
  event: string;
  matcher: string | undefined;
  timeoutMs: number | undefined;
}

function overridesOf(
  hook: HookFields,
  off: string[],
  tools: RulesyncTools,
  notes: string[]
): Record<string, HookOverride> {
  const isUsed = (target: string): boolean => tools.targets.includes(target);
  const result: Record<string, HookOverride> = Object.fromEntries(
    off.map((name) => [name, { enabled: false as const }])
  );
  const add = (target: string, fields: HookOverride): void => {
    if (!isUsed(target) || off.includes(target) || Object.keys(fields).length === 0) return;
    result[target] = fields;
  };
  if (hook.timeoutMs === undefined) {
    // The formatter writes 10 seconds, and Claude Code itself has more
    const isPrompt = hook.event === 'user-prompt-submit';
    add('claude', { timeoutMs: isPrompt ? 30_000 : DEFAULT_TIMEOUT_MS });
  }
  if (isUsed('opencode') && !off.includes('opencode')) {
    add('opencode', opencodeOverride(hook, notes));
  }
  if (hook.matcher !== undefined && TOOL_EVENTS.has(hook.event)) {
    const matcher = factoryMatcher(hook.matcher);
    if (matcher !== hook.matcher) add('factory', { matcher });
  }
  return result;
}

/** The targets for which rulesync does not write the hook. */
function offTargetsOf(event: string, tools: RulesyncTools): string[] {
  const without = tools.without('hooks');
  // VS Code reads the hooks of the GitHub target
  if (without.includes('github')) without.push('vscode');
  return HOOK_TARGETS.filter(
    (name) =>
      without.includes(name) ||
      (name === 'opencode' && BLOCKING_EVENTS.has(event) && tools.targets.includes(name)) ||
      (event === TERMINAL_EVENT && tools.targets.includes(name) && !TERMINAL_TARGETS.includes(name))
  );
}

function opencodeOverride(
  { name, event, matcher, timeoutMs }: HookFields,
  notes: string[]
): HookOverride {
  // The other events have no place in a plugin of OpenCode
  if (!TOOL_EVENTS.has(event)) return {};
  const timeout = timeoutMs === undefined ? { timeoutMs: DEFAULT_TIMEOUT_MS } : {};
  if (matcher === undefined) return timeout;
  const { matcher: own, unknown } = opencodeMatcher(matcher);
  if (unknown.length > 0) {
    notes.push(
      `Hook ${name}: OpenCode has its own names of tools, so its matcher does not find ` +
        `${unknown.join(', ')} there. Set targets.opencode.matcher of the hook.`
    );
  }
  return { ...(own === matcher ? {} : { matcher: own }), ...timeout };
}

function overrideLines(overrides: Record<string, HookOverride>): string[] {
  const lines = Object.entries(overrides).map(([target, fields]) => {
    const texts = Object.entries(fields).map(
      ([key, value]) => `${key}: ${typeof value === 'string' ? quoted(value) : String(value)}`
    );
    return `      ${target}: { ${texts.join(', ')} }`;
  });
  return lines.length === 0 ? [] : ['    targets: {', ...lines, '    }'];
}

/** Cursor does not say which timeout it has, so there is no value to write. */
function noteCursorTimeouts(
  entries: Record<string, ForeignEntry>,
  { targets, without }: RulesyncTools,
  notes: string[]
): void {
  if (!targets.includes('cursor') || without('hooks').includes('cursor')) return;
  const names = Object.keys(entries).filter(
    (name) => !entries[name]!.lines.some((line) => line.startsWith('    timeoutMs:'))
  );
  if (names.length === 0) return;
  notes.push(
    `These hooks have no timeout: ${names.join(', ')}. For Cursor PromptScript writes 10 seconds, ` +
      'so set timeoutMs when one needs more.'
  );
}
