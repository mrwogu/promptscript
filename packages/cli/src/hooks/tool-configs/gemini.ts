import type { ToolHookConfig } from './types.js';
import { removePromptScriptHooks, isPrsHookEntry } from './claude.js';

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

export const geminiConfig: ToolHookConfig = {
  name: 'gemini',
  detectPaths: ['.gemini'],
  settingsPath: '.gemini/settings.json',
  timeoutUnit: 'milliseconds',

  generatePreEditHook(prsPath: string): Record<string, unknown> {
    return {
      matcher: 'write_.*|edit_.*',
      hooks: [
        {
          type: 'command',
          command: `${prsPath} hook pre-edit`,
          timeout: 5000,
        },
      ],
    };
  },

  generatePostEditHook(prsPath: string): Record<string, unknown> {
    return {
      matcher: 'write_.*|edit_.*',
      hooks: [
        {
          type: 'command',
          command: `${prsPath} hook post-edit`,
          timeout: 15000,
        },
      ],
    };
  },

  mergeIntoSettings(existing: Record<string, unknown>, prsPath: string): Record<string, unknown> {
    const hooksSection = getHooksSection(existing);
    const beforeTool = getHookArray(hooksSection, 'BeforeTool');
    const afterTool = getHookArray(hooksSection, 'AfterTool');

    const newBeforeTool = beforeTool.some((entry) => isPrsHookEntry(entry, 'pre-edit'))
      ? beforeTool
      : [...beforeTool, this.generatePreEditHook(prsPath)];

    const newAfterTool = afterTool.some((entry) => isPrsHookEntry(entry, 'post-edit'))
      ? afterTool
      : [...afterTool, this.generatePostEditHook(prsPath)];

    return {
      ...existing,
      hooks: {
        ...hooksSection,
        BeforeTool: newBeforeTool,
        AfterTool: newAfterTool,
      },
    };
  },

  removeFromSettings(existing: Record<string, unknown>): Record<string, unknown> {
    const hooksSection = getHooksSection(existing);
    const beforeTool = getHookArray(hooksSection, 'BeforeTool');
    const afterTool = getHookArray(hooksSection, 'AfterTool');

    return {
      ...existing,
      hooks: {
        ...hooksSection,
        BeforeTool: beforeTool.flatMap((entry) => {
          const cleaned = removePromptScriptHooks(entry, 'pre-edit');
          return cleaned === undefined ? [] : [cleaned];
        }),
        AfterTool: afterTool.flatMap((entry) => {
          const cleaned = removePromptScriptHooks(entry, 'post-edit');
          return cleaned === undefined ? [] : [cleaned];
        }),
      },
    };
  },
};
