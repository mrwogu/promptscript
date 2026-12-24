import { describe, expect, it } from 'vitest';
import type { BlockContent, Program } from '@promptscript/core';
import { createAstBuilders } from './ast-builders.js';
import { renderTarget, TARGET_CASES } from './render-targets.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('quotes.prs');
const loc = createLoc(1);

const entries = ['Never say "please"', '"x" is bad', '"a pair"', "Keep 'single'", "'tis fine"];
const restrictions = (content: BlockContent): Program =>
  createProgram([createBlock('restrictions', content, 1)]);

const sources: Array<[string, Program]> = [
  ['list', restrictions({ type: 'ObjectContent', properties: { items: entries }, loc })],
  [
    'text block',
    restrictions({
      type: 'TextContent',
      value: entries.map((entry) => `- ${entry}`).join('\n'),
      loc,
    }),
  ],
];

describe.each(sources)('quotes of a @restrictions %s', (_, ast) => {
  it.each(TARGET_CASES)('$name $version keeps them', ({ name, version }) => {
    const output = renderTarget(name, ast, { version });

    for (const entry of entries) {
      expect(output).toContain(entry.replace('Never ', ''));
    }
  });
});

describe('the rules of issue #990', () => {
  const ast = restrictions({
    type: 'ObjectContent',
    properties: { items: ['Never say "please"', '"x" is bad'] },
    loc,
  });

  it.each(['github', 'antigravity'])('%s prints both quotes of each rule', (name) => {
    expect(renderTarget(name, ast)).toContain('- Don\'t say "please"\n- "x" is bad\n');
  });
});
