import {
  HOOK_RUNTIME_CAPABILITIES,
  type HookCapability,
  type HookProjectRootStrategy,
  type PortableHookInterpreter,
  type Value,
} from '@promptscript/core';
import { escapeTomlString } from './toml.js';
import type { FormatterWarning } from './types.js';

/**
 * Portable hook event names (kebab-case).
 * These map to target-native event names per target contract.
 *
 * @internal
 */
export type PortableHookEvent =
  | 'pre-terminal-command'
  | 'pre-tool-use'
  | 'post-tool-use'
  | 'session-start'
  | 'setup'
  | 'user-prompt-submit'
  | 'subagent-start'
  | 'notification'
  | 'stop';

/** @internal */
export type HookTarget =
  | 'claude'
  | 'cursor'
  | 'codex'
  | 'factory'
  | 'github'
  | 'vscode'
  | 'gemini'
  | 'windsurf'
  | 'grok'
  | 'opencode';

/** @internal */
export interface HookTargetOverride {
  event?: PortableHookEvent;
  matcher?: string;
  command?: string[];
  script?: HookScriptDefinition;
  timeoutMs?: number;
  statusMessage?: string;
  continueOnFailure?: boolean;
  enabled?: boolean;
  cwd?: string;
}

/**
 * A parsed hook definition from the @hooks block.
 *
 * @internal
 */
export interface HookDefinition {
  /** Stable hook ID (from object key). */
  id: string;
  /** Portable event name. */
  event: PortableHookEvent;
  /** Tool name matcher pattern (optional). */
  matcher?: string;
  /** Command arguments (non-empty array). */
  command?: string[];
  /** Portable repository-local script. */
  script?: HookScriptDefinition;
  /** Project-root or project-relative working directory. */
  cwd?: string;
  /** Timeout in milliseconds. */
  timeoutMs?: number;
  /** Status message shown during execution. */
  statusMessage?: string;
  /** Whether to continue if the hook fails. */
  continueOnFailure?: boolean;
  /** Whether the hook is enabled. */
  enabled?: boolean;
  /** Target-specific overrides merged on top of the portable definition. */
  targets?: Partial<Record<HookTarget, HookTargetOverride>>;
}

/** @internal */
export interface HookScriptDefinition {
  /** Script path under .promptscript/scripts/. */
  path: string;
  /** Portable interpreter name. */
  interpreter: PortableHookInterpreter;
  /** Additional script arguments. */
  args: string[];
}

// Ownership marker contract: the marker must remain the final token of every
// emitted hook command. Unscoped compiles write `# promptscript-generated:<id>`.
// Named builds write `# promptscript-generated:build:<encoded-build>:<id>`,
// with the build name URI-encoded so spaces and punctuation stay distinct.
// Cleanup imports parseHookOwnershipMarker so both sides stay in sync.
const HOOK_OWNERSHIP_MARKER = '# promptscript-generated';
const HOOK_ID_PATTERN = '[A-Za-z0-9._-]+';
const ENCODED_BUILD_PATTERN = '[^:\\s]+';

/**
 * Command-final ownership marker, scoped or unscoped.
 *
 * @internal
 */
export const HOOK_OWNERSHIP_COMMAND_PATTERN = new RegExp(
  `${HOOK_OWNERSHIP_MARKER}:(?:build:(${ENCODED_BUILD_PATTERN}):)?(${HOOK_ID_PATTERN})\\s*$`
);

/**
 * Parsed owner of a generated hook command.
 *
 * @internal
 */
export interface HookOwnership {
  /** Sanitized hook ID from the marker. */
  hookId: string;
  /** Build profile that owns the hook, omitted for a top-level compile. */
  buildName?: string;
}

function safeHookId(id: string): string {
  return id.replace(/[^A-Za-z0-9._-]/g, '-');
}

function encodeBuildName(buildName: string): string {
  return encodeURIComponent(buildName);
}

function decodeBuildName(encoded: string): string | undefined {
  try {
    const decoded = decodeURIComponent(encoded);
    return encodeBuildName(decoded) === encoded ? decoded : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Serialize the ownership marker appended to a generated hook command.
 *
 * @internal
 */
export function formatHookOwnershipMarker(hookId: string, buildName?: string): string {
  const safeId = safeHookId(hookId);
  const owner = normalizeBuildName(buildName);
  if (owner === undefined) {
    return `${HOOK_OWNERSHIP_MARKER}:${safeId}`;
  }
  return `${HOOK_OWNERSHIP_MARKER}:build:${encodeBuildName(owner)}:${safeId}`;
}

/**
 * Parse the ownership marker at the end of a generated hook command.
 *
 * @internal
 */
export function parseHookOwnershipMarker(command: string): HookOwnership | undefined {
  const match = HOOK_OWNERSHIP_COMMAND_PATTERN.exec(command);
  if (!match) return undefined;
  const encodedBuild = match[1];
  const hookId = match[2]!;
  if (encodedBuild === undefined) return { hookId };
  const buildName = decodeBuildName(encodedBuild);
  if (buildName === undefined) return undefined;
  return { hookId, buildName };
}

/**
 * Whether a command's marker belongs to this compile: a named build owns only
 * its scoped markers, and a top-level compile owns only unscoped markers.
 *
 * @internal
 */
export function hookMarkerBelongsToBuild(command: string, buildName?: string): boolean {
  const ownership = parseHookOwnershipMarker(command);
  return ownership !== undefined && ownership.buildName === normalizeBuildName(buildName);
}

/** Empty build names are unscoped, the same as a top-level compile. */
function normalizeBuildName(buildName?: string): string | undefined {
  return buildName === undefined || buildName.length === 0 ? undefined : buildName;
}

const SHELL_SAFE_ARGUMENT = /^[A-Za-z0-9_@%+=:,./-]+$/;
type EnvironmentRootTarget = 'claude' | 'factory' | 'gemini' | 'grok';
type GitRootTarget = 'cursor' | 'codex';

function quotePosixArgument(argument: string): string {
  return SHELL_SAFE_ARGUMENT.test(argument) ? argument : `'${argument.replace(/'/g, `'"'"'`)}'`;
}

function quotePowerShellArgument(argument: string): string {
  return `'${argument.replace(/'/g, "''")}'`;
}

function getPosixInterpreter(interpreter: PortableHookInterpreter): string[] {
  return interpreter === 'deno' ? ['deno', 'run'] : [interpreter];
}

function getCommandArguments(hook: HookDefinition): string[] {
  if (hook.command) return hook.command;
  return [];
}

function serializeOwnedCommand(
  hook: HookDefinition,
  quoteArgument: (argument: string) => string = quotePosixArgument,
  prefix = '',
  buildName?: string
): string {
  return `${prefix}${getCommandArguments(hook).map(quoteArgument).join(' ')} ${formatHookOwnershipMarker(hook.id, buildName)}`;
}

function projectRootVariable(target: EnvironmentRootTarget): string {
  if (target === 'claude') return 'CLAUDE_PROJECT_DIR';
  if (target === 'factory') return 'FACTORY_PROJECT_DIR';
  if (target === 'gemini') return 'GEMINI_PROJECT_DIR';
  return 'GROK_WORKSPACE_ROOT';
}

function projectRootExpression(target: EnvironmentRootTarget): string {
  if (target === 'claude') return '"${CLAUDE_PROJECT_DIR}"';
  return `"$${projectRootVariable(target)}"`;
}

/**
 * Exit code of a root guard when the project root is missing.
 *
 * Pre-tool events exit 2 on every target with a root guard. There exit 2
 * blocks the tool call and any other code lets it run, so a gate hook must
 * fail closed.
 *
 * Post-tool-use exits 2 only on claude and factory. The tool already ran, so
 * exit 2 blocks nothing there, it only sends stderr back to the model. With
 * exit 1 the message lands in the logs and the agent never learns the check
 * was skipped. Gemini, Grok and Codex keep 1 until their post semantics are
 * checked.
 *
 * All other events exit 1. On Stop exit 2 blocks stopping and keeps the agent
 * looping, and on a prompt event like UserPromptSubmit it would block and
 * wipe the user prompt.
 */
function rootGuardExitCode(hook: HookDefinition, target: HookTarget): 1 | 2 {
  if (hook.event === 'pre-tool-use' || hook.event === 'pre-terminal-command') return 2;
  if (hook.event === 'post-tool-use' && (target === 'claude' || target === 'factory')) return 2;
  return 1;
}

function serializeRequiredEnvRootGuard(target: EnvironmentRootTarget, exitCode: 1 | 2): string {
  const variable = projectRootVariable(target);
  const message = quotePosixArgument(`PromptScript ${target} hook requires non-empty ${variable}.`);
  return `if [ -z "\${${variable}:-}" ]; then printf '%s\\n' ${message} >&2; exit ${exitCode}; fi; `;
}

function serializeGitRootGuard(target: GitRootTarget, exitCode: 1 | 2): string {
  const message = quotePosixArgument(
    `PromptScript ${target} hook requires a Git worktree project root.`
  );
  const failure = String.raw`printf '%s\n' ${message} >&2; exit ${exitCode}`;
  return `PROMPTSCRIPT_PROJECT_ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { ${failure}; }; case "$PROMPTSCRIPT_PROJECT_ROOT" in *[![:space:]]*) ;; *) ${failure} ;; esac; `;
}

function serializePowerShellGitRootGuard(target: 'codex', exitCode: 1 | 2): string {
  const message = quotePowerShellArgument(
    `PromptScript ${target} hook requires a Git worktree project root.`
  );
  return `$promptscriptProjectRoot = git rev-parse --show-toplevel 2>$null; if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($promptscriptProjectRoot)) { [Console]::Error.WriteLine(${message}); exit ${exitCode} }; `;
}

const HOST_CWD_STRATEGIES = {
  environment: false,
  'git-root': false,
  'native-cwd': true,
  'workspace-cwd': true,
  'plugin-context': false,
  none: false,
} as const satisfies Record<HookProjectRootStrategy, boolean>;

function isHostCwdStrategy(
  strategy: HookProjectRootStrategy
): strategy is 'native-cwd' | 'workspace-cwd' {
  return HOST_CWD_STRATEGIES[strategy];
}

/**
 * Change into the hook cwd before the command runs.
 *
 * A failed `cd` exits 2 in dash, which would block the prompt on
 * user-prompt-submit, so that event exits 1.
 */
function serializeChangeDirectory(hook: HookDefinition, directory: string): string {
  if (hook.event === 'user-prompt-submit') return `cd ${directory} || exit 1; `;
  return `cd ${directory} && `;
}

function posixCwdPrefix(hook: HookDefinition, root: string): string {
  if (!hook.cwd) return '';

  const directory = hook.cwd === 'project' ? root : `${root}/${quotePosixArgument(hook.cwd)}`;
  return serializeChangeDirectory(hook, directory);
}

function serializeProjectScriptCommand(
  hook: HookDefinition,
  target: EnvironmentRootTarget,
  buildName?: string
): string {
  const prefix =
    hook.script || hook.cwd
      ? `${serializeRequiredEnvRootGuard(target, rootGuardExitCode(hook, target))}${posixCwdPrefix(hook, projectRootExpression(target))}`
      : '';
  if (!hook.script) {
    return serializeOwnedCommand(hook, quotePosixArgument, prefix, buildName);
  }

  const root = projectRootExpression(target);
  const invocation = [
    ...getPosixInterpreter(hook.script.interpreter).map(quotePosixArgument),
    `${root}/${quotePosixArgument(hook.script.path)}`,
    ...hook.script.args.map(quotePosixArgument),
  ].join(' ');
  const marker = ` ${formatHookOwnershipMarker(hook.id, buildName)}`;
  return `${prefix}${invocation}${marker}`;
}

function serializeGitRootScriptCommand(
  hook: HookDefinition,
  target: GitRootTarget,
  buildName?: string
): string {
  if (!hook.script && !hook.cwd) {
    return serializeOwnedCommand(hook, quotePosixArgument, '', buildName);
  }

  const root = '"$PROMPTSCRIPT_PROJECT_ROOT"';
  const guard = serializeGitRootGuard(target, rootGuardExitCode(hook, target));
  const cwd = posixCwdPrefix(hook, root);
  if (!hook.script) {
    return serializeOwnedCommand(hook, quotePosixArgument, `${guard}${cwd}`, buildName);
  }

  const invocation = [
    ...getPosixInterpreter(hook.script.interpreter).map(quotePosixArgument),
    `${root}/${quotePosixArgument(hook.script.path)}`,
    ...hook.script.args.map(quotePosixArgument),
  ].join(' ');
  const marker = ` ${formatHookOwnershipMarker(hook.id, buildName)}`;
  return `${guard}${cwd}${invocation}${marker}`;
}

function getWindowsInterpreter(interpreter: PortableHookInterpreter): string[] | null {
  if (interpreter === 'python3') return ['py', '-3'];
  if (interpreter === 'deno') return ['deno', 'run'];
  if (interpreter === 'bash' || interpreter === 'sh' || interpreter === 'zsh') return null;
  return [interpreter];
}

function serializePowerShellScriptCommand(
  hook: HookDefinition,
  target: 'codex',
  buildName?: string
): string | null {
  if (!hook.script && !hook.cwd) {
    return serializeOwnedCommand(hook, quotePowerShellArgument, '& ', buildName);
  }

  const guard = serializePowerShellGitRootGuard(target, rootGuardExitCode(hook, target));
  const cwd =
    hook.cwd === undefined
      ? ''
      : `Set-Location -LiteralPath ${
          hook.cwd === 'project'
            ? '$promptscriptProjectRoot'
            : `(Join-Path $promptscriptProjectRoot ${quotePowerShellArgument(hook.cwd)})`
        } -ErrorAction Stop; `;
  if (!hook.script) {
    return serializeOwnedCommand(hook, quotePowerShellArgument, `${guard}${cwd}& `, buildName);
  }

  const interpreter = getWindowsInterpreter(hook.script.interpreter);
  if (!interpreter) return null;

  const scriptPath = `(Join-Path $promptscriptProjectRoot ${quotePowerShellArgument(hook.script.path)})`;
  const invocation = [
    '&',
    ...interpreter.map(quotePowerShellArgument),
    scriptPath,
    ...hook.script.args.map(quotePowerShellArgument),
  ].join(' ');
  const marker = ` ${formatHookOwnershipMarker(hook.id, buildName)}`;
  return `${guard}${cwd}${invocation}${marker}`;
}

function getScriptPathFromNativeCwd(hook: HookDefinition): string {
  if (!hook.script) return '';
  if (!hook.cwd || hook.cwd === 'project') return hook.script.path;
  const depth = hook.cwd.split('/').length;
  return `${'../'.repeat(depth)}${hook.script.path}`;
}

function serializeNativeCwdScriptCommand(
  hook: HookDefinition,
  shell: 'posix' | 'powershell',
  buildName?: string
): string | null {
  if (!hook.script) {
    return shell === 'posix'
      ? serializeOwnedCommand(hook, quotePosixArgument, '', buildName)
      : serializeOwnedCommand(hook, quotePowerShellArgument, '& ', buildName);
  }

  const scriptPath = getScriptPathFromNativeCwd(hook);
  const interpreter =
    shell === 'posix'
      ? getPosixInterpreter(hook.script.interpreter)
      : getWindowsInterpreter(hook.script.interpreter);
  if (!interpreter) return null;

  const quote = shell === 'posix' ? quotePosixArgument : quotePowerShellArgument;
  const invocation = [
    ...(shell === 'powershell' ? ['&'] : []),
    ...interpreter.map(quote),
    quote(scriptPath),
    ...hook.script.args.map(quote),
  ].join(' ');
  return `${invocation} ${formatHookOwnershipMarker(hook.id, buildName)}`;
}

function extractHookCommand(value: Value | undefined): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const command = value.filter((argument): argument is string => typeof argument === 'string');
  return command.length > 0 ? command : undefined;
}

function extractHookScript(value: Value | undefined): HookScriptDefinition | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;

  const script = value as Record<string, Value>;
  const path = script['path'];
  const interpreter = script['interpreter'];
  const args = script['args'];
  if (typeof path !== 'string' || typeof interpreter !== 'string') return undefined;
  return {
    path,
    interpreter: interpreter as PortableHookInterpreter,
    args: Array.isArray(args)
      ? args.filter((argument): argument is string => typeof argument === 'string')
      : [],
  };
}

/**
 * Extract hook definitions from a parsed @hooks block.
 *
 * @internal
 */
export function extractHooks(hooksBlock: {
  content: { type: string; properties?: Record<string, Value> };
}): HookDefinition[] {
  if (hooksBlock.content.type !== 'ObjectContent' || !hooksBlock.content.properties) {
    return [];
  }

  const hooks: HookDefinition[] = [];
  for (const [id, value] of Object.entries(hooksBlock.content.properties)) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) continue;
    const obj = value as Record<string, Value>;

    const event = obj['event'];
    if (typeof event !== 'string') continue;

    const hook: HookDefinition = {
      id,
      event: event as PortableHookEvent,
    };

    const command = extractHookCommand(obj['command']);
    if (command) hook.command = command;

    const script = extractHookScript(obj['script']);
    if (script) hook.script = script;

    if (!hook.command && !hook.script) continue;

    const matcher = obj['matcher'];
    if (typeof matcher === 'string') hook.matcher = matcher;

    const cwd = obj['cwd'];
    if (typeof cwd === 'string') hook.cwd = cwd;

    const timeoutMs = obj['timeoutMs'];
    if (typeof timeoutMs === 'number') hook.timeoutMs = timeoutMs;

    const statusMessage = obj['statusMessage'];
    if (typeof statusMessage === 'string') hook.statusMessage = statusMessage;

    const continueOnFailure = obj['continueOnFailure'];
    if (typeof continueOnFailure === 'boolean') hook.continueOnFailure = continueOnFailure;

    const enabled = obj['enabled'];
    if (typeof enabled === 'boolean') hook.enabled = enabled;

    const targets = obj['targets'];
    if (typeof targets === 'object' && targets !== null && !Array.isArray(targets)) {
      const overrides: Partial<Record<HookTarget, HookTargetOverride>> = {};
      for (const [target, value] of Object.entries(targets)) {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) continue;
        const override = value as Record<string, Value>;
        const targetOverride: HookTargetOverride = {};
        if (typeof override['event'] === 'string') {
          targetOverride.event = override['event'] as PortableHookEvent;
        }
        if (typeof override['matcher'] === 'string') targetOverride.matcher = override['matcher'];
        const targetCommand = extractHookCommand(override['command']);
        if (targetCommand) targetOverride.command = targetCommand;
        const targetScript = extractHookScript(override['script']);
        if (targetScript) targetOverride.script = targetScript;
        if (typeof override['timeoutMs'] === 'number') {
          targetOverride.timeoutMs = override['timeoutMs'];
        }
        if (typeof override['statusMessage'] === 'string') {
          targetOverride.statusMessage = override['statusMessage'];
        }
        if (typeof override['continueOnFailure'] === 'boolean') {
          targetOverride.continueOnFailure = override['continueOnFailure'];
        }
        if (typeof override['enabled'] === 'boolean') targetOverride.enabled = override['enabled'];
        if (typeof override['cwd'] === 'string') targetOverride.cwd = override['cwd'];
        overrides[target as HookTarget] = targetOverride;
      }
      if (Object.keys(overrides).length > 0) hook.targets = overrides;
    }

    hooks.push(hook);
  }

  return hooks;
}

/** @internal */
export function applyHookTargetOverrides(
  hooks: HookDefinition[],
  target: HookTarget
): HookDefinition[] {
  return hooks.map((hook) => {
    const override = hook.targets?.[target];
    if (!override) return hook;
    const merged = { ...hook, ...override, targets: hook.targets };
    if (override.command) delete merged.script;
    if (override.script) delete merged.command;
    return merged;
  });
}

/** @internal */
export function getEnabledHookScriptResources(hook: HookDefinition): HookScriptDefinition[] {
  const resources = new Map<string, HookScriptDefinition>();
  const addScript = (candidate: HookDefinition): void => {
    if (candidate.enabled !== false && candidate.script) {
      resources.set(candidate.script.path, candidate.script);
    }
  };

  addScript(hook);
  for (const target of Object.keys(hook.targets ?? {}) as HookTarget[]) {
    const effectiveHook = applyHookTargetOverrides([hook], target)[0];
    if (effectiveHook) addScript(effectiveHook);
  }
  return [...resources.values()];
}

/**
 * Target-native event name mapping.
 * Maps portable events to target-specific event names.
 */
const CLAUDE_EVENT_MAP: Record<PortableHookEvent, string> = {
  'pre-terminal-command': 'PreToolUse',
  'pre-tool-use': 'PreToolUse',
  'post-tool-use': 'PostToolUse',
  'session-start': 'SessionStart',
  setup: 'Setup',
  'user-prompt-submit': 'UserPromptSubmit',
  'subagent-start': 'SubagentStart',
  notification: 'Notification',
  stop: 'Stop',
};

const CURSOR_EVENT_MAP: Record<PortableHookEvent, string> = {
  'pre-terminal-command': 'preToolUse',
  'pre-tool-use': 'preToolUse',
  'post-tool-use': 'postToolUse',
  'session-start': 'sessionStart',
  setup: 'sessionStart',
  'user-prompt-submit': 'beforeSubmitPrompt',
  'subagent-start': 'subagentStart',
  notification: '',
  stop: 'stop',
};

const CODEX_EVENT_MAP: Record<PortableHookEvent, string> = {
  'pre-terminal-command': 'PreToolUse',
  'pre-tool-use': 'PreToolUse',
  'post-tool-use': 'PostToolUse',
  'session-start': 'SessionStart',
  setup: 'SessionStart',
  'user-prompt-submit': 'UserPromptSubmit',
  'subagent-start': 'SubagentStart',
  notification: '',
  stop: 'Stop',
};

/**
 * Factory Droid hook event names.
 * Factory uses PascalCase event names.
 */
const FACTORY_EVENT_MAP: Partial<Record<PortableHookEvent, string>> = {
  'pre-terminal-command': 'PreToolUse',
  'pre-tool-use': 'PreToolUse',
  'post-tool-use': 'PostToolUse',
  'session-start': 'SessionStart',
  setup: 'SessionStart',
  'user-prompt-submit': 'UserPromptSubmit',
  notification: 'Notification',
  stop: 'Stop',
};

/**
 * GitHub Copilot hook event names.
 */
const GITHUB_EVENT_MAP: Record<PortableHookEvent, string> = {
  'pre-terminal-command': '',
  'pre-tool-use': 'preToolUse',
  'post-tool-use': 'postToolUse',
  'session-start': 'sessionStart',
  setup: 'sessionStart',
  'user-prompt-submit': 'userPromptSubmitted',
  'subagent-start': 'subagentStart',
  notification: 'notification',
  stop: 'agentStop',
};

const GEMINI_EVENT_MAP: Record<PortableHookEvent, string> = {
  'pre-terminal-command': 'BeforeTool',
  'pre-tool-use': 'BeforeTool',
  'post-tool-use': 'AfterTool',
  'session-start': 'SessionStart',
  setup: 'SessionStart',
  'user-prompt-submit': 'BeforeAgent',
  'subagent-start': '',
  notification: '',
  stop: 'AfterAgent',
};

const GROK_EVENT_MAP: Record<PortableHookEvent, string> = {
  'pre-terminal-command': '',
  'pre-tool-use': 'PreToolUse',
  'post-tool-use': 'PostToolUse',
  'session-start': 'SessionStart',
  setup: 'SessionStart',
  'user-prompt-submit': 'UserPromptSubmit',
  'subagent-start': 'SubagentStart',
  notification: 'Notification',
  stop: 'Stop',
};

const WINDSURF_EVENT_MAP: Record<PortableHookEvent, readonly string[]> = {
  'pre-terminal-command': ['pre_run_command'],
  'pre-tool-use': ['pre_read_code', 'pre_write_code', 'pre_run_command', 'pre_mcp_tool_use'],
  'post-tool-use': ['post_read_code', 'post_write_code', 'post_run_command', 'post_mcp_tool_use'],
  'session-start': [],
  setup: [],
  'user-prompt-submit': [],
  'subagent-start': [],
  notification: [],
  stop: ['post_cascade_response'],
};

const VSCODE_EVENT_MAP: Record<PortableHookEvent, string> = {
  'pre-terminal-command': 'PreToolUse',
  'pre-tool-use': 'PreToolUse',
  'post-tool-use': 'PostToolUse',
  'session-start': 'SessionStart',
  setup: 'SessionStart',
  'user-prompt-submit': 'UserPromptSubmit',
  'subagent-start': 'SubagentStart',
  notification: '',
  stop: 'Stop',
};

/**
 * OpenCode plugin hook names. Only tool execution intercepts are native;
 * every other lifecycle event is omitted with a PS4002 warning.
 */
const OPENCODE_EVENT_MAP: Record<PortableHookEvent, string> = {
  'pre-terminal-command': '',
  'pre-tool-use': 'tool.execute.before',
  'post-tool-use': 'tool.execute.after',
  'session-start': '',
  setup: '',
  'user-prompt-submit': '',
  'subagent-start': '',
  notification: '',
  stop: '',
};

/**
 * Per-target portable-to-native event maps.
 *
 * Windsurf is excluded because its events map to arrays of native names;
 * Codex is the fallback for targets without an explicit entry.
 */
const EVENT_MAPS: Readonly<
  Partial<Record<HookTarget, Partial<Record<PortableHookEvent, string>>>>
> = {
  claude: CLAUDE_EVENT_MAP,
  cursor: CURSOR_EVENT_MAP,
  factory: FACTORY_EVENT_MAP,
  github: GITHUB_EVENT_MAP,
  gemini: GEMINI_EVENT_MAP,
  grok: GROK_EVENT_MAP,
  vscode: VSCODE_EVENT_MAP,
  opencode: OPENCODE_EVENT_MAP,
};

/**
 * Get the target-native event name for a portable event.
 *
 * @internal
 */
export function mapEvent(event: PortableHookEvent, target: HookTarget): string | null {
  if (target === 'windsurf') return WINDSURF_EVENT_MAP[event][0] ?? null;
  const map = EVENT_MAPS[target] ?? CODEX_EVENT_MAP;
  return map[event] || null;
}

function mapEvents(event: PortableHookEvent): readonly string[] {
  return WINDSURF_EVENT_MAP[event];
}

function getDefaultTerminalMatcher(
  event: PortableHookEvent,
  target: HookTarget
): string | undefined {
  if (event !== 'pre-terminal-command' || target === 'windsurf') return undefined;
  const capability: HookCapability = HOOK_RUNTIME_CAPABILITIES[target];
  // Windsurf has one event per name and no matcher, elsewhere a matcher is a regular expression
  const names = capability.terminal?.toolNames;
  return names?.length ? names.join('|') : undefined;
}

function getEffectiveMatcher(hook: HookDefinition, target: HookTarget): string | undefined {
  return hook.matcher ?? getDefaultTerminalMatcher(hook.event, target);
}

/**
 * Convert timeout from milliseconds to target units.
 *
 * @internal
 */
export function convertTimeout(timeoutMs: number, target: HookTarget): number {
  if (target === 'gemini') return timeoutMs;
  if (target === 'windsurf') return timeoutMs;
  if (target === 'opencode') return timeoutMs;
  if (
    target === 'claude' ||
    target === 'cursor' ||
    target === 'codex' ||
    target === 'factory' ||
    target === 'github' ||
    target === 'vscode' ||
    target === 'grok'
  )
    return Math.ceil(timeoutMs / 1000);
  return timeoutMs;
}

/**
 * Generate Claude settings.json hook entries from portable hook definitions.
 *
 * @internal
 */
export function generateClaudeHooks(
  hooks: HookDefinition[],
  buildName?: string
): Record<string, unknown> {
  const result: Record<string, unknown[]> = {};

  for (const hook of applyHookTargetOverrides(hooks, 'claude')) {
    if (hook.enabled === false) continue;
    const nativeEvent = mapEvent(hook.event, 'claude');
    if (!nativeEvent) continue;

    if (!result[nativeEvent]) result[nativeEvent] = [];

    const entry: Record<string, unknown> = {
      matcher: getEffectiveMatcher(hook, 'claude') ?? '.*',
      hooks: [
        {
          type: 'command',
          command: serializeProjectScriptCommand(hook, 'claude', buildName),
          timeout: hook.timeoutMs ? convertTimeout(hook.timeoutMs, 'claude') : 10,
        },
      ],
    };

    if (hook.statusMessage) {
      (entry['hooks'] as Record<string, unknown>[])[0]!['statusMessage'] = hook.statusMessage;
    }

    result[nativeEvent].push(entry);
  }

  return result;
}

/**
 * Generate Cursor hooks.json entries from portable hook definitions.
 *
 * Cursor uses a flat JSON structure keyed by event name.
 *
 * @internal
 */
export function generateCursorHooks(
  hooks: HookDefinition[],
  buildName?: string
): Record<string, unknown> {
  const result: Record<string, unknown[]> = {};

  for (const hook of applyHookTargetOverrides(hooks, 'cursor')) {
    if (hook.enabled === false) continue;
    const nativeEvent = mapEvent(hook.event, 'cursor');
    if (!nativeEvent) continue;

    if (!result[nativeEvent]) result[nativeEvent] = [];

    // Cursor matches this event against the constant "UserPromptSubmit",
    // so a tool matcher would stop the hook from running.
    const matcher =
      hook.event === 'user-prompt-submit' ? undefined : getEffectiveMatcher(hook, 'cursor');

    result[nativeEvent].push({
      matcher: matcher ?? '.*',
      command: serializeGitRootScriptCommand(hook, 'cursor', buildName),
      timeout: hook.timeoutMs ? convertTimeout(hook.timeoutMs, 'cursor') : 10,
    });
  }

  return { version: 1, hooks: result };
}

/**
 * Generate Factory Droid hooks for .factory/hooks.json.
 * Factory uses a structure similar to Claude (event -> array of entries).
 *
 * @internal
 */
export function generateFactoryHooks(
  hooks: HookDefinition[],
  buildName?: string
): Record<string, unknown[]> {
  const result: Record<string, unknown[]> = {};

  for (const hook of applyHookTargetOverrides(hooks, 'factory')) {
    if (hook.enabled === false) continue;
    const nativeEvent = mapEvent(hook.event, 'factory');
    if (!nativeEvent) continue;

    if (!result[nativeEvent]) result[nativeEvent] = [];

    result[nativeEvent].push({
      matcher: getEffectiveMatcher(hook, 'factory') ?? '.*',
      hooks: [
        {
          type: 'command',
          command: serializeProjectScriptCommand(hook, 'factory', buildName),
          ...(hook.timeoutMs ? { timeout: convertTimeout(hook.timeoutMs, 'factory') } : {}),
        },
      ],
    });
  }

  return result;
}

const GITHUB_MATCHER_EVENTS = new Set([
  'pre-tool-use',
  'post-tool-use',
  'subagent-start',
  'notification',
]);

const PROMPT_LOG_ONLY_SUGGESTION =
  'Use the hook for logging or side effects on this target, or put the text in the instructions.';

/** Targets where user-prompt-submit output does not reach the model as plain stdout. */
const PROMPT_OUTPUT_LIMITS: Partial<Record<HookTarget, { reason: string; suggestion: string }>> = {
  gemini: {
    reason:
      'gemini passes output to the model only as JSON in hookSpecificOutput.additionalContext',
    suggestion:
      'Print one JSON object with hookSpecificOutput.additionalContext, and no plain text, for this target.',
  },
  github: {
    reason: 'github does not pass its output to the model',
    suggestion: PROMPT_LOG_ONLY_SUGGESTION,
  },
  cursor: {
    reason: 'cursor does not pass its output to the model',
    suggestion: PROMPT_LOG_ONLY_SUGGESTION,
  },
  vscode: {
    reason: 'vscode does not pass its output to the model',
    suggestion: PROMPT_LOG_ONLY_SUGGESTION,
  },
  grok: {
    reason: 'grok does not document passing its output to the model',
    suggestion: PROMPT_LOG_ONLY_SUGGESTION,
  },
};

function getPromptOutputWarnings(hook: HookDefinition, target: HookTarget): FormatterWarning[] {
  const limit = hook.event === 'user-prompt-submit' ? PROMPT_OUTPUT_LIMITS[target] : undefined;
  if (!limit) return [];
  return [
    {
      code: 'PS4002',
      message: `Hook "${hook.id}" runs on user-prompt-submit, but ${limit.reason}.`,
      suggestion: limit.suggestion,
    },
  ];
}

const MATCHER_LIMITED_TARGETS: ReadonlySet<HookTarget> = new Set([
  'gemini',
  'grok',
  'codex',
  'cursor',
]);

function hasMatcherLimits(event: PortableHookEvent, target: HookTarget): boolean {
  if (MATCHER_LIMITED_TARGETS.has(target)) return true;
  return event === 'user-prompt-submit' && (target === 'claude' || target === 'factory');
}

function getUnusedMatcherMessage(hook: HookDefinition, target: HookTarget): string {
  const prefix = `Hook "${hook.id}" uses matcher with "${hook.event}", which`;
  if (target === 'grok' && hook.event === 'user-prompt-submit') {
    return `${prefix} PromptScript omits for grok.`;
  }
  return `${prefix} ${target} ignores.`;
}

/** @internal */
export function getHookCompatibilityWarnings(
  hooks: HookDefinition[],
  target: HookTarget
): FormatterWarning[] {
  const warnings: FormatterWarning[] = [];

  for (const hook of applyHookTargetOverrides(hooks, target)) {
    if (hook.enabled === false) continue;

    const nativeEvent = mapEvent(hook.event, target);
    const capability: HookCapability = HOOK_RUNTIME_CAPABILITIES[target];
    if (!nativeEvent) {
      warnings.push({
        code: 'PS4002',
        message:
          hook.event === 'pre-terminal-command'
            ? `Hook "${hook.id}" requests terminal command interception, which ${target} cannot guarantee and will omit.`
            : `Hook "${hook.id}" uses event "${hook.event}", which ${target} cannot represent and will omit.`,
        suggestion:
          hook.event === 'pre-terminal-command'
            ? (capability.terminal?.notes ??
              `Use an event supported by the ${target} hook contract.`)
            : `Use an event supported by the ${target} hook contract.`,
      });
      continue;
    }

    warnings.push(...getPromptOutputWarnings(hook, target));

    const terminalCapability = capability.terminal;
    if (
      hook.event === 'pre-terminal-command' &&
      terminalCapability &&
      terminalCapability.guarantee !== 'guaranteed'
    ) {
      warnings.push({
        code: 'PS4002',
        message: `Hook "${hook.id}" maps terminal command interception to ${target} with ${terminalCapability.guarantee} coverage.`,
        suggestion: terminalCapability.notes,
      });
    }

    if (target === 'github' && hook.matcher && !GITHUB_MATCHER_EVENTS.has(hook.event)) {
      warnings.push({
        code: 'PS4002',
        message: `Hook "${hook.id}" uses matcher with "${hook.event}", which GitHub ignores.`,
        suggestion: 'Remove matcher or use a GitHub event that supports matcher filtering.',
      });
    }

    if (target === 'github' && hook.event === 'notification') {
      warnings.push({
        code: 'PS4002',
        message: `Hook "${hook.id}" uses notification, which Copilot CLI supports but GitHub Copilot cloud agent does not fire.`,
        suggestion: 'Use notification hooks only when Copilot CLI coverage is sufficient.',
      });
    }

    if (target === 'vscode' && hook.matcher && hook.event !== 'pre-terminal-command') {
      warnings.push({
        code: 'PS4002',
        message: `Hook "${hook.id}" uses matcher, which VS Code currently parses but ignores.`,
        suggestion: 'Filter tool_name and tool_input inside the hook command for exact matching.',
      });
    }

    if ((hook.script || hook.cwd) && isHostCwdStrategy(capability.projectRootStrategy)) {
      const strategy =
        capability.projectRootStrategy === 'native-cwd' ? 'native cwd' : 'workspace cwd';
      warnings.push({
        code: 'PS4002',
        message: `Hook "${hook.id}" relies on ${target} ${strategy}, so PromptScript cannot independently guarantee project-root execution.`,
        suggestion: `Ensure ${target} provides the configured repository cwd before running the hook.`,
      });
    }

    if (hook.statusMessage && target !== 'claude' && target !== 'codex') {
      warnings.push({
        code: 'PS4002',
        message: `Hook "${hook.id}" uses statusMessage, which ${target} cannot represent and will omit.`,
      });
    }

    if (hook.continueOnFailure !== undefined) {
      warnings.push({
        code: 'PS4002',
        message: `Hook "${hook.id}" uses continueOnFailure, which ${target} cannot represent and will omit.`,
      });
    }

    if (hook.timeoutMs !== undefined && target === 'windsurf') {
      warnings.push({
        code: 'PS4002',
        message: `Hook "${hook.id}" uses timeoutMs, which Windsurf cannot represent and will omit.`,
        suggestion: 'Enforce a timeout inside the hook script when required.',
      });
    }

    if (hook.matcher && target === 'windsurf') {
      warnings.push({
        code: 'PS4002',
        message: `Hook "${hook.id}" uses matcher, which Windsurf cannot represent and will ignore.`,
        suggestion: 'Filter the received hook payload inside the script.',
      });
    }

    if (
      hook.matcher &&
      hasMatcherLimits(hook.event, target) &&
      hook.event !== 'pre-tool-use' &&
      hook.event !== 'post-tool-use' &&
      hook.event !== 'session-start' &&
      hook.event !== 'setup' &&
      hook.event !== 'subagent-start'
    ) {
      warnings.push({
        code: 'PS4002',
        message: getUnusedMatcherMessage(hook, target),
      });
    }

    if (
      hook.script &&
      (capability.platforms as readonly string[]).includes('windows') &&
      !getWindowsInterpreter(hook.script.interpreter)
    ) {
      warnings.push({
        code: 'PS4002',
        message: `Hook "${hook.id}" uses interpreter "${hook.script.interpreter}", which ${target} cannot invoke natively on Windows.`,
        suggestion: 'Use a cross-platform interpreter or limit this hook to Unix environments.',
      });
    }
  }

  return warnings;
}

/**
 * Generate GitHub Copilot repository hook entries.
 *
 * @internal
 */
export function generateGitHubHooks(
  hooks: HookDefinition[],
  buildName?: string
): Record<string, unknown[]> {
  const result: Record<string, unknown[]> = {};

  for (const hook of applyHookTargetOverrides(hooks, 'github')) {
    if (hook.enabled === false) continue;
    const nativeEvent = mapEvent(hook.event, 'github');
    if (!nativeEvent) continue;

    if (!result[nativeEvent]) result[nativeEvent] = [];

    const bash = serializeNativeCwdScriptCommand(hook, 'posix', buildName);
    const powershell = serializeNativeCwdScriptCommand(hook, 'powershell', buildName);

    result[nativeEvent].push({
      type: 'command',
      bash,
      ...(powershell ? { powershell } : {}),
      ...(hook.cwd || hook.script
        ? { cwd: !hook.cwd || hook.cwd === 'project' ? '.' : hook.cwd }
        : {}),
      ...(hook.matcher && GITHUB_MATCHER_EVENTS.has(hook.event) ? { matcher: hook.matcher } : {}),
      ...(hook.timeoutMs ? { timeoutSec: convertTimeout(hook.timeoutMs, 'github') } : {}),
    });
  }

  return result;
}

/**
 * Generate VS Code Copilot Agent hook entries.
 *
 * VS Code uses the Claude-compatible PascalCase event schema, but its
 * workspace hook loader currently ignores matcher values. The matcher is
 * retained for readability and the compatibility warning directs users to
 * filter tool input inside the command when exact filtering matters.
 *
 * @internal
 */
export function generateVSCodeHooks(
  hooks: HookDefinition[],
  buildName?: string
): Record<string, unknown[]> {
  const result: Record<string, unknown[]> = {};

  for (const hook of applyHookTargetOverrides(hooks, 'vscode')) {
    if (hook.enabled === false) continue;
    const nativeEvent = mapEvent(hook.event, 'vscode');
    if (!nativeEvent) continue;

    if (!result[nativeEvent]) result[nativeEvent] = [];
    const command = serializeNativeCwdScriptCommand(hook, 'posix', buildName);
    const windows = serializeNativeCwdScriptCommand(hook, 'powershell', buildName);
    const matcher = getEffectiveMatcher(hook, 'vscode');

    result[nativeEvent].push({
      type: 'command',
      command,
      ...(windows ? { windows } : {}),
      ...(matcher ? { matcher } : {}),
      ...(hook.cwd || hook.script
        ? { cwd: !hook.cwd || hook.cwd === 'project' ? '.' : hook.cwd }
        : {}),
      ...(hook.timeoutMs ? { timeout: convertTimeout(hook.timeoutMs, 'vscode') } : {}),
    });
  }

  return result;
}

/**
 * Generate Gemini CLI settings.json hook entries.
 *
 * @internal
 */
export function generateGeminiHooks(
  hooks: HookDefinition[],
  buildName?: string
): Record<string, unknown[]> {
  const result: Record<string, unknown[]> = {};

  for (const hook of applyHookTargetOverrides(hooks, 'gemini')) {
    if (hook.enabled === false) continue;
    const nativeEvent = mapEvent(hook.event, 'gemini');
    if (!nativeEvent) continue;

    if (!result[nativeEvent]) result[nativeEvent] = [];
    const matcher = getEffectiveMatcher(hook, 'gemini');
    result[nativeEvent].push({
      ...(matcher ? { matcher } : {}),
      hooks: [
        {
          type: 'command',
          command: serializeProjectScriptCommand(hook, 'gemini', buildName),
          ...(hook.timeoutMs ? { timeout: convertTimeout(hook.timeoutMs, 'gemini') } : {}),
        },
      ],
    });
  }

  return result;
}

/**
 * Generate Windsurf Cascade hook entries.
 *
 * @internal
 */
export function generateWindsurfHooks(
  hooks: HookDefinition[],
  buildName?: string
): Record<string, unknown[]> {
  const result: Record<string, unknown[]> = {};

  for (const hook of applyHookTargetOverrides(hooks, 'windsurf')) {
    if (hook.enabled === false) continue;
    for (const nativeEvent of mapEvents(hook.event)) {
      if (!result[nativeEvent]) result[nativeEvent] = [];

      const command = serializeNativeCwdScriptCommand(hook, 'posix', buildName);
      const powershell = serializeNativeCwdScriptCommand(hook, 'powershell', buildName);
      result[nativeEvent].push({
        command,
        ...(powershell ? { powershell } : {}),
        ...(hook.cwd || hook.script
          ? { working_directory: !hook.cwd || hook.cwd === 'project' ? '.' : hook.cwd }
          : {}),
      });
    }
  }

  return result;
}

/**
 * Generate native Grok Build hook entries.
 *
 * @internal
 */
export function generateGrokHooks(
  hooks: HookDefinition[],
  buildName?: string
): Record<string, unknown[]> {
  const result: Record<string, unknown[]> = {};

  for (const hook of applyHookTargetOverrides(hooks, 'grok')) {
    if (hook.enabled === false) continue;
    const nativeEvent = mapEvent(hook.event, 'grok');
    if (!nativeEvent) continue;

    if (!result[nativeEvent]) result[nativeEvent] = [];
    // Grok does not document a matcher for this event.
    const matcher = hook.event === 'user-prompt-submit' ? undefined : hook.matcher;
    result[nativeEvent].push({
      ...(matcher ? { matcher } : {}),
      hooks: [
        {
          type: 'command',
          command: serializeProjectScriptCommand(hook, 'grok', buildName),
          ...(hook.timeoutMs ? { timeout: convertTimeout(hook.timeoutMs, 'grok') } : {}),
        },
      ],
    });
  }

  return result;
}

/**
 * Generate Codex config.toml hook entries from portable hook definitions.
 *
 * @internal
 */
export function generateCodexHooks(hooks: HookDefinition[], buildName?: string): string {
  const lines: string[] = [];

  for (const hook of applyHookTargetOverrides(hooks, 'codex')) {
    if (hook.enabled === false) continue;
    const nativeEvent = mapEvent(hook.event, 'codex');
    if (!nativeEvent) continue;

    lines.push(`[[hooks.${nativeEvent}]]`);
    const matcher = getEffectiveMatcher(hook, 'codex');
    if (matcher) lines.push(`matcher = "${escapeTomlString(matcher)}"`);
    lines.push(`[[hooks.${nativeEvent}.hooks]]`);
    lines.push('type = "command"');
    const command = serializeGitRootScriptCommand(hook, 'codex', buildName);
    lines.push(`command = "${escapeTomlString(command)}"`);
    const commandWindows = serializePowerShellScriptCommand(hook, 'codex', buildName);
    if (commandWindows) {
      lines.push(`command_windows = "${escapeTomlString(commandWindows)}"`);
    }
    if (hook.timeoutMs) lines.push(`timeout = ${convertTimeout(hook.timeoutMs, 'codex')}`);
    if (hook.statusMessage) {
      lines.push(`statusMessage = "${escapeTomlString(hook.statusMessage)}"`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Generate Codex hooks.json entries from portable hook definitions.
 */
export function generateCodexHookConfig(
  hooks: HookDefinition[],
  buildName?: string
): Record<string, unknown[]> {
  const result: Record<string, unknown[]> = {};

  for (const hook of applyHookTargetOverrides(hooks, 'codex')) {
    if (hook.enabled === false) continue;
    const nativeEvent = mapEvent(hook.event, 'codex');
    if (!nativeEvent) continue;

    const matcher = getEffectiveMatcher(hook, 'codex');
    const command = serializeGitRootScriptCommand(hook, 'codex', buildName);
    const commandWindows = serializePowerShellScriptCommand(hook, 'codex', buildName);
    const handler = {
      type: 'command',
      command,
      ...(commandWindows ? { commandWindows } : {}),
      ...(hook.timeoutMs ? { timeout: convertTimeout(hook.timeoutMs, 'codex') } : {}),
      ...(hook.statusMessage ? { statusMessage: hook.statusMessage } : {}),
    };

    if (!result[nativeEvent]) result[nativeEvent] = [];
    result[nativeEvent].push({
      ...(matcher ? { matcher } : {}),
      hooks: [handler],
    });
  }

  return result;
}

/**
 * Project-local OpenCode plugin path PromptScript owns.
 *
 * @internal
 */
export const OPENCODE_PLUGIN_PATH = '.opencode/plugins/promptscript.ts';

/**
 * Serialized hook rule embedded in the generated OpenCode plugin.
 *
 * @internal
 */
export interface OpenCodeHookRule {
  id: string;
  event: 'tool.execute.before' | 'tool.execute.after';
  matcher?: string;
  command: string[];
  cwd?: string;
  timeoutMs?: number;
}

/**
 * Convert one portable hook to the generated OpenCode runtime contract.
 */
function buildOpenCodeHookRule(hook: HookDefinition): OpenCodeHookRule | null {
  const nativeEvent = mapEvent(hook.event, 'opencode');
  if (nativeEvent !== 'tool.execute.before' && nativeEvent !== 'tool.execute.after') return null;

  const command =
    hook.command ??
    (hook.script
      ? [
          ...getPosixInterpreter(hook.script.interpreter),
          getScriptPathFromNativeCwd(hook),
          ...hook.script.args,
        ]
      : []);
  if (command.length === 0) return null;

  const rule: OpenCodeHookRule = {
    id: hook.id.replace(/[^A-Za-z0-9._-]/g, '-'),
    event: nativeEvent,
    ...(hook.matcher !== undefined ? { matcher: hook.matcher } : {}),
    command,
    ...(hook.cwd !== undefined && hook.cwd !== 'project' ? { cwd: hook.cwd } : {}),
    ...(hook.timeoutMs !== undefined ? { timeoutMs: hook.timeoutMs } : {}),
  };
  return rule;
}

const OPENCODE_PLUGIN_RUNTIME = `
const PAYLOAD_LIMIT_BYTES = 32768;
const DEFAULT_TIMEOUT_MS = 30000;
const KILL_GRACE_MS = 1000;

interface OpenCodePluginContext {
  directory: string;
  worktree?: string;
}

interface OpenCodeToolInput {
  tool?: string;
  sessionID?: string;
  callID?: string;
  args?: unknown;
}

interface OpenCodeToolOutput {
  args?: unknown;
}

interface OpenCodeToolResult {
  title?: unknown;
  output?: unknown;
  metadata?: unknown;
}

interface OpenCodeCompiledRule {
  rule: OpenCodeHookRule;
  matcher: RegExp | null;
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return '{}';
  }
}

function payloadByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

// Keep the payload bounded: drop oversized tool arguments first, then the
// result object, so the command always receives parseable JSON.
function boundedPayload(payload: Record<string, unknown>): string {
  const full = safeStringify(payload);
  if (payloadByteLength(full) <= PAYLOAD_LIMIT_BYTES) return full;
  const withoutArgs = { ...payload, args: '[truncated]' };
  const trimmed = safeStringify(withoutArgs);
  if (payloadByteLength(trimmed) <= PAYLOAD_LIMIT_BYTES) return trimmed;
  const withoutResult = safeStringify({ ...withoutArgs, result: '[truncated]' });
  if (payloadByteLength(withoutResult) <= PAYLOAD_LIMIT_BYTES) return withoutResult;
  return '{"target":"opencode","args":"[truncated]","result":"[truncated]"}';
}

function buildPayload(
  rule: OpenCodeHookRule,
  input: OpenCodeToolInput,
  args: unknown,
  result?: unknown
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    target: 'opencode',
    hook: rule.id,
    event: rule.event === 'tool.execute.before' ? 'pre-tool-use' : 'post-tool-use',
    tool: input.tool,
    args,
    sessionID: input.sessionID,
    callID: input.callID,
    timestamp: new Date().toISOString()
  };
  if (result !== undefined) payload.result = result;
  return payload;
}

// Hooks observe tool execution asynchronously. Failures are logged, and every
// process gets a bounded lifetime so a broken hook cannot disrupt the session.
async function runRule(
  rule: OpenCodeHookRule,
  projectRoot: string,
  payload: string
): Promise<void> {
  try {
    const cwd = rule.cwd ? projectRoot + '/' + rule.cwd : projectRoot;
    const proc = Bun.spawn({
      cmd: rule.command,
      cwd,
      stdin: 'pipe',
      stdout: 'inherit',
      stderr: 'inherit'
    });
    const timeoutMs = rule.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      proc.kill('SIGTERM');
      graceTimer = setTimeout(() => proc.kill('SIGKILL'), KILL_GRACE_MS);
    }, timeoutMs);
    try {
      proc.stdin.write(payload);
      proc.stdin.end();
      const exitCode = await proc.exited;
      if (exitCode !== 0) {
        console.error(
          '[promptscript] opencode hook "' + rule.id + '" exited with code ' + exitCode
        );
      }
    } finally {
      clearTimeout(timer);
      if (graceTimer !== undefined) clearTimeout(graceTimer);
    }
  } catch (error: unknown) {
    console.error('[promptscript] opencode hook "' + rule.id + '" failed:', error);
  }
}

export const PromptScriptHooks = async (context: OpenCodePluginContext) => {
  const projectRoot = context.worktree || context.directory;
  const compiled: OpenCodeCompiledRule[] = [];
  for (const rule of HOOK_RULES) {
    if (rule.matcher === undefined) {
      compiled.push({ rule, matcher: null });
      continue;
    }
    try {
      compiled.push({ rule, matcher: new RegExp(rule.matcher) });
    } catch (error: unknown) {
      console.error(
        '[promptscript] opencode hook "' + rule.id + '" has an invalid matcher:',
        rule.matcher
      );
    }
  }

  return {
    'tool.execute.before': async (input: OpenCodeToolInput, output: OpenCodeToolOutput) => {
      for (const entry of compiled) {
        if (entry.rule.event !== 'tool.execute.before') continue;
        if (entry.matcher !== null && !entry.matcher.test(String(input.tool))) continue;
        void runRule(
          entry.rule,
          projectRoot,
          boundedPayload(buildPayload(entry.rule, input, output.args))
        );
      }
    },
    'tool.execute.after': async (input: OpenCodeToolInput, output: OpenCodeToolResult) => {
      for (const entry of compiled) {
        if (entry.rule.event !== 'tool.execute.after') continue;
        if (entry.matcher !== null && !entry.matcher.test(String(input.tool))) continue;
        const result = {
          title: output.title,
          output: output.output,
          metadata: output.metadata
        };
        void runRule(
          entry.rule,
          projectRoot,
          boundedPayload(buildPayload(entry.rule, input, input.args, result))
        );
      }
    }
  };
};
`;

/**
 * Generate the project-local OpenCode plugin for portable hook definitions.
 *
 * Returns the plugin source, or null when no enabled hook maps to an OpenCode
 * tool execution event. Output is deterministic for equal hook input.
 *
 * @internal
 */
export function generateOpenCodePlugin(hooks: HookDefinition[]): string | null {
  const rules: OpenCodeHookRule[] = [];
  for (const hook of applyHookTargetOverrides(hooks, 'opencode')) {
    if (hook.enabled === false) continue;
    const rule = buildOpenCodeHookRule(hook);
    if (rule) rules.push(rule);
  }
  if (rules.length === 0) return null;

  const serializedRules = rules.map((rule) => JSON.stringify(rule));
  return (
    '// promptscript-generated: opencode-plugin\n' +
    '// Generated by PromptScript - do not edit.\n' +
    '// Recompiling the .promptscript sources rewrites this file; manual edits are discarded.\n' +
    '// Scope: OpenCode fires these hooks for local tool executions only. MCP tool calls,\n' +
    '// some subagent paths, and failed tool calls have no dedicated plugin hook.\n' +
    '// OpenCode tool hooks do not expose model or agent context; payloads omit those fields.\n' +
    '\n' +
    'interface OpenCodeHookRule {\n' +
    '  id: string;\n' +
    "  event: 'tool.execute.before' | 'tool.execute.after';\n" +
    '  matcher?: string;\n' +
    '  command: string[];\n' +
    '  cwd?: string;\n' +
    '  timeoutMs?: number;\n' +
    '}\n' +
    '\n' +
    'const HOOK_RULES: readonly OpenCodeHookRule[] = [\n' +
    serializedRules.map((rule) => '  ' + rule).join(',\n') +
    '\n];\n' +
    OPENCODE_PLUGIN_RUNTIME
  );
}
