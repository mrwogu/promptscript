import { basename, join } from 'node:path';
import type { Formatter } from '@promptscript/formatters';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const SOURCE = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@mcpServers {
  a: { transport: "stdio" command: ["run"] timeoutMs: 500 }
  b: { transport: "stdio" command: ["run"] timeoutMs: 600 }
}
`;

const AGENT_SOURCE = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@agents {
  w: {
    description: "W"
    content: "Work."
    mcpServers: {
      a: { command: ["run"] timeoutMs: 500 }
      b: { command: ["run"] timeout: 600 }
      off: { command: ["run"] timeoutMs: 500 disabled: true }
      ok: { command: ["run"] timeoutMs: 1000 }
    }
  }
}
`;

afterEach(removeTempProjects);

async function timeoutWarnings(names: string[], version = 'full'): Promise<string[]> {
  const root = createTempProject({ 'project.prs': SOURCE });
  const formatters = names.map((name) => ({ name, config: { version } }));
  const result = await createProjectCompiler(root, formatters).compile(join(root, 'project.prs'));
  expect(result.errors).toEqual([]);
  return result.warnings
    .filter(({ ruleId, message }) => ruleId === 'PS4002' && message.includes('"timeoutMs"'))
    .map(({ message }) => /"(\w+)"/.exec(message)?.[1] ?? '');
}

describe('a timeout which .mcp.json leaves out', () => {
  it.each([[['claude']], [['grok']], [['claude', 'grok']], [['grok', 'claude']]])(
    'is reported once per server for %j',
    async (names) => {
      expect(await timeoutWarnings(names)).toEqual(['a', 'b']);
    }
  );

  it('is not reported for a grok version without the file', async () => {
    expect(await timeoutWarnings(['grok'], 'simple')).toEqual([]);
  });
});

describe('a timeout which a .claude/agents file leaves out', () => {
  async function agentWarnings(names: string[], version = 'full'): Promise<string[]> {
    const root = createTempProject({ 'project.prs': AGENT_SOURCE });
    const formatters = names.map((name) => ({ name, config: { version } }));
    const result = await createProjectCompiler(root, formatters).compile(join(root, 'project.prs'));
    expect(result.errors).toEqual([]);
    return result.warnings
      .filter(({ ruleId, message }) => ruleId === 'PS4003' && message.includes('"timeoutMs"'))
      .map(({ message }) => /server "(\w+)"/.exec(message)?.[1] ?? '');
  }

  it.each([[['claude']], [['grok']], [['claude', 'grok']], [['grok', 'claude']]])(
    'is reported once per server for %j',
    async (names) => {
      expect(await agentWarnings(names)).toEqual(['a', 'b']);
    }
  );

  it.each(['simple', 'multifile'])('is not reported for grok %s', async (version) => {
    expect(await agentWarnings(['grok'], version)).toEqual([]);
  });
});

describe('the same warning of another build or file', () => {
  it('is kept', async () => {
    const root = createTempProject({ 'one.prs': SOURCE, 'two.prs': SOURCE });
    const compiler = createProjectCompiler(root, [
      { name: 'claude', config: { version: 'full' } },
      { name: 'grok', config: { version: 'full' } },
    ]);

    const files: (string | undefined)[][] = [];
    for (const name of ['one.prs', 'two.prs', 'one.prs']) {
      const { warnings } = await compiler.compile(join(root, name));
      files.push(
        warnings
          .filter(({ message }) => message.includes('"timeoutMs"'))
          .map(({ location }) => basename(location?.file ?? ''))
      );
    }

    expect(files).toEqual([
      ['one.prs', 'one.prs'],
      ['two.prs', 'two.prs'],
      ['one.prs', 'one.prs'],
    ]);
  });

  it('is kept in one build when only the place differs', async () => {
    const root = createTempProject({ 'project.prs': SOURCE });
    const warnAt = (name: string, file: string): Formatter => ({
      name,
      outputPath: `${name}.md`,
      description: name,
      defaultConvention: 'markdown',
      getSkillBasePath: () => null,
      getSkillFileName: () => null,
      referencesMode: () => 'none',
      format: () => ({
        path: `${name}.md`,
        content: name,
        warnings: [{ code: 'PS4002', message: 'Same.', location: { file, line: 1, column: 1 } }],
      }),
    });
    const compiler = createProjectCompiler(root, [
      warnAt('x', 'one.prs'),
      warnAt('y', 'two.prs'),
      warnAt('z', 'one.prs'),
    ]);

    const { warnings } = await compiler.compile(join(root, 'project.prs'));

    const same = warnings.filter(({ message }) => message === 'Same.');
    expect(same.map(({ location }) => location?.file)).toEqual(['one.prs', 'two.prs']);
  });
});
