import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { FormatterRegistry } from '@promptscript/formatters';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const SKILL_MD = [
  '---',
  'name: s',
  'description: d',
  'inputs:',
  '  log: { description: "File" }',
  'metadata:',
  '  owner: docs',
  '---',
  'body',
  '',
].join('\n');
const BASE = `${META}
@standards { code: { naming: { files: "kebab" } } }
@agents { a: { description: "d" content: "C" tools: ["Read"] metadata: { owner: "docs" } } }
@skills {
  s: {
    description: "d"
    inputs: { log: { description: "Log" } }
    outputs: { file: { description: "File" } }
    params: { language: "go" }
    metadata: { owner: "docs" }
    examples: { one: { input: "i" output: "o" } }
  }
}
`;

/** The files which a compile of one source writes for `targets`, by path. */
async function files(targets: string[], ...lines: string[]): Promise<Map<string, string>> {
  const root = createTempProject({ 'project.prs': `${META}\n${lines.join('\n')}\n` });
  const result = await createProjectCompiler(root, targets).compile(join(root, 'project.prs'));
  expect(result.errors).toEqual([]);
  return new Map([...result.outputs].map(([path, { content }]) => [path, content]));
}

/** All files which a compile writes for every target, as one text. */
async function outputs(statement: string): Promise<{ root: string; text: string }> {
  const root = createTempProject({
    '.promptscript/skills/s/SKILL.md': SKILL_MD,
    'base.prs': BASE,
    'project.prs': `${META}\n@inherit ./base\n${statement}\n`,
  });
  const formatters = FormatterRegistry.list().map((name) => ({ name }));
  const result = await createProjectCompiler(root, formatters).compile(join(root, 'project.prs'));
  expect(result.errors).toEqual([]);
  expect(result.outputs.size).toBeGreaterThan(0);
  return { root, text: JSON.stringify([...result.outputs]) };
}

afterEach(removeTempProjects);

describe('the outputs after an @extend or @override with a path', () => {
  const statements = ['@extend', '@override'].flatMap((statement) =>
    [
      'skills.s.inputs { log: { description: "Mine" } }',
      'skills.s.inputs.log { description: "Mine" }',
      'skills.s.outputs { file: { description: "Mine" } }',
      'skills.s.outputs.file { description: "Mine" }',
      'skills.s.params { language: "rust" }',
      'skills.s.metadata { owner: "Mine" }',
      'skills.s.examples { two: { input: "i" output: "Mine" } }',
      'skills.s.examples.one { output: "Mine" }',
      'skills.s { inputs: { log: { description: "Mine" } } }',
      'agents.a.metadata { owner: "Mine" }',
      'agents.a { description: "Mine" }',
      'standards.code.naming { files: "Mine" }',
      'standards.code { naming: { files: "Mine" } }',
    ].map((target) => `${statement} ${target}`)
  );

  it.each(statements)('should hold no data of the resolver: %s', async (statement) => {
    const { root, text } = await outputs(statement);

    expect(text).not.toMatch(/__[a-z]/i);
    expect(text).not.toContain(root);
  });

  it.each([
    '@extend skills.s.inputs { log: { description: "Mine" } }',
    '@extend skills.s.inputs.log { description: "Mine" }',
    '@override skills.s.inputs.log { description: "Mine" }',
    '@extend skills.s.outputs.file { description: "Mine" }',
  ])('should hold the contract of the project: %s', async (statement) => {
    const { text } = await outputs(statement);

    expect(text).toContain(String.raw`description: \"Mine\"`);
  });
});

describe('the outputs of a text which an @extend writes with a path', () => {
  it.each(['{ y: { z: "1" } }', '{ q: "1" }'])(
    'should have the text and the later fields, on %s',
    async (base) => {
      const outputs = await files(
        ['claude', 'github', 'cursor'],
        `@standards ${base}`,
        '@extend standards.y { """BODY""" }',
        '@extend standards.y { m: "NEW1" }'
      );

      expect(outputs.size).toBeGreaterThanOrEqual(3);
      for (const content of outputs.values()) {
        expect(content).toContain('BODY');
        expect(content).toContain('NEW1');
      }
    }
  );

  it('should have a text where an output reads a string', async () => {
    const outputs = await files(
      ['claude', 'cursor', 'codex', 'factory'],
      '@agents { r: { description: "d" content: "c" } }',
      '@extend agents.r.isolation { """worktree""" }',
      '@skills { s: { description: "d" content: "c" } }',
      '@extend skills.s.context { """fork""" }',
      '@hooks { h: { event: "post-tool-use" command: ["npx", "x"] } }',
      '@extend hooks.h.matcher { """Edit""" }',
      '@mcpServers { m: { transport: "http" } }',
      '@extend mcpServers.m.url { """https://example.com/x""" }',
      '@plugins { p: { description: "d" version: "1.0.0" } }',
      '@extend plugins.p.source { """SOURCE""" }'
    );

    expect(outputs.get('.claude/agents/r.md')).toContain('isolation: worktree');
    expect(outputs.get('.claude/skills/s/SKILL.md')).toContain('context: fork');
    expect(outputs.get('.claude/settings.json')).toContain('"matcher": "Edit"');
    expect([...outputs.values()].join()).toContain('https://example.com/x');
    expect(outputs.get('.codex/plugins.json')).toContain('SOURCE');
  });
});
