import type { ToolHookConfig } from './types.js';
import { isPrsHookEntry, removePromptScriptHooks } from './claude.js';
import { unwrapFactoryHooks, wrapFactoryHooks } from '../../utils/factory-hooks-shape.js';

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

export const factoryConfig: ToolHookConfig = {
  name: 'factory',
  detectPaths: ['.factory'],
  settingsPath: '.factory/hooks.json',
  timeoutUnit: 'seconds',

  generatePreEditHook(prsPath: string): Record<string, unknown> {
    return {
      matcher: 'Create|Edit',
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
      matcher: 'Create|Edit',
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

  // hooks.json is a bare event map. Files written by older versions wrap it in
  // `hooks`; both are read, the bare shape is written.
  mergeIntoSettings(existing: Record<string, unknown>, prsPath: string): Record<string, unknown> {
    const wrapped = wrapFactoryHooks(existing);
    const hooksSection = getHooksSection(wrapped);
    const preToolUse = getHookArray(hooksSection, 'PreToolUse');
    const postToolUse = getHookArray(hooksSection, 'PostToolUse');

    const newPreToolUse = preToolUse.some((entry) => isPrsHookEntry(entry, 'pre-edit'))
      ? preToolUse
      : [...preToolUse, this.generatePreEditHook(prsPath)];

    const newPostToolUse = postToolUse.some((entry) => isPrsHookEntry(entry, 'post-edit'))
      ? postToolUse
      : [...postToolUse, this.generatePostEditHook(prsPath)];

    return unwrapFactoryHooks({
      ...wrapped,
      hooks: {
        ...hooksSection,
        PreToolUse: newPreToolUse,
        PostToolUse: newPostToolUse,
      },
    });
  },

  removeFromSettings(existing: Record<string, unknown>): Record<string, unknown> {
    const wrapped = wrapFactoryHooks(existing);
    const hooksSection = getHooksSection(wrapped);
    const preToolUse = getHookArray(hooksSection, 'PreToolUse');
    const postToolUse = getHookArray(hooksSection, 'PostToolUse');

    return unwrapFactoryHooks({
      ...wrapped,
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
    });
  },
};
