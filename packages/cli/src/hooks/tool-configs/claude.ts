import type { ToolHookConfig } from './types.js';

type HookAction = 'pre-edit' | 'post-edit';

// Older versions wrote an absolute CLI path. A relative path belongs to the user.
const INSTALLED_PROGRAM =
  /^(?:prs|(?:[A-Za-z]:)?[\\/](?:[A-Za-z0-9._~:@+/\\-]+[\\/])?(?:prs(?:\.cmd)?|@promptscript[\\/]cli[\\/]bin[\\/]prs\.js))$/;
const INSTALLED_CALL =
  /^(\S+) hook (pre-edit|post-edit)(?:\s+# promptscript-generated:[A-Za-z0-9._-]+)?$/;

export function isPromptScriptHookCommand(command: string, action?: HookAction): boolean {
  const [, program, called] = INSTALLED_CALL.exec(command.trim()) ?? [];
  if (program === undefined || (action !== undefined && called !== action)) return false;
  // The old installer fell back to bare prs for temporary package manager paths.
  if (program.includes('pnpm') || /node_modules[\\/]\.bin[\\/]/.test(program)) return false;
  return INSTALLED_PROGRAM.test(program);
}

/** Words which can stand before the program of a command: variables, runners, shells. */
const CALL_PREFIX = String.raw`(?:(?:\w+=\S*|env|exec|then|else|do|node|npx(?:\.cmd)?|pnpm|yarn|bunx|dlx|(?:ba|z)?sh\s+-l?c|(?:-p|--package)\s+[^\s-]\S*|-(?!p\s|-package\s)\S*)\s+["']?)*`;
const CALL_NAME = String.raw`(?:prs(?:\.cmd|\.js)?|promptscript|@promptscript[\\/]cli(?:@[\w.-]+)?)`;
/** The program, bare or behind a path, which can have spaces when quoted or absolute. */
const CALL_PROGRAM = String.raw`(?:"(?:[^"]*[\\/])?${CALL_NAME}"|'(?:[^']*[\\/])?${CALL_NAME}'|(?:(?:"[^"]*")?[^\s"']*[\\/]|(?:[A-Za-z]:|~)?[\\/][^"]*[\\/])?${CALL_NAME})`;

// Only the argument of a shell's -c flag is itself a command list.
const SHELL_SCRIPT = new RegExp(
  String.raw`^\s*(?:\(\s*)?${CALL_PREFIX}(?:ba|z)?sh\s+-l?c\s+(?:'([^']*)'|"((?:\\.|[^"\\])*)")(?=$|[\s)])`
);

/**
 * Whether a command runs `prs hook <action>` in any form, the user's own included.
 * Looser than what may be removed: `install` must not add a second hook next to it.
 */
export function callsPromptScriptHook(command: string, action?: HookAction): boolean {
  const call = new RegExp(
    String.raw`^\s*(?:\(\s*)?${CALL_PREFIX}${CALL_PROGRAM}["']?\s+hook\s+${action ?? '(?:pre-edit|post-edit)'}(?=$|[\s)"'<>])`
  );
  const matches = (part: string): boolean => {
    const script = SHELL_SCRIPT.exec(part);
    if (!script) return call.test(part);
    // A double-quoted script can escape its inner quotes in the outer shell.
    const body = script[1] ?? script[2]!.replace(/\\(["\\$`])/g, '$1');
    return callsPromptScriptHook(body, action);
  };
  // A quoted or escaped separator is part of an argument, not another command. A `#` which starts
  // a word comments out the rest of its line.
  let start = 0;
  const tokens = /\\.|'[^']*'|"(?:\\.|[^"\\])*"|(?<![^\s;|&()])#.*|[;|&\n]/g;
  for (const token of command.matchAll(tokens)) {
    if (!';|&\n'.includes(token[0])) continue;
    if (matches(command.slice(start, token.index))) return true;
    start = token.index + 1;
  }
  return matches(command.slice(start));
}

/** The commands of a hook entry: a group of handlers, one handler, or an argument list. */
export function hookCommands(entry: unknown): string[] {
  if (typeof entry !== 'object' || entry === null) return [];
  const { hooks, command } = entry as Record<string, unknown>;
  if (Array.isArray(hooks)) return hooks.flatMap(hookCommands);
  if (typeof command === 'string') return [command];
  return Array.isArray(command) ? [command.join(' ')] : [];
}

export function isPrsHookEntry(entry: unknown, action?: HookAction): boolean {
  return hookCommands(entry).some((command) => callsPromptScriptHook(command, action));
}

export function removePromptScriptHooks(entry: unknown, action?: HookAction): unknown {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return entry;
  }

  const object = entry as Record<string, unknown>;
  const hooks = object['hooks'];
  if (!Array.isArray(hooks)) {
    return typeof object['command'] === 'string' &&
      isPromptScriptHookCommand(object['command'], action)
      ? undefined
      : entry;
  }

  const remaining = hooks.filter((hook) => {
    if (typeof hook !== 'object' || hook === null || Array.isArray(hook)) return true;
    const command = (hook as Record<string, unknown>)['command'];
    return typeof command !== 'string' || !isPromptScriptHookCommand(command, action);
  });
  if (remaining.length === hooks.length) return entry;
  // A field which install does not write belongs to the user, so its group stays
  const isOnlyOurs = Object.keys(object).every((field) => field === 'matcher' || field === 'hooks');
  if (remaining.length === 0 && isOnlyOurs) return undefined;
  return { ...object, hooks: remaining };
}

function getHooksSection(existing: Record<string, unknown>): Record<string, unknown> {
  const hooks = existing['hooks'];
  if (typeof hooks === 'object' && hooks !== null && !Array.isArray(hooks)) {
    return hooks as Record<string, unknown>;
  }
  return {};
}

function getHookArray(hooksSection: Record<string, unknown>, key: string): unknown[] {
  const arr = hooksSection[key];
  return Array.isArray(arr) ? arr : [];
}

export const claudeConfig: ToolHookConfig = {
  name: 'claude',
  detectPaths: ['.claude'],
  settingsPath: '.claude/settings.json',
  timeoutUnit: 'seconds',

  generatePreEditHook(prsPath: string): Record<string, unknown> {
    return {
      matcher: 'Edit|Write',
      hooks: [
        {
          type: 'command',
          command: `${prsPath} hook pre-edit`,
          timeout: 5,
          statusMessage: 'PromptScript: checking generated files...',
        },
      ],
    };
  },

  generatePostEditHook(prsPath: string): Record<string, unknown> {
    return {
      matcher: 'Edit|Write',
      hooks: [
        {
          type: 'command',
          command: `${prsPath} hook post-edit`,
          timeout: 15,
          statusMessage: 'PromptScript: compiling...',
        },
      ],
    };
  },

  mergeIntoSettings(existing: Record<string, unknown>, prsPath: string): Record<string, unknown> {
    const hooksSection = getHooksSection(existing);
    const preToolUse = getHookArray(hooksSection, 'PreToolUse');
    const postToolUse = getHookArray(hooksSection, 'PostToolUse');

    const preAlreadyInstalled = preToolUse.some((entry) => isPrsHookEntry(entry, 'pre-edit'));
    const postAlreadyInstalled = postToolUse.some((entry) => isPrsHookEntry(entry, 'post-edit'));

    const newPreToolUse = preAlreadyInstalled
      ? preToolUse
      : [...preToolUse, this.generatePreEditHook(prsPath)];

    const newPostToolUse = postAlreadyInstalled
      ? postToolUse
      : [...postToolUse, this.generatePostEditHook(prsPath)];

    return {
      ...existing,
      hooks: {
        ...hooksSection,
        PreToolUse: newPreToolUse,
        PostToolUse: newPostToolUse,
      },
    };
  },

  removeFromSettings(existing: Record<string, unknown>): Record<string, unknown> {
    const hooksSection = getHooksSection(existing);
    const preToolUse = getHookArray(hooksSection, 'PreToolUse');
    const postToolUse = getHookArray(hooksSection, 'PostToolUse');

    return {
      ...existing,
      hooks: {
        ...hooksSection,
        PreToolUse: preToolUse.flatMap((entry) => {
          const cleaned = removePromptScriptHooks(entry, 'pre-edit');
          return cleaned === undefined ? [] : [cleaned];
        }),
        PostToolUse: postToolUse.flatMap((entry) => {
          const cleaned = removePromptScriptHooks(entry, 'post-edit');
          return cleaned === undefined ? [] : [cleaned];
        }),
      },
    };
  },
};
