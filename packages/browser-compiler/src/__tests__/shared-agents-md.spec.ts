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

  it.each([
    ...[...SAME_FILE, 'factory', 'grok', 'hermes'].map((name) => ({ name })),
    { name: 'antigravity', version: 'agents-md' },
    { name: 'cursor', version: 'agents-md' },
  ])('$name replaces the short file of github and has all of its text', async (target) => {
    const github = { name: 'github' };
    const compileAll = (...formatters: { name: string; version?: string }[]) =>
      new BrowserCompiler({
        fs: new VirtualFileSystem({ 'project.prs': SOURCE }),
        formatters: formatters.map(({ name, version }) => ({ name, config: { version } })),
      }).compile('project.prs');
    const short = (await compileAll(github)).outputs.get('AGENTS.md')?.content;

    for (const targets of [
      [github, target],
      [target, github],
    ]) {
      const result = await compileAll(...targets);

      expect(collisions(result)).toEqual([]);
      expect(result.outputOwners?.get('AGENTS.md')).toBe(target.name);
      // Some targets write "Never push" as "Don't push"
      for (const text of ['You are an expert.', 'Notes.', 'push']) {
        expect(short).toContain(text);
        expect(result.outputs.get('AGENTS.md')?.content).toContain(text);
      }
    }
  });

  it.each([[['hermes', 'codex']], [['codex', 'hermes']]])(
    'keeps the file which %j share when a file with less content comes last',
    async (names) => {
      const result = await new BrowserCompiler({
        fs: new VirtualFileSystem({
          'project.prs': '@meta { id: "a" syntax: "1.6.0" }\n@identity { """Only this.""" }\n',
        }),
        formatters: [
          ...names.map((name) => ({ name, config: { version: 'simple' } })),
          { name: 'cursor', config: { version: 'agents-md' } },
        ],
      }).compile('project.prs');

      expect(collisions(result)).toHaveLength(1);
      expect(result.outputOwners?.get('AGENTS.md')).toBe(names[0]);
    }
  );

  it('names the file which is written when three targets differ', async () => {
    const result = await new BrowserCompiler({
      fs: new VirtualFileSystem({ 'project.prs': SOURCE }),
      formatters: ['codex', { name: 'antigravity', config: { version: 'agents-md' } }, 'factory'],
    }).compile('project.prs');

    expect(result.outputOwners?.get('AGENTS.md')).toBe('factory');
    for (const message of collisions(result)) {
      expect(message).toContain("The file of 'factory' is used");
    }
  });

  it.each(['simple', 'multifile', 'full'])(
    'uses the whole text next to codex %s, and warns that codex does not read it',
    async (version) => {
      const files = new VirtualFileSystem({
        'project.prs': `@meta { id: "a" syntax: "1.6.0" }\n@identity { """${'A'.repeat(40_000)}""" }\n`,
      });
      for (const targets of [
        ['codex', 'kode'],
        ['kode', 'codex'],
        ['codex', 'hermes'],
        ['hermes', 'codex'],
      ]) {
        const result = await new BrowserCompiler({
          fs: files,
          formatters: targets.map((name) => ({ name, config: { version } })),
        }).compile('project.prs');

        expect(result.outputs.get('AGENTS.md')?.content).toContain('A'.repeat(40_000));
        const warnings = result.warnings.filter(({ ruleId }) => ruleId === 'PS4002');
        expect(warnings).toHaveLength(1);
        expect(warnings[0]?.message).toContain("'codex' reads only the first 32768 bytes");
      }
    }
  );

  it.each([
    ['simple', false],
    ['multifile', true],
    ['full', true],
  ] as const)(
    'cuts codex %s alone only when deferred truncation is enabled and reports uncut bytes',
    async (version, shouldCut) => {
      const result = await new BrowserCompiler({
        fs: new VirtualFileSystem({
          'project.prs': `@meta { id: "a" syntax: "1.6.0" }\n@identity { """${'A'.repeat(40_000)}""" }\n`,
        }),
        formatters: [{ name: 'codex', config: { version } }],
      }).compile('project.prs');

      const content = result.outputs.get('AGENTS.md')?.content ?? '';
      const bytes = new TextEncoder().encode(content).length;
      const warnings = result.warnings.filter(({ ruleId }) => ruleId === 'PS4002');
      expect(warnings).toHaveLength(1);
      if (shouldCut) {
        expect(bytes).toBeLessThanOrEqual(32_768);
        expect(warnings[0]?.message).toContain("The file of 'codex' was cut from ");
      } else {
        expect(bytes).toBeGreaterThan(40_000);
        expect(warnings[0]?.message).toContain(
          `The file of 'codex' is used, and it has ${bytes} bytes.`
        );
      }
    }
  );

  it('gives the AGENTS.md of grok its own title', async () => {
    const result = await compile(['grok'], 'simple');

    expect(result.outputs.get('AGENTS.md')?.content).toMatch(/^# AGENTS\.md\n/);
  });
});
