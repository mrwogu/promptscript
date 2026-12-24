import { describe, expect, it } from 'vitest';
import type { BlockContent, Program, Value } from '@promptscript/core';
import { createAstBuilders } from './ast-builders.js';
import { renderTarget, TARGET_CASES } from './render-targets.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('hyphens.prs');
const loc = createLoc(1);
const text = (value: string): Value => ({ type: 'TextContent', value, loc });

/** A program whose restrictions also reach the prompt targets. */
function restrictions(content: BlockContent): Program {
  const prompts: BlockContent = {
    type: 'ObjectContent',
    properties: {
      reply: { description: 'Reply', compose: ['restrictions'], user: text('Hello') },
    },
    loc,
  };
  const ast = createProgram([
    createBlock('restrictions', content, 1),
    createBlock('prompts', prompts, 2),
  ]);
  ast.meta = { type: 'MetaBlock', fields: { id: 'hyphens', syntax: '1.6.0' }, loc };
  return ast;
}

const cases = [...TARGET_CASES, ...['bundle', 'prompt-text'].map((name) => ({ name }))].map(
  (target) => ({ version: undefined, ...target })
);

/** The entries of the dash lists, also those inside the JSON of a bundle. */
function listed(ast: Program, name: string, version: string | undefined): string[] {
  const output = renderTarget(name, ast, { version }).replaceAll(String.raw`\n`, '\n');
  return [...output.matchAll(/^- ([^"\n]*)/gm)].map((match) => match[1]!);
}

const sources: Array<[string, Program, string[]]> = [
  [
    'list',
    restrictions({
      type: 'ObjectContent',
      properties: { items: ['-p is not allowed', '--force is not allowed', '- foo'] },
      loc,
    }),
    ['-p is not allowed', '--force is not allowed', '- foo'],
  ],
  [
    'text block',
    restrictions({
      type: 'TextContent',
      value: '- foo\n-   bar\n---\n- ---\n-p is not allowed\n--force is not allowed\n-',
      loc,
    }),
    ['foo', 'bar', '-p is not allowed', '--force is not allowed'],
  ],
];

describe.each(sources)('hyphens of a @restrictions %s', (_, ast, expected) => {
  it.each(cases)('$name $version keeps those of the text', ({ name, version }) => {
    const entries = listed(ast, name, version);

    expect(entries).toEqual(expect.arrayContaining(expected));
    expect(entries).not.toContain('');
    expect(entries).not.toContain('- --');
    expect(entries).not.toContain('---');
  });
});

describe('the steps of an antigravity workflow', () => {
  const steps = '1. - build\n2. --force push\n2.5 GB is the limit\n-p stays';
  const ast = createProgram([
    createBlock(
      'shortcuts',
      {
        type: 'ObjectContent',
        properties: { '/ship': { prompt: 'Ship', steps } },
        loc,
      },
      1
    ),
  ]);

  it.each(TARGET_CASES.filter(({ name }) => name === 'antigravity'))(
    '$version loses the list markers only',
    ({ name, version }) => {
      const output = renderTarget(name, ast, { version });

      expect(output).toContain('1. build\n2. --force push\n3. 2.5 GB is the limit\n4. -p stays');
    }
  );
});
