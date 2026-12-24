import { afterAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { Compiler } from '../compiler.js';
import { createTempProject, removeTempProjects } from './temp-project.js';

const TEXT = [
  '- No history rewrites:',
  '  - on main',
  '- No recursive removal:',
  '',
  '  ```sh',
  '  rm -r build',
  '',
  '  ls',
  '  ```',
  '- No secrets.',
].join('\n');

async function compile(text: string, name: string): Promise<string> {
  const source = [
    '@meta { id: "restrictions" syntax: "1.6.0" }',
    '@identity { """You are a developer.""" }',
    `@restrictions {\n  """\n${text}\n  """\n  - "No force."\n}`,
    '@prompts { r: { description: "R" compose: [restrictions] user: "Hi" } }',
  ].join('\n');
  const root = createTempProject({ 'project.prs': source });
  const compiler = new Compiler({
    resolver: { registryPath: root, projectRoot: root, cache: false },
    formatters: [{ name, config: { version: 'full' } }],
  });
  const result = await compiler.compile(join(root, 'project.prs'));
  expect(result.errors).toEqual([]);
  const contents = [...result.outputs.values()].map(({ content }) => content);
  if (name !== 'bundle') return contents.join('\n');
  return contents
    .map((content) => JSON.parse(content) as { messages?: { content: string }[] })
    .flatMap(({ messages = [] }) => messages.map((message) => message.content))
    .join('\n');
}

afterAll(removeTempProjects);

describe('a text in @restrictions', () => {
  it.each(Object.keys(BUILTIN_FORMATTERS))('keeps code and nested items in %s', async (name) => {
    const output = await compile(TEXT, name);

    expect(output).toContain(TEXT);
    expect(output).toMatch(/^- No secrets\.\n+- No force\.$/m);
  });

  it.each(Object.keys(BUILTIN_FORMATTERS))('is one item for each line in %s', async (name) => {
    const output = await compile('No force.\n\n- No lies.\nNo "tricks".', name);

    expect(output).toMatch(/^- No force\.\n- No lies\.\n- No "tricks"\.$/m);
  });
});
