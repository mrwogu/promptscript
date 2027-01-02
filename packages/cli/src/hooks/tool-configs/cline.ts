import type { ToolHookConfig } from './types.js';
import { isPromptScriptHookCommand } from './claude.js';

function isPromptScriptClineHook(content: string, action: 'pre-edit' | 'post-edit'): boolean {
  const lines = content.replaceAll('\r\n', '\n').trimEnd().split('\n');
  if (lines[0] !== '#!/bin/bash') return false;
  const marked = lines[1] === `# promptscript-generated:cline-${action}`;
  if (lines.length !== (marked ? 3 : 2)) return false;
  const command = lines.at(-1)!;
  return !command.includes('#') && isPromptScriptHookCommand(command, action);
}

export const clineConfig: ToolHookConfig = {
  name: 'cline',
  detectPaths: ['.clinerules'],
  settingsPath: '.clinerules/hooks/',
  timeoutUnit: 'n/a',

  generatePreEditHook(prsPath: string): Record<string, unknown> {
    return {
      scriptPath: '.clinerules/hooks/prs-pre-edit.sh',
      content: `#!/bin/bash\n# promptscript-generated:cline-pre-edit\n${prsPath} hook pre-edit`,
    };
  },

  generatePostEditHook(prsPath: string): Record<string, unknown> {
    return {
      scriptPath: '.clinerules/hooks/prs-post-edit.sh',
      content: `#!/bin/bash\n# promptscript-generated:cline-post-edit\n${prsPath} hook post-edit`,
    };
  },

  isOwnedScript(content: string, action: 'pre-edit' | 'post-edit'): boolean {
    return isPromptScriptClineHook(content, action);
  },

  mergeIntoSettings(existing: Record<string, unknown>, _prsPath: string): Record<string, unknown> {
    return existing;
  },

  removeFromSettings(existing: Record<string, unknown>): Record<string, unknown> {
    return existing;
  },
};
