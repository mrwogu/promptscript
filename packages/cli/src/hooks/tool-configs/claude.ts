import type { ToolHookConfig } from './types.js';

const PROMPTSCRIPT_HOOK_COMMAND =
  /^(?:[A-Za-z0-9._~:/\\-]+[\\/])?prs(?:\.cmd)? hook (?:pre-edit|post-edit)(?:\s+# promptscript-generated:[A-Za-z0-9._-]+)?$/;

export function isPromptScriptHookCommand(command: string): boolean {
  return PROMPTSCRIPT_HOOK_COMMAND.test(command.trim());
}

/** Words which can stand before the program of a command: variables, runners, shells. */
const CALL_PREFIX = String.raw`(?:(?:\w+=\S*|env|exec|then|else|do|node|npx(?:\.cmd)?|pnpm|yarn|bunx|dlx|(?:ba|z)?sh\s+-l?c|(?:-p|--package)\s+[^\s-]\S*|-(?!p\s|-package\s)\S*)\s+["']?)*`;
const CALL_NAME = String.raw`(?:prs(?:\.cmd|\.js)?|promptscript|@promptscript[\\/]cli(?:@[\w.-]+)?)`;
/** The program, bare or behind a path, which can have spaces when quoted or absolute. */
const CALL_PROGRAM = String.raw`(?:"(?:[^"]*[\\/])?${CALL_NAME}"|'(?:[^']*[\\/])?${CALL_NAME}'|(?:(?:"[^"]*")?[^\s"']*[\\/]|(?:[A-Za-z]:|~)?[\\/][^"]*[\\/])?${CALL_NAME})`;

/**
 * Whether a command runs `prs hook <action>` in any form, the user's own included.
 * Looser than what may be removed: `install` must not add a second hook next to it.
 */
export function callsPromptScriptHook(command: string): boolean {
  const call = new RegExp(
    String.raw`^\s*(?:\(\s*)?${CALL_PREFIX}${CALL_PROGRAM}["']?\s+hook\s+(?:pre-edit|post-edit)(?![\w-])`
  );
  return command.split(/&&|\|\||[;|&\n]/).some((part) => call.test(part));
}

/** The commands of a hook entry: a group of handlers, one handler, or an argument list. */
export function hookCommands(entry: unknown): string[] {
  if (typeof entry !== 'object' || entry === null) return [];
  const { hooks, command } = entry as Record<string, unknown>;
  if (Array.isArray(hooks)) return hooks.flatMap(hookCommands);
  if (typeof command === 'string') return [command];
  return Array.isArray(command) ? [command.join(' ')] : [];
}

/** Whether an entry already runs one of our hooks, so `install` must not add a second one. */
export function runsPromptScriptHook(entry: unknown): boolean {
  return hookCommands(entry).some(callsPromptScriptHook);
}

/**
 * Returns true if the given hook array entry contains a PromptScript hook
 * command, indicating it was installed by PromptScript.
 */
export function isPrsHookEntry(entry: unknown): boolean {
  if (typeof entry !== 'object' || entry === null) {
    return false;
  }
  const obj = entry as Record<string, unknown>;
  const hooks = obj['hooks'];
  if (!Array.isArray(hooks)) {
    return false;
  }
  return hooks.some((h: unknown) => {
    if (typeof h !== 'object' || h === null) return false;
    const hook = h as Record<string, unknown>;
    return typeof hook['command'] === 'string' && isPromptScriptHookCommand(hook['command']);
  });
}

export function removePromptScriptHooks(entry: unknown): unknown | undefined {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return entry;
  }

  const object = entry as Record<string, unknown>;
  const hooks = object['hooks'];
  if (!Array.isArray(hooks)) {
    return typeof object['command'] === 'string' && isPromptScriptHookCommand(object['command'])
      ? undefined
      : entry;
  }

  const remaining = hooks.filter((hook) => {
    if (typeof hook !== 'object' || hook === null || Array.isArray(hook)) return true;
    const command = (hook as Record<string, unknown>)['command'];
    return typeof command !== 'string' || !isPromptScriptHookCommand(command);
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

    const preAlreadyInstalled = preToolUse.some(isPrsHookEntry);
    const postAlreadyInstalled = postToolUse.some(isPrsHookEntry);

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
          const cleaned = removePromptScriptHooks(entry);
          return cleaned === undefined ? [] : [cleaned];
        }),
        PostToolUse: postToolUse.flatMap((entry) => {
          const cleaned = removePromptScriptHooks(entry);
          return cleaned === undefined ? [] : [cleaned];
        }),
      },
    };
  },
};
