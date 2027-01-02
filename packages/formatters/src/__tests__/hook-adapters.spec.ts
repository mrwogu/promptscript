import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractHooks,
  formatHookOwnershipMarker,
  generateClaudeHooks,
  hookMarkerBelongsToBuild,
  parseHookOwnershipMarker,
  generateCodexHooks,
  generateCodexHookConfig,
  generateCursorHooks,
  generateFactoryHooks,
  generateGeminiHooks,
  generateGitHubHooks,
  generateGrokHooks,
  generateOpenCodePlugin,
  generateVSCodeHooks,
  generateWindsurfHooks,
  getEnabledHookScriptResources,
  getHookCompatibilityWarnings,
  mapEvent,
  convertTimeout,
  OPENCODE_PLUGIN_PATH,
  type HookDefinition,
  type HookTarget,
} from '../hook-adapters.js';
import {
  HOOK_CAPABILITIES,
  HOOK_RUNTIME_CAPABILITIES,
  type HookCapability,
  type Value,
} from '@promptscript/core';

function makeLoc() {
  return { file: 'test.prs', line: 1, column: 0 };
}

function makeHooksBlock(hooks: Record<string, Record<string, Value>>) {
  return {
    content: {
      type: 'ObjectContent',
      properties: hooks,
      loc: makeLoc(),
    },
  };
}

interface GeneratedHookInput {
  tool: string;
  sessionID: string;
  callID: string;
  args?: unknown;
}

interface GeneratedHookOutput {
  args?: unknown;
  title?: unknown;
  output?: unknown;
  metadata?: unknown;
}

interface GeneratedPluginHooks {
  'tool.execute.before': (input: GeneratedHookInput, output: GeneratedHookOutput) => Promise<void>;
  'tool.execute.after': (input: GeneratedHookInput, output: GeneratedHookOutput) => Promise<void>;
}

interface GeneratedSubprocess {
  stdin: {
    write(value: string): void;
    end(): void;
  };
  exited: Promise<number>;
  kill(signal: string): void;
}

type GeneratedPluginFactory = (context: { directory: string }) => Promise<GeneratedPluginHooks>;

async function loadGeneratedPlugin(
  source: string,
  spawn: (options: unknown) => GeneratedSubprocess
): Promise<GeneratedPluginHooks> {
  const exportsObject: Record<string, unknown> = {};
  const compiled = transpileModule(source, {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(compiled, {
    exports: exportsObject,
    module: { exports: exportsObject },
    Bun: { spawn },
    console,
    TextEncoder,
    setTimeout,
    clearTimeout,
  });
  const factory = exportsObject['PromptScriptHooks'];
  if (typeof factory !== 'function') {
    throw new Error('Generated OpenCode plugin did not export PromptScriptHooks');
  }
  return (factory as GeneratedPluginFactory)({ directory: '/repo' });
}

describe('hook-adapters', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('hook ownership markers', () => {
    it('keeps the unscoped marker for a top-level compile', () => {
      expect(formatHookOwnershipMarker('protect')).toBe('# promptscript-generated:protect');
      expect(parseHookOwnershipMarker('echo hi # promptscript-generated:protect')).toEqual({
        hookId: 'protect',
      });
    });

    it('encodes build names so prefix-similar and special names stay distinct', () => {
      expect(formatHookOwnershipMarker('lint', 'app')).toBe(
        '# promptscript-generated:build:app:lint'
      );
      expect(formatHookOwnershipMarker('lint', 'app-web')).toBe(
        '# promptscript-generated:build:app-web:lint'
      );
      expect(formatHookOwnershipMarker('lint', 'my build')).toBe(
        '# promptscript-generated:build:my%20build:lint'
      );
      expect(
        parseHookOwnershipMarker('echo hi # promptscript-generated:build:my%20build:lint')
      ).toEqual({ hookId: 'lint', buildName: 'my build' });
      expect(
        hookMarkerBelongsToBuild('echo hi # promptscript-generated:build:app:lint', 'app')
      ).toBe(true);
      expect(
        hookMarkerBelongsToBuild('echo hi # promptscript-generated:build:app-web:lint', 'app')
      ).toBe(false);
      expect(hookMarkerBelongsToBuild('echo hi # promptscript-generated:lint', 'app')).toBe(false);
      expect(hookMarkerBelongsToBuild('echo hi # promptscript-generated:lint')).toBe(true);
    });

    it('treats an empty build name as a top-level compile', () => {
      expect(formatHookOwnershipMarker('lint', '')).toBe('# promptscript-generated:lint');
      expect(hookMarkerBelongsToBuild('echo hi # promptscript-generated:lint', '')).toBe(true);
      expect(hookMarkerBelongsToBuild('echo hi # promptscript-generated:build:app:lint', '')).toBe(
        false
      );
    });

    it('writes a scoped marker when a build name is given', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          check: { event: 'pre-tool-use', command: ['echo', 'ok'] },
        })
      );
      const entry = (
        generateClaudeHooks(hooks, 'app web')['PreToolUse'] as Record<string, unknown>[]
      )[0]!;
      const command = (entry['hooks'] as Record<string, unknown>[])[0]!['command'] as string;
      expect(command).toBe('echo ok # promptscript-generated:build:app%20web:check');
    });
  });

  describe('extractHooks', () => {
    it('should extract a valid hook definition', () => {
      const block = makeHooksBlock({
        'protect-generated': {
          event: 'pre-tool-use',
          matcher: 'Edit|Write',
          command: ['prs', 'hook', 'pre-edit'],
          cwd: 'project',
          timeoutMs: 5000,
          statusMessage: 'Checking generated files',
          continueOnFailure: false,
          enabled: true,
          targets: {
            vscode: {
              matcher: 'run_in_terminal',
              event: 'post-tool-use',
              timeoutMs: 15000,
              statusMessage: 'Running terminal hook',
              continueOnFailure: true,
              cwd: 'scripts',
              enabled: false,
            },
          },
        },
      });
      const hooks = extractHooks(block);
      expect(hooks).toHaveLength(1);
      expect(hooks[0]!.id).toBe('protect-generated');
      expect(hooks[0]!.event).toBe('pre-tool-use');
      expect(hooks[0]!.matcher).toBe('Edit|Write');
      expect(hooks[0]!.command).toEqual(['prs', 'hook', 'pre-edit']);
      expect(hooks[0]!.cwd).toBe('project');
      expect(hooks[0]!.timeoutMs).toBe(5000);
      expect(hooks[0]!.statusMessage).toBe('Checking generated files');
      expect(hooks[0]!.continueOnFailure).toBe(false);
      expect(hooks[0]!.enabled).toBe(true);
      expect(hooks[0]!.targets?.vscode).toEqual({
        matcher: 'run_in_terminal',
        event: 'post-tool-use',
        timeoutMs: 15000,
        statusMessage: 'Running terminal hook',
        continueOnFailure: true,
        cwd: 'scripts',
        enabled: false,
      });
    });

    it('should skip entries without event', () => {
      const block = makeHooksBlock({
        bad: { command: ['prs', 'hook'] },
      });
      expect(extractHooks(block)).toHaveLength(0);
    });

    it('should skip entries without command', () => {
      const block = makeHooksBlock({
        bad: { event: 'pre-tool-use' },
      });
      expect(extractHooks(block)).toHaveLength(0);
    });

    it('should extract a portable script definition', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          check: {
            event: 'post-tool-use',
            script: {
              path: '.promptscript/scripts/check file.py',
              interpreter: 'python3',
              args: ['--strict'],
            },
          },
        })
      );

      expect(hooks[0]!.script).toEqual({
        path: '.promptscript/scripts/check file.py',
        interpreter: 'python3',
        args: ['--strict'],
      });
      expect(hooks[0]!.command).toBeUndefined();
    });

    it('should return empty for non-object content', () => {
      const block = { content: { type: 'TextContent' } };
      expect(extractHooks(block as never)).toHaveLength(0);
    });

    it('should skip entries with an empty command array', () => {
      const block = makeHooksBlock({
        empty: { event: 'pre-tool-use', command: [] },
        valid: { event: 'pre-tool-use', command: ['prs', 'hook', 'pre-edit'] },
      });
      const hooks = extractHooks(block);
      expect(hooks).toHaveLength(1);
      expect(hooks[0]!.id).toBe('valid');
    });

    it('should skip entries whose command filters down to no string arguments', () => {
      const block = makeHooksBlock({
        'non-strings': { event: 'pre-tool-use', command: [1, null] as unknown as Value },
      });
      expect(extractHooks(block)).toHaveLength(0);
    });

    it('should ignore malformed script and target override values', () => {
      const block = makeHooksBlock({
        malformedScript: {
          event: 'pre-tool-use',
          script: { path: 42, interpreter: null } as unknown as Value,
        },
        malformedTargets: {
          event: 'pre-tool-use',
          command: ['echo', 'check'],
          targets: {
            vscode: null,
            cursor: [],
            claude: { matcher: 42, timeoutMs: 'slow' },
          } as unknown as Value,
        },
      });

      const hooks = extractHooks(block);
      expect(hooks).toHaveLength(1);
      expect(hooks[0]!.targets).toEqual({ claude: {} });
    });
  });

  describe('mapEvent', () => {
    it('should map pre-tool-use to Claude PreToolUse', () => {
      expect(mapEvent('pre-tool-use', 'claude')).toBe('PreToolUse');
    });

    it('should map post-tool-use to Claude PostToolUse', () => {
      expect(mapEvent('post-tool-use', 'claude')).toBe('PostToolUse');
    });

    it('should map session-start to Claude SessionStart', () => {
      expect(mapEvent('session-start', 'claude')).toBe('SessionStart');
    });

    it('should map setup to Claude Setup', () => {
      expect(mapEvent('setup', 'claude')).toBe('Setup');
    });

    it('should map pre-tool-use to Codex PreToolUse', () => {
      expect(mapEvent('pre-tool-use', 'codex')).toBe('PreToolUse');
    });

    it('should map pre-tool-use to Cursor preToolUse', () => {
      expect(mapEvent('pre-tool-use', 'cursor')).toBe('preToolUse');
    });

    it('should map post-tool-use to Factory PostToolUse', () => {
      expect(mapEvent('post-tool-use', 'factory')).toBe('PostToolUse');
    });

    it('should reject unsupported Factory subagent-start', () => {
      expect(mapEvent('subagent-start', 'factory')).toBeNull();
    });

    it('should map stop to GitHub agentStop', () => {
      expect(mapEvent('stop', 'github')).toBe('agentStop');
    });

    it('should map pre-tool-use to VS Code PreToolUse', () => {
      expect(mapEvent('pre-tool-use', 'vscode')).toBe('PreToolUse');
    });

    it.each([
      ['claude', 'PreToolUse'],
      ['cursor', 'preToolUse'],
      ['codex', 'PreToolUse'],
      ['factory', 'PreToolUse'],
      ['gemini', 'BeforeTool'],
      ['windsurf', 'pre_run_command'],
      ['vscode', 'PreToolUse'],
      ['github', null],
      ['grok', null],
      ['opencode', null],
    ] as const)(
      'should map pre-terminal-command for %s without overstating coverage',
      (target, event) => {
        expect(mapEvent('pre-terminal-command', target)).toBe(event);
      }
    );

    it('should map OpenCode tool events only', () => {
      expect(mapEvent('pre-tool-use', 'opencode')).toBe('tool.execute.before');
      expect(mapEvent('post-tool-use', 'opencode')).toBe('tool.execute.after');
      expect(mapEvent('session-start', 'opencode')).toBeNull();
      expect(mapEvent('setup', 'opencode')).toBeNull();
      expect(mapEvent('subagent-start', 'opencode')).toBeNull();
      expect(mapEvent('notification', 'opencode')).toBeNull();
      expect(mapEvent('stop', 'opencode')).toBeNull();
    });
  });

  describe('convertTimeout', () => {
    it('should convert ms to seconds for Claude', () => {
      expect(convertTimeout(5000, 'claude')).toBe(5);
    });

    it('should convert ms to seconds for Cursor', () => {
      expect(convertTimeout(15000, 'cursor')).toBe(15);
    });

    it('should convert ms to seconds for Codex', () => {
      expect(convertTimeout(5000, 'codex')).toBe(5);
    });

    it('should convert ms to seconds for Factory', () => {
      expect(convertTimeout(15000, 'factory')).toBe(15);
    });

    it('should round sub-second timeouts up to one second', () => {
      expect(convertTimeout(100, 'factory')).toBe(1);
      expect(convertTimeout(100, 'github')).toBe(1);
    });

    it('should convert milliseconds to seconds for VS Code', () => {
      expect(convertTimeout(15000, 'vscode')).toBe(15);
    });

    it('should preserve timeout units for unknown targets', () => {
      expect(convertTimeout(1500, 'unknown' as HookTarget)).toBe(1500);
    });

    it('should preserve milliseconds for Gemini and Windsurf', () => {
      expect(convertTimeout(1500, 'gemini')).toBe(1500);
      expect(convertTimeout(1500, 'windsurf')).toBe(1500);
    });

    it('should preserve milliseconds for OpenCode plugins', () => {
      expect(convertTimeout(1500, 'opencode')).toBe(1500);
    });
  });

  describe('generateClaudeHooks', () => {
    it('should use the native terminal matcher by default and allow an override', () => {
      const hooks: HookDefinition[] = [
        {
          id: 'default',
          event: 'pre-terminal-command',
          command: ['echo', 'default'],
        },
        {
          id: 'override',
          event: 'pre-terminal-command',
          command: ['echo', 'override'],
          targets: { claude: { matcher: 'CustomShell' } },
        },
      ];

      expect(generateClaudeHooks(hooks)['PreToolUse']).toEqual([
        expect.objectContaining({ matcher: 'Bash' }),
        expect.objectContaining({ matcher: 'CustomShell' }),
      ]);
    });

    it('should generate PreToolUse hook entry', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          protect: {
            event: 'pre-tool-use',
            matcher: 'Edit|Write',
            command: ['prs', 'hook', 'pre-edit'],
            timeoutMs: 5000,
          },
        })
      );
      const result = generateClaudeHooks(hooks);
      expect(result['PreToolUse']).toBeDefined();
      expect(result['PreToolUse']).toHaveLength(1);
    });

    it('should skip disabled hooks', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          disabled: {
            event: 'pre-tool-use',
            command: ['prs', 'hook'],
            enabled: false,
          },
        })
      );
      const result = generateClaudeHooks(hooks);
      expect(Object.keys(result)).toHaveLength(0);
    });

    it('should preserve command argument boundaries', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          test: {
            event: 'pre-tool-use',
            command: ['python3', 'scripts/check file.py', '--label=hello world'],
          },
        })
      );
      const result = generateClaudeHooks(hooks);
      const preToolUse = result['PreToolUse'] as unknown[] | undefined;
      expect(preToolUse).toBeDefined();
      const entry = preToolUse![0] as Record<string, unknown>;
      const hookArr = entry['hooks'] as Record<string, unknown>[];
      expect(hookArr[0]!['command']).toBe(
        "python3 'scripts/check file.py' '--label=hello world' # promptscript-generated:test"
      );
    });

    it('should execute project-relative hooks from the Claude project root', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          test: {
            event: 'pre-tool-use',
            command: ['python3', '.promptscript/scripts/check.py'],
            cwd: 'tools/hook scripts',
          },
        })
      );
      const result = generateClaudeHooks(hooks);
      const entry = (result['PreToolUse'] as Record<string, unknown>[])[0]!;
      const hook = (entry['hooks'] as Record<string, unknown>[])[0]!;

      expect(hook['command']).toBe(
        "if [ -z \"${CLAUDE_PROJECT_DIR:-}\" ]; then printf '%s\\n' 'PromptScript claude hook requires non-empty CLAUDE_PROJECT_DIR.' >&2; exit 2; fi; cd \"${CLAUDE_PROJECT_DIR}\"/'tools/hook scripts' && python3 .promptscript/scripts/check.py # promptscript-generated:test"
      );
    });
  });

  describe('generateCodexHooks', () => {
    it('should generate TOML hook sections', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          protect: {
            event: 'pre-tool-use',
            matcher: 'Edit|Write',
            command: ['prs', 'hook', 'pre-edit'],
            timeoutMs: 5000,
          },
        })
      );
      const toml = generateCodexHooks(hooks);
      expect(toml).toContain('[[hooks.PreToolUse]]');
      expect(toml).toContain('[[hooks.PreToolUse.hooks]]');
      expect(toml).toContain('type = "command"');
      expect(toml).toContain('command = "prs hook pre-edit # promptscript-generated:protect"');
      expect(toml).toContain(
        "command_windows = \"& 'prs' 'hook' 'pre-edit' # promptscript-generated:protect\""
      );
      expect(toml).toContain('matcher = "Edit|Write"');
      expect(toml).toContain('timeout = 5');
    });

    it('should skip disabled hooks', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          disabled: {
            event: 'pre-tool-use',
            command: ['prs', 'hook'],
            enabled: false,
          },
        })
      );
      const toml = generateCodexHooks(hooks);
      expect(toml.trim()).toBe('');
    });

    it('should preserve command argument boundaries for Codex', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          check: {
            event: 'post-tool-use',
            command: ['python3', 'scripts/check file.py', '--label=hello world'],
          },
        })
      );

      expect(generateCodexHooks(hooks)).toContain(
        "command = \"python3 'scripts/check file.py' '--label=hello world' # promptscript-generated:check\""
      );
    });

    it('should include statusMessage in Claude hooks', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          'status-hook': {
            event: 'pre-tool-use',
            command: ['prs', 'hook'],
            statusMessage: 'Running pre-tool hook',
          },
        })
      );
      const claudeHooks = generateClaudeHooks(hooks);
      expect(claudeHooks).toBeDefined();
      // Verify statusMessage is included somewhere in the structure
      const json = JSON.stringify(claudeHooks);
      expect(json).toContain('statusMessage');
      expect(json).toContain('Running pre-tool hook');
    });
  });

  describe('generateCursorHooks', () => {
    it('should match each name of the terminal tool by default and allow an override', () => {
      const hooks: HookDefinition[] = [
        { id: 'default', event: 'pre-terminal-command', command: ['echo', 'default'] },
        {
          id: 'override',
          event: 'pre-terminal-command',
          command: ['echo', 'override'],
          targets: { cursor: { matcher: 'CustomShell' } },
        },
      ];

      const { preToolUse } = generateCursorHooks(hooks)['hooks'] as Record<string, unknown>;

      expect(preToolUse).toEqual([
        expect.objectContaining({ matcher: 'Shell|run_terminal_cmd' }),
        expect.objectContaining({ matcher: 'CustomShell' }),
      ]);
    });

    it('should generate enabled hooks with Cursor options', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          active: {
            event: 'pre-tool-use',
            matcher: 'Edit|Write',
            command: ['python3', 'scripts/check file.py', '--label=hello world'],
            timeoutMs: 5000,
            statusMessage: 'Checking files',
            continueOnFailure: true,
          },
          disabled: {
            event: 'pre-tool-use',
            command: ['prs', 'hook'],
            enabled: false,
          },
        })
      );

      expect(generateCursorHooks(hooks)).toEqual({
        version: 1,
        hooks: {
          preToolUse: [
            {
              matcher: 'Edit|Write',
              command:
                "python3 'scripts/check file.py' '--label=hello world' # promptscript-generated:active",
              timeout: 5,
            },
          ],
        },
      });
    });

    it('should extract command and script target overrides', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          check: {
            event: 'post-tool-use',
            command: ['node', 'base.mjs'],
            targets: {
              factory: {
                command: ['node', 'factory check.mjs', '--strict mode'],
              },
              github: {
                script: {
                  path: '.promptscript/scripts/github check.py',
                  interpreter: 'python3',
                  args: ['--strict mode'],
                },
              },
            },
          },
        })
      );

      expect(hooks[0]!.targets?.factory?.command).toEqual([
        'node',
        'factory check.mjs',
        '--strict mode',
      ]);
      expect(hooks[0]!.targets?.github?.script).toEqual({
        path: '.promptscript/scripts/github check.py',
        interpreter: 'python3',
        args: ['--strict mode'],
      });
    });
  });

  describe('generateFactoryHooks', () => {
    it('should use Execute for terminal commands and allow a native matcher override', () => {
      const hooks: HookDefinition[] = [
        {
          id: 'default',
          event: 'pre-terminal-command',
          command: ['echo', 'default'],
        },
        {
          id: 'override',
          event: 'pre-terminal-command',
          command: ['echo', 'override'],
          targets: { factory: { matcher: 'CustomExecute' } },
        },
      ];

      expect(generateFactoryHooks(hooks)['PreToolUse']).toEqual([
        expect.objectContaining({ matcher: 'Execute' }),
        expect.objectContaining({ matcher: 'CustomExecute' }),
      ]);
    });

    it('should inherit the base executable when a target does not replace it', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          check: {
            event: 'pre-tool-use',
            command: ['node', 'base hook.mjs'],
            targets: {
              factory: { matcher: 'Edit' },
            },
          },
        })
      );

      expect(generateFactoryHooks(hooks)['PreToolUse']![0]).toEqual({
        matcher: 'Edit',
        hooks: [
          {
            type: 'command',
            command: "node 'base hook.mjs' # promptscript-generated:check",
          },
        ],
      });
    });

    it('should replace a base script with a target command', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          check: {
            event: 'pre-tool-use',
            script: {
              path: '.promptscript/scripts/base.py',
              interpreter: 'python3',
            },
            targets: {
              factory: {
                command: ['node', 'factory check.mjs', '--strict mode'],
              },
            },
          },
        })
      );

      expect(generateFactoryHooks(hooks)).toEqual({
        PreToolUse: [
          {
            matcher: '.*',
            hooks: [
              {
                type: 'command',
                command: "node 'factory check.mjs' '--strict mode' # promptscript-generated:check",
              },
            ],
          },
        ],
      });
    });

    it('should generate enabled hooks with Factory options', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          active: {
            event: 'pre-tool-use',
            command: ['prs', 'hook', 'pre-edit'],
            timeoutMs: 5000,
            statusMessage: 'Checking files',
          },
          disabled: {
            event: 'pre-tool-use',
            command: ['prs', 'hook'],
            enabled: false,
          },
        })
      );

      expect(generateFactoryHooks(hooks)).toEqual({
        PreToolUse: [
          {
            matcher: '.*',
            hooks: [
              {
                type: 'command',
                command: 'prs hook pre-edit # promptscript-generated:active',
                timeout: 5,
              },
            ],
          },
        ],
      });
    });

    it('should quote Factory command arguments for the shell', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          quoted: {
            event: 'pre-tool-use',
            command: ['python3', 'scripts/check file.py', "it's safe; echo"],
          },
        })
      );

      expect(generateFactoryHooks(hooks)).toEqual({
        PreToolUse: [
          {
            matcher: '.*',
            hooks: [
              {
                type: 'command',
                command:
                  "python3 'scripts/check file.py' 'it'\"'\"'s safe; echo' # promptscript-generated:quoted",
              },
            ],
          },
        ],
      });
    });

    it('should execute Factory hooks from a project-relative working directory', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          rooted: {
            event: 'pre-tool-use',
            command: ['python3', '.promptscript/scripts/check.py'],
            cwd: 'tools/hook scripts',
          },
        })
      );

      expect(generateFactoryHooks(hooks)).toEqual({
        PreToolUse: [
          {
            matcher: '.*',
            hooks: [
              {
                type: 'command',
                command:
                  "if [ -z \"${FACTORY_PROJECT_DIR:-}\" ]; then printf '%s\\n' 'PromptScript factory hook requires non-empty FACTORY_PROJECT_DIR.' >&2; exit 2; fi; cd \"$FACTORY_PROJECT_DIR\"/'tools/hook scripts' && python3 .promptscript/scripts/check.py # promptscript-generated:rooted",
              },
            ],
          },
        ],
      });
    });

    it('should omit disabled and unsupported Factory hooks', () => {
      expect(
        generateFactoryHooks([
          { id: 'unsupported', event: 'subagent-start', command: ['echo', 'agent'] },
          { id: 'disabled', event: 'pre-tool-use', command: ['echo', 'disabled'], enabled: false },
        ])
      ).toEqual({});
    });

    it('should omit a hook disabled for Factory', () => {
      expect(
        generateFactoryHooks([
          {
            id: 'disabled',
            event: 'pre-tool-use',
            command: ['echo', 'base'],
            targets: { factory: { command: ['echo', 'factory'], enabled: false } },
          },
        ])
      ).toEqual({});
    });
  });

  describe('generateVSCodeHooks', () => {
    it('should emit the best-effort terminal matcher by default', () => {
      const hooks: HookDefinition[] = [
        {
          id: 'terminal',
          event: 'pre-terminal-command',
          command: ['echo', 'terminal'],
          targets: { vscode: {} },
        },
      ];

      expect(generateVSCodeHooks(hooks)['PreToolUse']![0]).toEqual(
        expect.objectContaining({ matcher: 'run_in_terminal' })
      );
    });

    it('should apply target overrides and emit the VS Code contract', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          terminal: {
            event: 'pre-tool-use',
            matcher: 'Execute',
            command: ['prs', 'hook', 'pre-edit'],
            timeoutMs: 5000,
            targets: {
              vscode: {
                command: ['node', 'VS Code hook.mjs', '--label=hello world'],
                matcher: 'run_in_terminal',
                timeoutMs: 15000,
              },
            },
          },
        })
      );

      expect(generateVSCodeHooks(hooks)).toEqual({
        PreToolUse: [
          {
            type: 'command',
            command:
              "node 'VS Code hook.mjs' '--label=hello world' # promptscript-generated:terminal",
            windows:
              "& 'node' 'VS Code hook.mjs' '--label=hello world' # promptscript-generated:terminal",
            matcher: 'run_in_terminal',
            timeout: 15,
          },
        ],
      });
    });

    it('pins repository scripts to the VS Code workspace cwd', () => {
      const hooks: HookDefinition[] = [
        {
          id: 'script',
          event: 'pre-tool-use',
          script: {
            path: '.promptscript/scripts/check.py',
            interpreter: 'python3',
            args: [],
          },
        },
      ];

      expect(generateVSCodeHooks(hooks)['PreToolUse']![0]).toMatchObject({
        command: 'python3 .promptscript/scripts/check.py # promptscript-generated:script',
        windows: "& 'py' '-3' '.promptscript/scripts/check.py' # promptscript-generated:script",
        cwd: '.',
      });
    });

    it.each([
      ['project', '.'],
      ['tools/hooks', 'tools/hooks'],
    ])('maps VS Code cwd %s to %s', (cwd, expected) => {
      const hooks: HookDefinition[] = [
        {
          id: 'command',
          event: 'pre-tool-use',
          command: ['node', 'check.mjs'],
          cwd,
        },
      ];

      expect(generateVSCodeHooks(hooks)['PreToolUse']![0]).toMatchObject({
        cwd: expected,
      });
    });

    it('handles a defensive commandless hook entry', () => {
      const hook: HookDefinition = {
        id: 'commandless',
        event: 'pre-tool-use',
      };

      expect(generateVSCodeHooks([hook])).toEqual({
        PreToolUse: [
          {
            type: 'command',
            command: ' # promptscript-generated:commandless',
            windows: '&  # promptscript-generated:commandless',
          },
        ],
      });
      expect(generateCursorHooks([hook])).toEqual({
        version: 1,
        hooks: {
          preToolUse: [
            {
              matcher: '.*',
              command: ' # promptscript-generated:commandless',
              timeout: 10,
            },
          ],
        },
      });
    });

    it('should omit disabled and unsupported VS Code hooks', () => {
      expect(
        generateVSCodeHooks([
          { id: 'unsupported', event: 'notification', command: ['echo', 'notice'] },
          { id: 'disabled', event: 'pre-tool-use', command: ['echo', 'disabled'], enabled: false },
        ])
      ).toEqual({});
    });
  });

  describe('generateGitHubHooks', () => {
    it('should replace a base command with a target script on Unix and Windows', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          check: {
            event: 'pre-tool-use',
            command: ['node', 'base.mjs'],
            targets: {
              github: {
                script: {
                  path: '.promptscript/scripts/GitHub check.py',
                  interpreter: 'python3',
                  args: ['--label=hello world'],
                },
              },
            },
          },
        })
      );

      expect(generateGitHubHooks(hooks)).toEqual({
        preToolUse: [
          {
            type: 'command',
            bash: "python3 '.promptscript/scripts/GitHub check.py' '--label=hello world' # promptscript-generated:check",
            powershell:
              "& 'py' '-3' '.promptscript/scripts/GitHub check.py' '--label=hello world' # promptscript-generated:check",
            cwd: '.',
          },
        ],
      });
    });

    it('should generate current versioned repository hook entries', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          active: {
            event: 'pre-tool-use',
            matcher: 'edit|create',
            command: ['prs', 'hook', 'pre-edit'],
            cwd: 'project',
            timeoutMs: 5000,
          },
          stopped: {
            event: 'stop',
            matcher: 'ignored',
            command: ['prs', 'hook', 'stop'],
          },
          disabled: {
            event: 'post-tool-use',
            command: ['prs', 'hook'],
            enabled: false,
          },
        })
      );

      expect(generateGitHubHooks(hooks)).toEqual({
        preToolUse: [
          {
            type: 'command',
            bash: 'prs hook pre-edit # promptscript-generated:active',
            powershell: "& 'prs' 'hook' 'pre-edit' # promptscript-generated:active",
            cwd: '.',
            matcher: 'edit|create',
            timeoutSec: 5,
          },
        ],
        agentStop: [
          {
            type: 'command',
            bash: 'prs hook stop # promptscript-generated:stopped',
            powershell: "& 'prs' 'hook' 'stop' # promptscript-generated:stopped",
          },
        ],
      });
    });

    it('should omit the PowerShell command for Unix-only script interpreters', () => {
      const result = generateGitHubHooks([
        {
          id: 'shell',
          event: 'pre-tool-use',
          script: {
            path: '.promptscript/scripts/check.sh',
            interpreter: 'bash',
            args: [],
          },
        },
      ]);

      expect(result['preToolUse']![0]).toEqual({
        type: 'command',
        bash: 'bash .promptscript/scripts/check.sh # promptscript-generated:shell',
        cwd: '.',
      });
    });

    it('should quote GitHub command arguments for each shell', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          quoted: {
            event: 'pre-tool-use',
            command: ['python3', 'scripts/check file.py', "it's safe; echo", '--%', '@name'],
          },
        })
      );

      expect(generateGitHubHooks(hooks)).toEqual({
        preToolUse: [
          {
            type: 'command',
            bash: "python3 'scripts/check file.py' 'it'\"'\"'s safe; echo' --% @name # promptscript-generated:quoted",
            powershell:
              "& 'python3' 'scripts/check file.py' 'it''s safe; echo' '--%' '@name' # promptscript-generated:quoted",
          },
        ],
      });
    });

    it('should emit a project-relative GitHub working directory', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          rooted: {
            event: 'pre-tool-use',
            command: ['python3', '.promptscript/scripts/check.py'],
            cwd: 'tools/hook scripts',
          },
        })
      );

      expect(generateGitHubHooks(hooks)).toEqual({
        preToolUse: [
          {
            type: 'command',
            bash: 'python3 .promptscript/scripts/check.py # promptscript-generated:rooted',
            powershell:
              "& 'python3' '.promptscript/scripts/check.py' # promptscript-generated:rooted",
            cwd: 'tools/hook scripts',
          },
        ],
      });
    });
  });

  describe('getEnabledHookScriptResources', () => {
    it('should include effective base and target scripts without duplicates', () => {
      const hook: HookDefinition = {
        id: 'check',
        event: 'pre-tool-use',
        script: {
          path: '.promptscript/scripts/base.mjs',
          interpreter: 'node',
          args: [],
        },
        targets: {
          factory: {
            matcher: 'Edit',
          },
          github: {
            script: {
              path: '.promptscript/scripts/github.py',
              interpreter: 'python3',
              args: [],
            },
          },
          vscode: {
            command: ['node', 'vscode.mjs'],
          },
        },
      };

      expect(getEnabledHookScriptResources(hook).map((script) => script.path)).toEqual([
        '.promptscript/scripts/base.mjs',
        '.promptscript/scripts/github.py',
      ]);
    });

    it('should include inherited scripts for re-enabled targets only', () => {
      const hook: HookDefinition = {
        id: 'check',
        event: 'pre-tool-use',
        enabled: false,
        script: {
          path: '.promptscript/scripts/base.mjs',
          interpreter: 'node',
          args: [],
        },
        targets: {
          factory: { enabled: true },
          github: {
            enabled: false,
            script: {
              path: '.promptscript/scripts/disabled.py',
              interpreter: 'python3',
              args: [],
            },
          },
        },
      };

      expect(getEnabledHookScriptResources(hook).map((script) => script.path)).toEqual([
        '.promptscript/scripts/base.mjs',
      ]);
    });
  });

  describe('portable repository-local scripts', () => {
    const environmentGuard = (target: string, variable: string, exitCode = 1): string =>
      `if [ -z "\${${variable}:-}" ]; then printf '%s\\n' 'PromptScript ${target} hook requires non-empty ${variable}.' >&2; exit ${exitCode}; fi; `;
    const gitRootGuard = (target: string, exitCode = 1): string => {
      const failure = `printf '%s\\n' 'PromptScript ${target} hook requires a Git worktree project root.' >&2; exit ${exitCode}`;
      return `PROMPTSCRIPT_PROJECT_ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { ${failure}; }; case "$PROMPTSCRIPT_PROJECT_ROOT" in *[![:space:]]*) ;; *) ${failure} ;; esac; `;
    };
    const hooks = extractHooks(
      makeHooksBlock({
        validate: {
          event: 'post-tool-use',
          matcher: 'Edit|Write',
          script: {
            path: '.promptscript/scripts/check file.py',
            interpreter: 'python3',
            args: ['--label=hello world'],
          },
          cwd: 'tools/hook scripts',
          timeoutMs: 1501,
        },
      })
    );

    it('generates a Claude project-root invocation', () => {
      const entry = (generateClaudeHooks(hooks)['PostToolUse'] as Record<string, unknown>[])[0]!;
      const handler = (entry['hooks'] as Record<string, unknown>[])[0]!;

      expect(handler).toEqual({
        type: 'command',
        command: `${environmentGuard('claude', 'CLAUDE_PROJECT_DIR', 2)}cd "\${CLAUDE_PROJECT_DIR}"/'tools/hook scripts' && python3 "\${CLAUDE_PROJECT_DIR}"/'.promptscript/scripts/check file.py' '--label=hello world' # promptscript-generated:validate`,
        timeout: 2,
      });
    });

    it('generates current Cursor versioned hooks', () => {
      const result = generateCursorHooks(hooks) as {
        hooks: Record<string, Record<string, unknown>[]>;
      };

      expect(result.hooks['postToolUse']![0]).toEqual({
        matcher: 'Edit|Write',
        command: `${gitRootGuard('cursor')}cd "$PROMPTSCRIPT_PROJECT_ROOT"/'tools/hook scripts' && python3 "$PROMPTSCRIPT_PROJECT_ROOT"/'.promptscript/scripts/check file.py' '--label=hello world' # promptscript-generated:validate`,
        timeout: 2,
      });
    });

    it('generates a Factory project-root invocation', () => {
      const entry = generateFactoryHooks(hooks)['PostToolUse']![0] as Record<string, unknown>;
      const handler = (entry['hooks'] as Record<string, unknown>[])[0]!;

      expect(handler['command']).toBe(
        `${environmentGuard('factory', 'FACTORY_PROJECT_DIR', 2)}cd "$FACTORY_PROJECT_DIR"/'tools/hook scripts' && python3 "$FACTORY_PROJECT_DIR"/'.promptscript/scripts/check file.py' '--label=hello world' # promptscript-generated:validate`
      );
      expect(handler['timeout']).toBe(2);
    });

    it('generates GitHub Unix and Windows commands with native cwd', () => {
      expect(generateGitHubHooks(hooks)['postToolUse']![0]).toEqual({
        type: 'command',
        bash: "python3 '../../.promptscript/scripts/check file.py' '--label=hello world' # promptscript-generated:validate",
        powershell:
          "& 'py' '-3' '../../.promptscript/scripts/check file.py' '--label=hello world' # promptscript-generated:validate",
        cwd: 'tools/hook scripts',
        matcher: 'Edit|Write',
        timeoutSec: 2,
      });
    });

    it('generates current Codex nested TOML with Windows override', () => {
      const toml = generateCodexHooks(hooks);

      expect(toml).toContain('[[hooks.PostToolUse]]');
      expect(toml).toContain('[[hooks.PostToolUse.hooks]]');
      expect(toml).toContain('timeout = 2');
      expect(toml).toContain('command_windows = ');
      expect(toml).toContain('git rev-parse --show-toplevel');
      expect(toml).toContain('.promptscript/scripts/check file.py');
    });

    it('generates Gemini project-root hooks', () => {
      const entry = generateGeminiHooks(hooks)['AfterTool']![0] as Record<string, unknown>;
      const handler = (entry['hooks'] as Record<string, unknown>[])[0]!;

      expect(handler).toEqual({
        type: 'command',
        command: `${environmentGuard('gemini', 'GEMINI_PROJECT_DIR')}cd "$GEMINI_PROJECT_DIR"/'tools/hook scripts' && python3 "$GEMINI_PROJECT_DIR"/'.promptscript/scripts/check file.py' '--label=hello world' # promptscript-generated:validate`,
        timeout: 1501,
      });
    });

    it('generates each equivalent Windsurf tool event', () => {
      const result = generateWindsurfHooks(hooks);

      expect(Object.keys(result)).toEqual([
        'post_read_code',
        'post_write_code',
        'post_run_command',
        'post_mcp_tool_use',
      ]);
      expect(result['post_write_code']![0]).toEqual({
        command:
          "python3 '../../.promptscript/scripts/check file.py' '--label=hello world' # promptscript-generated:validate",
        powershell:
          "& 'py' '-3' '../../.promptscript/scripts/check file.py' '--label=hello world' # promptscript-generated:validate",
        working_directory: 'tools/hook scripts',
      });
    });

    it('omits unsupported Windsurf events', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          startup: {
            event: 'session-start',
            command: ['echo', 'startup'],
          },
        })
      );

      expect(generateWindsurfHooks(hooks)).toEqual({});
    });

    it('omits disabled Windsurf and Gemini hooks', () => {
      const hooks: HookDefinition[] = [
        { id: 'disabled', event: 'post-tool-use', command: ['echo', 'disabled'], enabled: false },
        { id: 'unsupported-gemini', event: 'subagent-start', command: ['echo', 'agent'] },
      ];

      expect(generateWindsurfHooks(hooks)).toEqual({});
      expect(generateGeminiHooks(hooks)).toEqual({});
    });

    it('generates Codex status messages', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          status: {
            event: 'post-tool-use',
            command: ['echo', 'status'],
            statusMessage: 'Running status hook',
          },
        })
      );

      expect(generateCodexHooks(hooks)).toContain('statusMessage = "Running status hook"');
    });

    it('generates native Grok project hooks', () => {
      const entry = generateGrokHooks(hooks)['PostToolUse']![0] as Record<string, unknown>;
      const handler = (entry['hooks'] as Record<string, unknown>[])[0]!;

      expect(handler).toEqual({
        type: 'command',
        command: `${environmentGuard('grok', 'GROK_WORKSPACE_ROOT')}cd "$GROK_WORKSPACE_ROOT"/'tools/hook scripts' && python3 "$GROK_WORKSPACE_ROOT"/'.promptscript/scripts/check file.py' '--label=hello world' # promptscript-generated:validate`,
        timeout: 2,
      });
    });

    it('escapes special characters in Codex TOML hook fields', () => {
      const special = extractHooks(
        makeHooksBlock({
          escaped: {
            event: 'pre-tool-use',
            matcher: 'Edit"Write',
            command: ['echo', 'value'],
            statusMessage: 'line one\nline two',
          },
        })
      );

      const toml = generateCodexHooks(special);
      expect(toml).toContain('matcher = "Edit\\"Write"');
      expect(toml).toContain('statusMessage = "line one\\nline two"');
    });

    it('omits unsupported and disabled Codex hooks', () => {
      const hooks: HookDefinition[] = [
        { id: 'unsupported', event: 'notification', command: ['echo', 'notice'] },
        { id: 'disabled', event: 'pre-tool-use', command: ['echo', 'disabled'], enabled: false },
      ];

      expect(generateCodexHooks(hooks)).toBe('');
      expect(generateCodexHookConfig(hooks)).toEqual({});
    });

    it('generates Codex JSON config for project and root script hooks', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          project: {
            event: 'pre-tool-use',
            matcher: 'Edit',
            script: {
              path: 'scripts/project hook.js',
              interpreter: 'node',
              args: ['--check'],
            },
            cwd: 'project',
            timeoutMs: 2500,
            statusMessage: 'Checking project',
          },
          root: {
            event: 'post-tool-use',
            script: {
              path: 'scripts/root.py',
              interpreter: 'python3',
              args: [],
            },
          },
          shell: {
            event: 'session-start',
            script: {
              path: 'scripts/start.sh',
              interpreter: 'bash',
              args: [],
            },
          },
        })
      );

      const config = generateCodexHookConfig(hooks);
      expect(config['PreToolUse']![0]).toMatchObject({
        matcher: 'Edit',
        hooks: [
          {
            type: 'command',
            command: expect.stringContaining('scripts/project hook.js'),
            commandWindows: expect.stringContaining(
              'Set-Location -LiteralPath $promptscriptProjectRoot -ErrorAction Stop'
            ),
            timeout: 3,
            statusMessage: 'Checking project',
          },
        ],
      });
      expect(config['PostToolUse']![0]).toMatchObject({
        hooks: [
          {
            type: 'command',
            command: expect.stringContaining('scripts/root.py'),
            commandWindows: expect.stringContaining('git rev-parse --show-toplevel'),
          },
        ],
      });
      expect(config['SessionStart']![0]).toMatchObject({
        hooks: [
          {
            type: 'command',
            command: expect.stringContaining('scripts/start.sh'),
          },
        ],
      });
      const sessionStart = config['SessionStart']![0] as {
        hooks: Record<string, unknown>[];
      };
      expect(sessionStart.hooks[0]).not.toHaveProperty('commandWindows');
    });

    it('guards project-relative command resources before command execution', () => {
      const rooted: HookDefinition[] = [
        {
          id: 'rooted',
          event: 'pre-tool-use',
          command: ['node', 'check file.mjs'],
          cwd: 'tools/hook scripts',
        },
      ];

      const claudeEntry = generateClaudeHooks(rooted)['PreToolUse'] as Array<{
        hooks: Array<{ command: string }>;
      }>;
      expect(claudeEntry[0]!.hooks[0]!.command).toBe(
        `${environmentGuard('claude', 'CLAUDE_PROJECT_DIR', 2)}cd "\${CLAUDE_PROJECT_DIR}"/'tools/hook scripts' && node 'check file.mjs' # promptscript-generated:rooted`
      );

      const cursor = generateCursorHooks(rooted) as {
        hooks: { preToolUse: Array<{ command: string }> };
      };
      expect(cursor.hooks.preToolUse[0]!.command).toBe(
        `${gitRootGuard('cursor', 2)}cd "$PROMPTSCRIPT_PROJECT_ROOT"/'tools/hook scripts' && node 'check file.mjs' # promptscript-generated:rooted`
      );

      const codex = generateCodexHookConfig(rooted)['PreToolUse']![0] as {
        hooks: Array<{ command: string; commandWindows: string }>;
      };
      expect(codex.hooks[0]!.command).toBe(
        `${gitRootGuard('codex', 2)}cd "$PROMPTSCRIPT_PROJECT_ROOT"/'tools/hook scripts' && node 'check file.mjs' # promptscript-generated:rooted`
      );
      expect(codex.hooks[0]!.commandWindows).toContain(
        '$promptscriptProjectRoot = git rev-parse --show-toplevel 2>$null; if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($promptscriptProjectRoot))'
      );
      expect(codex.hooks[0]!.commandWindows).toContain(
        "Set-Location -LiteralPath (Join-Path $promptscriptProjectRoot 'tools/hook scripts') -ErrorAction Stop; & 'node' 'check file.mjs'"
      );
      expect(codex.hooks[0]!.commandWindows).toMatch(
        /exit 2 \}; Set-Location.*& 'node'.*# promptscript-generated:rooted$/
      );
    });

    it('fails closed with exit 2 for pre-tool events', () => {
      const rooted = (event: HookDefinition['event']): HookDefinition[] => [
        { id: 'rooted', event, command: ['node', 'check.mjs'], cwd: 'project' },
      ];
      const claudeCommand = (event: HookDefinition['event'], nativeEvent: string): string => {
        const entry = generateClaudeHooks(rooted(event))[nativeEvent] as Array<{
          hooks: Array<{ command: string }>;
        }>;
        return entry[0]!.hooks[0]!.command;
      };

      expect(claudeCommand('pre-terminal-command', 'PreToolUse')).toContain(
        environmentGuard('claude', 'CLAUDE_PROJECT_DIR', 2)
      );
      expect(claudeCommand('stop', 'Stop')).toContain(
        environmentGuard('claude', 'CLAUDE_PROJECT_DIR')
      );
      expect(claudeCommand('session-start', 'SessionStart')).toContain(
        environmentGuard('claude', 'CLAUDE_PROJECT_DIR')
      );

      const gemini = generateGeminiHooks(rooted('pre-tool-use'))['BeforeTool']![0] as {
        hooks: Array<{ command: string }>;
      };
      expect(gemini.hooks[0]!.command).toContain(
        environmentGuard('gemini', 'GEMINI_PROJECT_DIR', 2)
      );
      const grok = generateGrokHooks(rooted('pre-tool-use'))['PreToolUse']![0] as {
        hooks: Array<{ command: string }>;
      };
      expect(grok.hooks[0]!.command).toContain(environmentGuard('grok', 'GROK_WORKSPACE_ROOT', 2));
    });

    it('exits 2 on post-tool-use only for claude and factory', () => {
      const rooted = (event: HookDefinition['event']): HookDefinition[] => [
        { id: 'rooted', event, command: ['node', 'check.mjs'], cwd: 'project' },
      ];
      const firstCommand = (config: Record<string, unknown>, nativeEvent: string): string =>
        (config[nativeEvent] as Array<{ hooks: Array<{ command: string }> }>)[0]!.hooks[0]!.command;

      expect(firstCommand(generateClaudeHooks(rooted('post-tool-use')), 'PostToolUse')).toContain(
        environmentGuard('claude', 'CLAUDE_PROJECT_DIR', 2)
      );
      expect(firstCommand(generateFactoryHooks(rooted('post-tool-use')), 'PostToolUse')).toContain(
        environmentGuard('factory', 'FACTORY_PROJECT_DIR', 2)
      );

      expect(firstCommand(generateGeminiHooks(rooted('post-tool-use')), 'AfterTool')).toContain(
        environmentGuard('gemini', 'GEMINI_PROJECT_DIR')
      );
      expect(firstCommand(generateGrokHooks(rooted('post-tool-use')), 'PostToolUse')).toContain(
        environmentGuard('grok', 'GROK_WORKSPACE_ROOT')
      );
      expect(
        firstCommand(generateCodexHookConfig(rooted('post-tool-use')), 'PostToolUse')
      ).toContain(gitRootGuard('codex'));
      expect(firstCommand(generateClaudeHooks(rooted('stop')), 'Stop')).toContain(
        environmentGuard('claude', 'CLAUDE_PROJECT_DIR')
      );
      expect(firstCommand(generateFactoryHooks(rooted('stop')), 'Stop')).toContain(
        environmentGuard('factory', 'FACTORY_PROJECT_DIR')
      );
    });

    it('uses the event after target overrides to pick the guard exit code', () => {
      const hooks: HookDefinition[] = [
        {
          id: 'rooted',
          event: 'stop',
          command: ['node', 'check.mjs'],
          cwd: 'project',
          targets: { factory: { event: 'post-tool-use' } },
        },
      ];

      const factory = generateFactoryHooks(hooks)['PostToolUse']![0] as {
        hooks: Array<{ command: string }>;
      };
      expect(factory.hooks[0]!.command).toContain(
        environmentGuard('factory', 'FACTORY_PROJECT_DIR', 2)
      );
      const claude = generateClaudeHooks(hooks)['Stop'] as Array<{
        hooks: Array<{ command: string }>;
      }>;
      expect(claude[0]!.hooks[0]!.command).toContain(
        environmentGuard('claude', 'CLAUDE_PROJECT_DIR')
      );
    });

    it('does not resolve a project root for commands without cwd', () => {
      const unrooted: HookDefinition[] = [
        {
          id: 'unrooted',
          event: 'pre-tool-use',
          command: ['node', 'check.mjs'],
        },
      ];

      const claudeEntry = generateClaudeHooks(unrooted)['PreToolUse'] as Array<{
        hooks: Array<{ command: string }>;
      }>;
      expect(claudeEntry[0]!.hooks[0]!.command).toBe(
        'node check.mjs # promptscript-generated:unrooted'
      );
      const cursor = generateCursorHooks(unrooted) as {
        hooks: { preToolUse: Array<{ command: string }> };
      };
      expect(cursor.hooks.preToolUse[0]!.command).toBe(
        'node check.mjs # promptscript-generated:unrooted'
      );
      const codex = generateCodexHookConfig(unrooted)['PreToolUse']![0] as {
        hooks: Array<{ command: string; commandWindows: string }>;
      };
      expect(codex.hooks[0]).toMatchObject({
        command: 'node check.mjs # promptscript-generated:unrooted',
        commandWindows: "& 'node' 'check.mjs' # promptscript-generated:unrooted",
      });
    });

    it('quotes script paths and metacharacter arguments for Unix and Windows', () => {
      const special = extractHooks(
        makeHooksBlock({
          safe: {
            event: 'pre-tool-use',
            script: {
              path: '.promptscript/scripts/check file.mjs',
              interpreter: 'node',
              args: ["it's $safe; & echo"],
            },
          },
        })
      );

      expect(generateGitHubHooks(special)['preToolUse']![0]).toEqual({
        type: 'command',
        bash: `node '.promptscript/scripts/check file.mjs' 'it'"'"'s $safe; & echo' # promptscript-generated:safe`,
        powershell:
          "& 'node' '.promptscript/scripts/check file.mjs' 'it''s $safe; & echo' # promptscript-generated:safe",
        cwd: '.',
      });
    });

    it('uses the Deno run subcommand on Unix and Windows', () => {
      const deno = extractHooks(
        makeHooksBlock({
          deno: {
            event: 'pre-tool-use',
            script: {
              path: '.promptscript/scripts/check.ts',
              interpreter: 'deno',
            },
          },
        })
      );

      expect(generateGitHubHooks(deno)['preToolUse']![0]).toMatchObject({
        bash: 'deno run .promptscript/scripts/check.ts # promptscript-generated:deno',
        powershell: "& 'deno' 'run' '.promptscript/scripts/check.ts' # promptscript-generated:deno",
      });
    });
  });

  it('keeps native capability event metadata aligned with adapters', () => {
    const targets = [
      'claude',
      'cursor',
      'codex',
      'factory',
      'github',
      'gemini',
      'windsurf',
      'grok',
    ] as const;
    const events = [
      'pre-terminal-command',
      'pre-tool-use',
      'post-tool-use',
      'session-start',
      'setup',
      'user-prompt-submit',
      'subagent-start',
      'notification',
      'stop',
    ] as const;

    for (const target of targets) {
      expect(HOOK_CAPABILITIES[target].events).toEqual(
        events.filter((event) => mapEvent(event, target) !== null)
      );
    }

    expect(mapEvent('user-prompt-submit', 'opencode')).toBeNull();
    expect(HOOK_CAPABILITIES.opencode.events).not.toContain('user-prompt-submit');

    for (const target of [...targets, 'vscode'] as const) {
      if (mapEvent('pre-terminal-command', target)) {
        const capability: HookCapability = HOOK_RUNTIME_CAPABILITIES[target];
        expect(capability.terminal).toBeDefined();
      }
    }
  });

  describe('getHookCompatibilityWarnings', () => {
    it('reports terminal coverage without warning for guaranteed targets', () => {
      const hooks: HookDefinition[] = [
        {
          id: 'terminal',
          event: 'pre-terminal-command',
          command: ['echo', 'terminal'],
          targets: { vscode: {} },
        },
      ];

      for (const target of ['claude', 'codex', 'factory', 'windsurf'] as const) {
        expect(getHookCompatibilityWarnings(hooks, target)).toEqual([]);
      }
      for (const target of ['cursor', 'gemini', 'vscode'] as const) {
        expect(getHookCompatibilityWarnings(hooks, target)).toEqual([
          expect.objectContaining({
            code: 'PS4002',
            message: expect.stringContaining('best-effort coverage'),
          }),
        ]);
      }
      for (const target of ['github', 'grok'] as const) {
        expect(getHookCompatibilityWarnings(hooks, target)).toEqual([
          expect.objectContaining({
            code: 'PS4002',
            message: expect.stringContaining('cannot guarantee and will omit'),
          }),
        ]);
      }
    });

    it('warns when Factory cannot represent an event or field', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          agent: {
            event: 'subagent-start',
            command: ['echo', 'agent'],
          },
          status: {
            event: 'stop',
            command: ['echo', 'done'],
            statusMessage: 'Stopping',
            continueOnFailure: true,
          },
        })
      );

      expect(
        getHookCompatibilityWarnings(hooks, 'factory').map((warning) => warning.message)
      ).toEqual([
        'Hook "agent" uses event "subagent-start", which factory cannot represent and will omit.',
        'Hook "status" uses statusMessage, which factory cannot represent and will omit.',
        'Hook "status" uses continueOnFailure, which factory cannot represent and will omit.',
      ]);
    });

    it('warns for GitHub matcher and cloud-agent limitations', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          stop: {
            event: 'stop',
            matcher: 'agent',
            command: ['echo', 'done'],
          },
          notify: {
            event: 'notification',
            command: ['echo', 'notice'],
          },
        })
      );

      expect(getHookCompatibilityWarnings(hooks, 'github')).toEqual([
        {
          code: 'PS4002',
          message: 'Hook "stop" uses matcher with "stop", which GitHub ignores.',
          suggestion: 'Remove matcher or use a GitHub event that supports matcher filtering.',
        },
        {
          code: 'PS4002',
          message:
            'Hook "notify" uses notification, which Copilot CLI supports but GitHub Copilot cloud agent does not fire.',
          suggestion: 'Use notification hooks only when Copilot CLI coverage is sufficient.',
        },
      ]);
    });

    it.each(['cursor', 'codex'] as const)(
      'guards %s command cwd without a project-root warning',
      (target) => {
        const hooks = extractHooks(
          makeHooksBlock({
            rooted: {
              event: 'post-tool-use',
              command: ['python3', '.promptscript/scripts/check.py'],
              cwd: 'project',
              statusMessage: 'Checking',
              continueOnFailure: true,
            },
          })
        );

        expect(
          getHookCompatibilityWarnings(hooks, target).map((warning) => warning.message)
        ).toEqual(
          target === 'cursor'
            ? [
                'Hook "rooted" uses statusMessage, which cursor cannot represent and will omit.',
                'Hook "rooted" uses continueOnFailure, which cursor cannot represent and will omit.',
              ]
            : ['Hook "rooted" uses continueOnFailure, which codex cannot represent and will omit.']
        );
      }
    );

    it.each(['github', 'windsurf'] as const)('reports the %s native cwd guarantee', (target) => {
      const hooks: HookDefinition[] = [
        {
          id: 'rooted',
          event: 'post-tool-use',
          script: {
            path: '.promptscript/scripts/check.py',
            interpreter: 'python3',
            args: [],
          },
        },
      ];

      expect(getHookCompatibilityWarnings(hooks, target)).toContainEqual({
        code: 'PS4002',
        message: `Hook "rooted" relies on ${target} native cwd, so PromptScript cannot independently guarantee project-root execution.`,
        suggestion: `Ensure ${target} provides the configured repository cwd before running the hook.`,
      });
    });

    it('reports the VS Code workspace cwd guarantee', () => {
      const hooks: HookDefinition[] = [
        {
          id: 'rooted',
          event: 'post-tool-use',
          cwd: 'project',
          command: ['node', 'check.mjs'],
        },
      ];

      expect(getHookCompatibilityWarnings(hooks, 'vscode')).toContainEqual({
        code: 'PS4002',
        message:
          'Hook "rooted" relies on vscode workspace cwd, so PromptScript cannot independently guarantee project-root execution.',
        suggestion: 'Ensure vscode provides the configured repository cwd before running the hook.',
      });
    });

    it('warns when a Windows-capable target cannot invoke a shell interpreter', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          shell: {
            event: 'post-tool-use',
            script: {
              path: '.promptscript/scripts/check.sh',
              interpreter: 'bash',
            },
          },
        })
      );

      expect(
        getHookCompatibilityWarnings(hooks, 'github').map((warning) => warning.message)
      ).toContain(
        'Hook "shell" uses interpreter "bash", which github cannot invoke natively on Windows.'
      );
    });

    it('warns when Windsurf cannot represent timeoutMs', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          timed: {
            event: 'post-tool-use',
            matcher: 'Execute',
            command: ['node', 'check.mjs'],
            timeoutMs: 5000,
          },
        })
      );

      expect(getHookCompatibilityWarnings(hooks, 'windsurf')).toContainEqual({
        code: 'PS4002',
        message: 'Hook "timed" uses timeoutMs, which Windsurf cannot represent and will omit.',
        suggestion: 'Enforce a timeout inside the hook script when required.',
      });
      expect(getHookCompatibilityWarnings(hooks, 'windsurf')).toContainEqual({
        code: 'PS4002',
        message: 'Hook "timed" uses matcher, which Windsurf cannot represent and will ignore.',
        suggestion: 'Filter the received hook payload inside the script.',
      });
    });

    it('warns when cloud targets ignore matchers for unsupported events', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          stop: {
            event: 'stop',
            matcher: 'agent',
            command: ['echo', 'done'],
          },
        })
      );

      expect(getHookCompatibilityWarnings(hooks, 'gemini')).toContainEqual(
        expect.objectContaining({
          message: 'Hook "stop" uses matcher with "stop", which gemini ignores.',
        })
      );
    });

    it('reports unsupported OpenCode events without warning on supported fields', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          check: {
            event: 'pre-tool-use',
            matcher: 'edit|write',
            command: ['node', 'check.mjs'],
            cwd: 'project',
            timeoutMs: 5000,
          },
          notify: {
            event: 'session-start',
            command: ['echo', 'start'],
          },
          chatty: {
            event: 'pre-tool-use',
            command: ['echo', 'check'],
            statusMessage: 'Checking',
          },
        })
      );

      const messages = getHookCompatibilityWarnings(hooks, 'opencode').map(
        (warning) => warning.message
      );

      // timeoutMs, matcher, and cwd are representable by the generated plugin.
      expect(messages).not.toContain(
        'Hook "check" uses timeoutMs, which opencode cannot represent and will omit.'
      );
      expect(messages).not.toContain(
        'Hook "check" relies on opencode native cwd, so PromptScript cannot independently guarantee project-root execution.'
      );
      expect(messages).toContain(
        'Hook "notify" uses event "session-start", which opencode cannot represent and will omit.'
      );
      expect(messages).toContain(
        'Hook "chatty" uses statusMessage, which opencode cannot represent and will omit.'
      );
    });
  });

  describe('generateOpenCodePlugin', () => {
    it('exposes the deterministic project-local plugin path', () => {
      expect(OPENCODE_PLUGIN_PATH).toBe('.opencode/plugins/promptscript.ts');
    });

    it('emits a rule per supported tool event with all portable fields', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          validate: {
            event: 'pre-tool-use',
            matcher: 'edit|write',
            command: ['node', '.promptscript/scripts/check.mjs', '--strict'],
            cwd: 'tools/hooks',
            timeoutMs: 30000,
          },
          capture: {
            event: 'post-tool-use',
            command: ['prs', 'capture'],
          },
        })
      );

      const plugin = generateOpenCodePlugin(hooks)!;
      expect(plugin).toContain(
        '{"id":"validate","event":"tool.execute.before","matcher":"edit|write","command":["node",".promptscript/scripts/check.mjs","--strict"],"cwd":"tools/hooks","timeoutMs":30000}'
      );
      expect(plugin).toContain(
        '{"id":"capture","event":"tool.execute.after","command":["prs","capture"]}'
      );
    });

    it('compiles a portable script into an interpreted command', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          validate: {
            event: 'post-tool-use',
            script: {
              path: '.promptscript/scripts/check file.py',
              interpreter: 'python3',
              args: ['--label=hello world'],
            },
            cwd: 'project',
          },
          fetch: {
            event: 'pre-tool-use',
            script: {
              path: '.promptscript/scripts/fetch.ts',
              interpreter: 'deno',
              args: [],
            },
          },
        })
      );

      const plugin = generateOpenCodePlugin(hooks)!;
      // cwd "project" normalizes away because the plugin already spawns from
      // the project root.
      expect(plugin).toContain(
        '{"id":"validate","event":"tool.execute.after","command":["python3",".promptscript/scripts/check file.py","--label=hello world"]}'
      );
      expect(plugin).toContain(
        '{"id":"fetch","event":"tool.execute.before","command":["deno","run",".promptscript/scripts/fetch.ts"]}'
      );
    });

    it('resolves portable scripts from a nested hook cwd', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          validate: {
            event: 'pre-tool-use',
            script: {
              path: '.promptscript/scripts/check.py',
              interpreter: 'python3',
              args: [],
            },
            cwd: 'tools/hooks',
          },
        })
      );

      const plugin = generateOpenCodePlugin(hooks)!;

      expect(plugin).toContain(
        '"command":["python3","../../.promptscript/scripts/check.py"],"cwd":"tools/hooks"'
      );
    });

    it('skips disabled hooks and hooks without a representable event', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          off: {
            event: 'pre-tool-use',
            command: ['node', 'off.mjs'],
            enabled: false,
          },
          session: {
            event: 'session-start',
            command: ['echo', 'start'],
          },
          on: {
            event: 'pre-tool-use',
            command: ['node', 'on.mjs'],
          },
        })
      );

      const plugin = generateOpenCodePlugin(hooks)!;
      expect(plugin).toContain('"id":"on"');
      expect(plugin).not.toContain('"id":"off"');
      expect(plugin).not.toContain('"id":"session"');
    });

    it('returns null when no hook can be emitted', () => {
      const unsupported = extractHooks(
        makeHooksBlock({
          session: { event: 'stop', command: ['echo', 'done'] },
        })
      );
      expect(generateOpenCodePlugin(unsupported)).toBeNull();

      const allDisabled = extractHooks(
        makeHooksBlock({
          off: { event: 'pre-tool-use', command: ['node', 'off.mjs'], enabled: false },
        })
      );
      expect(generateOpenCodePlugin(allDisabled)).toBeNull();
    });

    it('applies opencode target overrides', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          check: {
            event: 'pre-tool-use',
            command: ['node', 'base.mjs'],
            targets: {
              opencode: {
                command: ['node', 'opencode check.mjs', '--strict mode'],
              },
            },
          },
          skipped: {
            event: 'post-tool-use',
            command: ['node', 'skipped.mjs'],
            targets: {
              opencode: { enabled: false },
            },
          },
        })
      );

      const plugin = generateOpenCodePlugin(hooks)!;
      expect(plugin).toContain('"command":["node","opencode check.mjs","--strict mode"]');
      expect(plugin).not.toContain('"id":"skipped"');
    });

    it('keeps command quoting safe through JSON serialization', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          tricky: {
            event: 'pre-tool-use',
            command: ['node', 'check file.mjs', '--label="hello world"', "it's", 'back\\slash'],
          },
        })
      );

      const plugin = generateOpenCodePlugin(hooks)!;
      // The rule is valid JSON, so quoting is handled by JSON.stringify and
      // every shell metacharacter survives as one argument.
      const ruleLine = plugin
        .split('\n')
        .find((line) => line.includes('"id":"tricky"'))!
        .trim()
        .replace(/,$/, '');
      expect(JSON.parse(ruleLine)).toEqual({
        id: 'tricky',
        event: 'tool.execute.before',
        command: ['node', 'check file.mjs', '--label="hello world"', "it's", 'back\\slash'],
      });
    });

    it('produces a self-contained deterministic plugin', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          validate: {
            event: 'pre-tool-use',
            matcher: 'edit|write',
            script: {
              path: '.promptscript/scripts/validate.py',
              interpreter: 'python3',
              args: ['--strict'],
            },
            cwd: 'project',
            timeoutMs: 30000,
          },
        })
      );

      const plugin = generateOpenCodePlugin(hooks)!;

      // Generation marker and regeneration warning.
      expect(plugin).toMatch(/^\/\/ promptscript-generated: opencode-plugin\n/);
      expect(plugin).toContain('Generated by PromptScript');
      // No imports: the plugin must run from the plugin directory alone.
      expect(plugin).not.toMatch(/^\s*import\s/m);
      expect(plugin).not.toMatch(/\brequire\(/);
      // Both native events are registered.
      expect(plugin).toContain("'tool.execute.before'");
      expect(plugin).toContain("'tool.execute.after'");
      // Payload carries bounded tool context for path extraction and
      // attribution: tool, args, session, call, timestamp.
      expect(plugin).toContain("target: 'opencode'");
      expect(plugin).toContain('tool: input.tool');
      expect(plugin).toContain('buildPayload(entry.rule, input, output.args)');
      expect(plugin).toContain('buildPayload(entry.rule, input, input.args, result)');
      expect(plugin).toContain('sessionID: input.sessionID');
      expect(plugin).toContain('callID: input.callID');
      expect(plugin).toContain('timestamp: new Date().toISOString()');
      // Payload bounds and malformed-argument safety.
      expect(plugin).toContain('const PAYLOAD_LIMIT_BYTES = 32768;');
      expect(plugin).toContain('new TextEncoder().encode(value).byteLength');
      expect(plugin).toContain("args: '[truncated]'");
      expect(plugin).toContain("return '{}';");
      // Timeout is always bounded and escalates when graceful termination fails.
      expect(plugin).toContain('const DEFAULT_TIMEOUT_MS = 30000;');
      expect(plugin).toContain("proc.kill('SIGTERM')");
      expect(plugin).toContain("proc.kill('SIGKILL')");
      // Hook processes run asynchronously and report nonzero exits.
      expect(plugin).toContain('void runRule(');
      expect(plugin).toContain('const exitCode = await proc.exited;');
      expect(plugin).toContain('exited with code');
      // Deterministic recompilation.
      expect(generateOpenCodePlugin(hooks)).toBe(plugin);
    });

    it('bounds multibyte payloads and reads post-hook args from input', async () => {
      const plugin = generateOpenCodePlugin([
        { id: 'capture', event: 'post-tool-use', command: ['prs', 'capture'] },
      ])!;
      let payload = '';
      const handlers = await loadGeneratedPlugin(plugin, () => ({
        stdin: {
          write(value): void {
            payload = value;
          },
          end(): void {},
        },
        exited: Promise.resolve(0),
        kill(): void {},
      }));

      await handlers['tool.execute.after'](
        {
          tool: 'edit',
          sessionID: 'session',
          callID: 'call',
          args: { content: '🙂'.repeat(20_000) },
        },
        { title: 'Edited', output: 'ok', metadata: {} }
      );
      await Promise.resolve();

      expect(Buffer.byteLength(payload, 'utf8')).toBeLessThanOrEqual(32_768);
      expect(JSON.parse(payload)).toMatchObject({
        args: '[truncated]',
        result: { title: 'Edited', output: 'ok', metadata: {} },
      });
    });

    it('returns before hook exit and escalates the default timeout', async () => {
      vi.useFakeTimers();
      let resolveExit: ((exitCode: number) => void) | undefined;
      const exited = new Promise<number>((resolve) => {
        resolveExit = resolve;
      });
      const kill = vi.fn();
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const plugin = generateOpenCodePlugin([
        { id: 'check', event: 'pre-tool-use', command: ['node', 'check.mjs'] },
      ])!;
      const handlers = await loadGeneratedPlugin(plugin, () => ({
        stdin: { write(): void {}, end(): void {} },
        exited,
        kill,
      }));

      await expect(
        handlers['tool.execute.before'](
          { tool: 'edit', sessionID: 'session', callID: 'call' },
          { args: {} }
        )
      ).resolves.toBeUndefined();
      expect(kill).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(30_000);
      expect(kill).toHaveBeenNthCalledWith(1, 'SIGTERM');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(kill).toHaveBeenNthCalledWith(2, 'SIGKILL');

      resolveExit?.(1);
      await Promise.resolve();
      await Promise.resolve();
      expect(error).toHaveBeenCalledWith('[promptscript] opencode hook "check" exited with code 1');
    });

    it('documents the OpenCode coverage limits in the generated header', () => {
      const hooks = extractHooks(
        makeHooksBlock({
          validate: { event: 'pre-tool-use', command: ['node', 'check.mjs'] },
        })
      );
      const plugin = generateOpenCodePlugin(hooks)!;

      expect(plugin).toContain('MCP tool calls');
      expect(plugin).toContain('subagent');
      expect(plugin).toContain('failed tool calls');
      expect(plugin).toContain('do not expose model or agent context');
    });
  });

  describe('user-prompt-submit', () => {
    const scripted = (extra: Partial<HookDefinition> = {}): HookDefinition[] => [
      {
        id: 'remind',
        event: 'user-prompt-submit',
        script: { path: '.promptscript/scripts/r.mjs', interpreter: 'node', args: [] },
        ...extra,
      },
    ];

    it.each([
      ['claude', 'UserPromptSubmit'],
      ['codex', 'UserPromptSubmit'],
      ['factory', 'UserPromptSubmit'],
      ['grok', 'UserPromptSubmit'],
      ['vscode', 'UserPromptSubmit'],
      ['cursor', 'beforeSubmitPrompt'],
      ['github', 'userPromptSubmitted'],
      ['gemini', 'BeforeAgent'],
    ] as const)('maps to the native %s event', (target, nativeEvent) => {
      expect(mapEvent('user-prompt-submit', target)).toBe(nativeEvent);
    });

    it('is not mapped for windsurf and opencode', () => {
      expect(mapEvent('user-prompt-submit', 'windsurf')).toBeNull();
      expect(mapEvent('user-prompt-submit', 'opencode')).toBeNull();
    });

    it('generates an entry under the native event for every target', () => {
      expect(Object.keys(generateClaudeHooks(scripted()))).toEqual(['UserPromptSubmit']);
      expect(Object.keys(generateFactoryHooks(scripted()))).toEqual(['UserPromptSubmit']);
      expect(Object.keys(generateCodexHookConfig(scripted()))).toEqual(['UserPromptSubmit']);
      expect(generateCodexHooks(scripted())).toContain('[[hooks.UserPromptSubmit]]');
      expect(Object.keys(generateGrokHooks(scripted()))).toEqual(['UserPromptSubmit']);
      expect(Object.keys(generateVSCodeHooks(scripted()))).toEqual(['UserPromptSubmit']);
      expect(Object.keys(generateGitHubHooks(scripted()))).toEqual(['userPromptSubmitted']);
      expect(Object.keys(generateGeminiHooks(scripted()))).toEqual(['BeforeAgent']);
      expect(Object.keys(generateCursorHooks(scripted())['hooks'] as object)).toEqual([
        'beforeSubmitPrompt',
      ]);
      expect(generateWindsurfHooks(scripted())).toEqual({});
      expect(generateOpenCodePlugin(scripted())).toBeNull();
    });

    it('exits 1 from every root guard so the prompt is not blocked', () => {
      const hooks = scripted({ cwd: 'project' });
      const codex = generateCodexHookConfig(hooks);
      const outputs = [
        JSON.stringify(generateClaudeHooks(hooks)),
        JSON.stringify(generateFactoryHooks(hooks)),
        JSON.stringify(generateGeminiHooks(hooks)),
        JSON.stringify(generateGrokHooks(hooks)),
        JSON.stringify(generateCursorHooks(hooks)),
        JSON.stringify(codex),
        generateCodexHooks(hooks),
      ];

      for (const output of outputs) {
        expect(output).toContain('exit 1');
        expect(output).not.toContain('exit 2');
      }
      expect(JSON.stringify(codex)).toContain('commandWindows');
    });

    it.each(['claude', 'codex', 'factory'] as const)(
      'does not warn for %s, which passes plain stdout to the model',
      (target) => {
        expect(getHookCompatibilityWarnings(scripted(), target)).toEqual([]);
      }
    );

    it('tells gemini users to print JSON', () => {
      expect(getHookCompatibilityWarnings(scripted(), 'gemini')).toEqual([
        {
          code: 'PS4002',
          message:
            'Hook "remind" runs on user-prompt-submit, but gemini passes output to the model only as JSON in hookSpecificOutput.additionalContext.',
          suggestion:
            'Print one JSON object with hookSpecificOutput.additionalContext, and no plain text, for this target.',
        },
      ]);
    });

    it.each(['github', 'cursor', 'vscode'] as const)('warns that %s drops the output', (target) => {
      const warnings = getHookCompatibilityWarnings(scripted(), target).filter((warning) =>
        warning.message.includes('runs on user-prompt-submit')
      );

      expect(warnings).toEqual([
        {
          code: 'PS4002',
          message: `Hook "remind" runs on user-prompt-submit, but ${target} does not pass its output to the model.`,
          suggestion:
            'Use the hook for logging or side effects on this target, or put the text in the instructions.',
        },
      ]);
    });

    it('warns that grok does not document model output', () => {
      expect(getHookCompatibilityWarnings(scripted(), 'grok')).toEqual([
        {
          code: 'PS4002',
          message:
            'Hook "remind" runs on user-prompt-submit, but grok does not document passing its output to the model.',
          suggestion:
            'Use the hook for logging or side effects on this target, or put the text in the instructions.',
        },
      ]);
    });

    it.each(['windsurf', 'opencode'] as const)('reports that %s omits the hook', (target) => {
      expect(getHookCompatibilityWarnings(scripted(), target)).toEqual([
        expect.objectContaining({
          code: 'PS4002',
          message: `Hook "remind" uses event "user-prompt-submit", which ${target} cannot represent and will omit.`,
        }),
      ]);
    });

    type GeneratedCommand = (hooks: HookDefinition[]) => unknown;
    const shellTargets: [string, GeneratedCommand][] = [
      ['claude', generateClaudeHooks],
      ['factory', generateFactoryHooks],
      ['gemini', generateGeminiHooks],
      ['grok', generateGrokHooks],
      ['codex', generateCodexHookConfig],
      ['cursor', generateCursorHooks],
    ];

    function findCommand(value: unknown): string | undefined {
      if (typeof value !== 'object' || value === null) return undefined;
      for (const [key, child] of Object.entries(value)) {
        if (key === 'command' && typeof child === 'string') return child;
        const found = findCommand(child);
        if (found) return found;
      }
      return undefined;
    }

    it.each(shellTargets)(
      'keeps a missing cwd from blocking the prompt on %s',
      (_target, generate) => {
        const root = mkdtempSync(join(tmpdir(), 'promptscript-prompt-cwd-'));
        try {
          execFileSync('git', ['init', '-q'], { cwd: root });
          mkdirSync(join(root, 'present'));
          const env = {
            ...process.env,
            CLAUDE_PROJECT_DIR: root,
            FACTORY_PROJECT_DIR: root,
            GEMINI_PROJECT_DIR: root,
            GROK_WORKSPACE_ROOT: root,
          };
          const run = (cwd: string): ReturnType<typeof spawnSync> => {
            const hooks: HookDefinition[] = [
              { id: 'remind', event: 'user-prompt-submit', command: ['echo', 'ran'], cwd },
            ];
            const command = findCommand(generate(hooks))!;
            return spawnSync('/bin/sh', ['-c', command], { cwd: root, env, encoding: 'utf8' });
          };

          expect(run('missing').status).toBe(1);
          expect(run('missing').stdout).toBe('');
          expect(run('present')).toMatchObject({ status: 0, stdout: 'ran\n' });
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      }
    );

    it('keeps the cwd chaining of other events', () => {
      const hooks = scripted({ event: 'stop', cwd: 'project' });

      expect(JSON.stringify(generateClaudeHooks(hooks))).toContain('&& node');
      expect(JSON.stringify(generateCodexHookConfig(hooks))).toContain('&& node');
    });

    it('omits a matcher for grok, which does not document it on this event', () => {
      const config = generateGrokHooks(scripted({ matcher: 'Edit' }));

      expect(config['UserPromptSubmit']![0]).not.toHaveProperty('matcher');
    });

    it('keeps a grok matcher on tool events', () => {
      const config = generateGrokHooks(scripted({ event: 'pre-tool-use', matcher: 'Edit' }));

      expect(config['PreToolUse']![0]).toHaveProperty('matcher', 'Edit');
    });

    it('warns that the grok matcher is omitted', () => {
      const messages = getHookCompatibilityWarnings(scripted({ matcher: 'Edit' }), 'grok').map(
        (warning) => warning.message
      );

      expect(messages).toContain(
        'Hook "remind" uses matcher with "user-prompt-submit", which PromptScript omits for grok.'
      );
    });

    it.each(['claude', 'codex', 'cursor', 'factory', 'gemini'] as const)(
      'warns once that %s ignores a matcher',
      (target) => {
        const messages = getHookCompatibilityWarnings(scripted({ matcher: 'Edit' }), target).map(
          (warning) => warning.message
        );

        expect(messages.filter((message) => message.includes('matcher'))).toEqual([
          `Hook "remind" uses matcher with "user-prompt-submit", which ${target} ignores.`,
        ]);
      }
    );

    it('warns that github ignores a matcher and omits it', () => {
      const hooks = scripted({ matcher: 'Edit' });

      expect(getHookCompatibilityWarnings(hooks, 'github').map((w) => w.message)).toContain(
        'Hook "remind" uses matcher with "user-prompt-submit", which GitHub ignores.'
      );
      expect(generateGitHubHooks(hooks)['userPromptSubmitted']![0]).not.toHaveProperty('matcher');
    });

    it('writes a match-all matcher for cursor, which matches it against the event name', () => {
      const config = generateCursorHooks(scripted({ matcher: 'Edit' }));

      expect(config['hooks']).toMatchObject({ beforeSubmitPrompt: [{ matcher: '.*' }] });
    });
  });
});
