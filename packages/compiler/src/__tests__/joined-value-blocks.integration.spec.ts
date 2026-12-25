import { afterAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

/** The prompt targets write an array as nested items. */
const TARGETS = Object.keys(BUILTIN_FORMATTERS).filter(
  (name) => name !== 'bundle' && name !== 'prompt-text'
);

async function compile(blocks: string, name: string, newline = '\n'): Promise<string> {
  const source = ['@meta { id: "joined" syntax: "1.6.0" }', '@identity { """Dev.""" }', blocks];
  const text = source.join('\n').replaceAll('\n', newline);
  const root = createTempProject({ 'project.prs': text });
  const compiler = createProjectCompiler(root, [{ name, config: { version: 'full' } }]);
  const result = await compiler.compile(join(root, 'project.prs'));
  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map(({ content }) => content).join('\n');
}

afterAll(removeTempProjects);

describe('a block in the middle of joined values', () => {
  it.each(TARGETS)('does not take in the next value for %s', async (name) => {
    const quote = '"""\n> Quote.\n> More.\n"""';
    const list = '"""\n- one\n- two\n"""';
    const output = await compile(
      `@context { project: "P" }\n@standards { config: { eslint: ["base", ${quote}, "after quote", ${list}, "after list"] } }`,
      name
    );

    expect(output).toMatch(
      /base,\n *> Quote\.\n *> More\.\n\n *after quote,\n *- one\n *- two\n\n *after list/
    );
  });
});

describe('a line of underscores', () => {
  it.each(TARGETS)('stays as written in a list for %s', async (name) => {
    const output = await compile('@standards { code: ["first", "___"] }', name);

    expect(output).toMatch(/- ___$/m);
  });

  it.each(TARGETS)('stays as written with CRLF for %s', async (name) => {
    const output = await compile(
      '@context { notes: """\nAbove.\n\n___\n\nBelow.\n""" }\n@standards { a: "b" }',
      name,
      '\r\n'
    );

    expect(output).toMatch(/^ *___\r?$/m);
  });
});
