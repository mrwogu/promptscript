import { describe, expect, it } from 'vitest';
import { FormatterRegistry } from '@promptscript/formatters';
import { BrowserCompiler, type CompileResult } from '../compiler.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const SAME_FILE = [
  'codex',
  'zed',
  'kimi',
  'mimo',
  'warp',
  'aider',
  'devin',
  'jules',
  'amazon-q',
  'forgecode',
  'deep-agents',
  'amp',
  'crush',
  'gitlab-duo',
  'opencode',
  'openclaw',
  'pi',
  'mistral-vibe',
  'openhands',
  'mux',
  'neovate',
  'pochi',
  'kode',
];

const SOURCE = `@meta { id: "shared" syntax: "1.6.0" }
@identity { """You are an expert.""" }
@context { project: "Shared" languages: [typescript] """Notes.""" }
@standards { code: ["Strict mode"] git: { format: "Conventional Commits" } }
@restrictions { - "Never push" }
@shortcuts { "/review": "Review the code" "/long": { prompt: true description: "Long" content: """Do it.""" } }
@skills { check: { description: "Check it" content: """Check.""" } }
@agents { helper: { description: "Helps" content: """Help.""" } }
`;

function compile(targets: string[], version: string): Promise<CompileResult> {
  return new BrowserCompiler({
    fs: new VirtualFileSystem({ 'project.prs': SOURCE }),
    formatters: targets.map((name) => ({ name, config: { version } })),
  }).compile('project.prs');
}

const collisions = (result: CompileResult): string[] =>
  result.warnings.filter(({ ruleId }) => ruleId === 'PS4001').map(({ message }) => message);

describe('targets which share one AGENTS.md', () => {
  it.each(['simple', 'multifile', 'full'])('write the same file in version %s', async (version) => {
    for (const target of SAME_FILE) {
      const result = await compile(['codex', target], version);

      expect(result.errors, target).toEqual([]);
      expect(result.outputs.get('AGENTS.md')?.content, target).toContain('Never push');
      expect(collisions(result), target).toEqual([]);
    }
  });

  it('have the usual rank', () => {
    const others = SAME_FILE.filter(
      (name) => (FormatterRegistry.get(name)?.sharedFileRank ?? 2) !== 2
    );

    expect(others).toEqual([]);
  });

  it.each([
    ['factory', 'factory'],
    ['grok', 'grok'],
    ['hermes', 'codex'],
  ])('with %s and codex the file of %s is used in both orders', async (target, used) => {
    for (const targets of [
      [target, 'codex'],
      ['codex', target],
    ]) {
      const result = await compile(targets, 'full');

      expect(collisions(result)[0]).toContain(`The file of '${used}' is used`);
    }
  });

  it.each([
    ['antigravity', 'antigravity'],
    ['cursor', 'codex'],
  ])('with agents-md of %s and codex the file of %s is used', async (target, used) => {
    const result = await new BrowserCompiler({
      fs: new VirtualFileSystem({ 'project.prs': SOURCE }),
      formatters: [{ name: target, config: { version: 'agents-md' } }, 'codex'],
    }).compile('project.prs');

    expect(collisions(result)[0]).toContain(`The file of '${used}' is used`);
  });

  it('gives the AGENTS.md of grok its own title', async () => {
    const result = await compile(['grok'], 'simple');

    expect(result.outputs.get('AGENTS.md')?.content).toMatch(/^# AGENTS\.md\n/);
  });
});
