import { describe, it, expect, beforeEach } from 'vitest';
import { compile } from '@promptscript/browser-compiler';
import type { CompileResult } from '@promptscript/browser-compiler';
import { TARGET_DEFINITIONS, isPromptTarget } from '@promptscript/core';
import type { KnownTarget } from '@promptscript/core';
import { EXAMPLES } from '../components/ExampleGallery';
import { usePlaygroundStore, selectOutputsForFormatter, findReplacedOutputs } from '../store';
import { primary, showPlanned } from './planned-result';

function pathsFor(formatter: KnownTarget): string[] {
  return selectOutputsForFormatter(usePlaygroundStore.getState(), formatter).map((o) => o.path);
}

describe('Output tabs show what a formatter emitted', () => {
  beforeEach(() => {
    usePlaygroundStore.getState().setCompileResult(null);
  });

  it('shows every file the formatter owns, whatever its path looks like', () => {
    showPlanned([
      {
        owner: 'goose',
        role: 'primary',
        output: {
          path: '.goosehints',
          content: 'main',
          additionalFiles: [
            { path: '.goose/mcp_config.json', content: '{}' },
            { path: '.goose/skills/review/SKILL.md', content: 'skill' },
            { path: '.goose/skills/review/scripts/run.py', content: 'print(1)' },
          ],
        },
      },
    ]);

    const shown = pathsFor('goose');
    expect(shown[0]).toBe('.goosehints');
    expect([...shown].sort()).toEqual(
      [
        '.goosehints',
        '.goose/mcp_config.json',
        '.goose/skills/review/SKILL.md',
        '.goose/skills/review/scripts/run.py',
      ].sort()
    );
  });

  it('puts the primary file first even when its name is not the default output path', () => {
    showPlanned([
      {
        owner: 'cursor',
        role: 'primary',
        output: {
          path: '.cursor/rules/project.mdc',
          content: 'main',
          additionalFiles: [{ path: '.cursor/commands/a-review.md', content: 'cmd' }],
        },
      },
    ]);

    expect(pathsFor('cursor')[0]).toBe('.cursor/rules/project.mdc');
  });

  // Each row: who emits what, in compile order, and what every tab should show.
  it.each([
    {
      name: 'does not show files owned by another formatter',
      emitted: [primary('claude', 'CLAUDE.md', 'claude'), primary('goose', '.goosehints', 'goose')],
      tabs: { claude: ['CLAUDE.md'], goose: ['.goosehints'] },
    },
    {
      name: 'shows a file in every tab that emitted it with the same content',
      emitted: [primary('claude', 'CLAUDE.md', 'same'), primary('grok', 'CLAUDE.md', 'same')],
      tabs: { claude: ['CLAUDE.md'], grok: ['CLAUDE.md'] },
    },
    {
      name: 'does not show another formatter content when a later target replaced the file',
      emitted: [
        primary('aider', 'AGENTS.md', 'same'),
        primary('zed', 'AGENTS.md', 'same'),
        primary('grok', 'AGENTS.md', 'different'),
      ],
      tabs: { grok: ['AGENTS.md'], aider: [], zed: [] },
    },
  ])('$name', ({ emitted, tabs }) => {
    showPlanned(emitted);

    for (const [name, paths] of Object.entries(tabs)) {
      expect(pathsFor(name as KnownTarget), name).toEqual(paths);
    }
  });

  it('shows nothing for a file without an owner', () => {
    const claude = { path: 'CLAUDE.md', content: 'claude' };
    usePlaygroundStore.getState().setCompileResult({
      success: true,
      outputs: new Map([[claude.path, claude]]),
      errors: [],
      warnings: [],
      stats: { resolveTime: 0, validateTime: 0, formatTime: 0, totalTime: 0 },
    });

    expect(pathsFor('claude')).toEqual([]);
  });

  it('puts a shared primary file first', () => {
    showPlanned([
      primary('claude', 'CLAUDE.md', 'same'),
      primary('grok', 'CLAUDE.md', 'same', ['.grok/a.json']),
    ]);

    expect(pathsFor('grok')).toEqual(['CLAUDE.md', '.grok/a.json']);
  });
});

function replacedFor(formatter: KnownTarget): ReturnType<typeof findReplacedOutputs> {
  return findReplacedOutputs(usePlaygroundStore.getState(), formatter);
}

describe('Output tabs report files another target replaced', () => {
  beforeEach(() => {
    usePlaygroundStore.getState().setCompileResult(null);
  });

  it('reports the winner to every target that shared the replaced file', () => {
    showPlanned([
      primary('aider', 'AGENTS.md', 'same'),
      primary('zed', 'AGENTS.md', 'same'),
      primary('grok', 'AGENTS.md', 'different'),
    ]);

    expect(replacedFor('aider')).toEqual([{ path: 'AGENTS.md', owner: 'grok' }]);
    expect(replacedFor('zed')).toEqual([{ path: 'AGENTS.md', owner: 'grok' }]);
    expect(replacedFor('grok')).toEqual([]);
  });

  it('reports the last writer when it restores the same content', () => {
    showPlanned([
      primary('aider', 'AGENTS.md', 'same'),
      primary('grok', 'AGENTS.md', 'different'),
      primary('zed', 'AGENTS.md', 'same'),
    ]);

    expect(replacedFor('aider')).toEqual([{ path: 'AGENTS.md', owner: 'zed' }]);
  });

  it('does not report a file which only repeats the main file of its target', () => {
    const github = primary('github', '.github/copilot-instructions.md', 'copilot text');
    github.output.additionalFiles = [
      { path: 'AGENTS.md', content: 'short', repeatsMainFile: true },
    ];
    const opencode = primary('opencode', 'AGENTS.md', 'opencode text');

    for (const candidates of [
      [github, opencode],
      [opencode, github],
    ]) {
      showPlanned(candidates);

      expect(replacedFor('github')).toEqual([]);
      expect(pathsFor('github')).toEqual(['.github/copilot-instructions.md']);
    }
  });

  it('reports a resource file that lost to an earlier file', () => {
    showPlanned([
      primary('claude', 'CLAUDE.md', 'claude'),
      primary('grok', 'AGENTS.md', 'grok', ['CLAUDE.md']),
    ]);

    expect(replacedFor('grok')).toEqual([{ path: 'CLAUDE.md', owner: 'claude' }]);
    expect(replacedFor('claude')).toEqual([]);
  });

  it('reports nothing for identical content', () => {
    showPlanned([primary('aider', 'AGENTS.md', 'same'), primary('zed', 'AGENTS.md', 'same')]);

    expect(replacedFor('aider')).toEqual([]);
    expect(replacedFor('zed')).toEqual([]);
  });

  it('matches paths that differ in case only', () => {
    showPlanned([primary('aider', 'agents.md', 'one'), primary('grok', 'AGENTS.md', 'two')]);

    expect(replacedFor('aider')).toEqual([{ path: 'AGENTS.md', owner: 'grok' }]);
  });

  it('reports nothing without a compile result', () => {
    expect(replacedFor('aider')).toEqual([]);
  });
});

describe('Output tabs against the real compiler', () => {
  const example = EXAMPLES.find((candidate) => candidate.id === 'agent-platform');
  if (!example) throw new Error('Missing gallery example "agent-platform"');
  const files = Object.fromEntries(example.files.map((file) => [file.path, file.content]));
  const entry = example.files[0].path;

  const compileFor = async (...names: KnownTarget[]): Promise<CompileResult> => {
    const result = await compile(files, entry, {
      bundledRegistry: true,
      formatters: names.map((name) => ({
        name,
        config: { version: TARGET_DEFINITIONS[name].features.defaultVersion },
      })),
    });
    expect(result.success, JSON.stringify(result.errors)).toBe(true);
    usePlaygroundStore.getState().setCompileResult(result);
    return result;
  };

  const targets = (Object.keys(TARGET_DEFINITIONS) as KnownTarget[]).filter(
    (name) => !isPromptTarget(name)
  );

  // A target compiled on its own owns every file it emits, so none may be
  // missing from its tab. Adding a file to a formatter must not need a change
  // in the Playground.
  it.each(targets)(
    '%s tab lists every emitted file',
    async (name) => {
      const result = await compileFor(name);

      const shown = pathsFor(name);
      expect([...shown].sort()).toEqual([...result.outputs.keys()].sort());
      expect(shown[0]).toBe(result.outputPlan?.files.find((f) => f.role === 'primary')?.path);
    },
    60000
  );

  // Two targets that emit the same file: the plan keeps one owner, but both
  // tabs have to show it.
  it('shows CLAUDE.md in both the claude and the grok tab', async () => {
    await compileFor('claude', 'grok');

    expect(pathsFor('claude')).toContain('CLAUDE.md');
    expect(pathsFor('grok')).toContain('CLAUDE.md');
    expect(pathsFor('grok')).toContain('.grok/plugins.json');
  }, 60000);
});
