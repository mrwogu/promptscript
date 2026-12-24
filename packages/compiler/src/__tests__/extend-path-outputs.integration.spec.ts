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
