import { describe, expect, it } from 'vitest';
import type { Value } from '@promptscript/core';
import { createAstBuilders } from './ast-builders.js';
import { renderTarget } from './render-targets.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('git.prs');

const render = (name: string, git: Record<string, Value>): string => {
  const content = { type: 'ObjectContent' as const, properties: { git }, loc: createLoc(1) };
  return renderTarget(name, createProgram([createBlock('standards', content, 1)]));
};

describe('the commit example in @standards.git', () => {
  it.each([
    ['one line as inline code', 'feat: a', '- Example: `feat: a`\n'],
    ['a body as code', 'feat: a\n\nBody.', '- Example:\n  ```\n  feat: a\n\n  Body.\n  ```\n'],
    ['a fence as it is', '```text\nfeat: a\n```', '- Example:\n  ```text\n  feat: a\n  ```\n'],
    ['an open fence as code', '```\nfeat: a', '- Example:\n  ````\n  ```\n  feat: a\n  ````\n'],
  ])('writes %s', (_name, example, expected) => {
    expect(render('claude', { example })).toContain(expected);
  });
});

describe('the linked commit format in @standards.git', () => {
  const LINK = 'https://www.conventionalcommits.org/';

  it('keeps values of one line in the link and in inline code', () => {
    const output = render('github', { format: 'Conventional Commits', types: ['feat', 'fix'] });

    expect(output).toContain(`- Use [Conventional Commits](${LINK}) format\n`);
    expect(output).toContain('- Types: `feat`, `fix`\n');
  });

  it('writes a list below the link and between the types', () => {
    const output = render('github', { format: '- a\n  - b', types: ['feat', '- c\n- d', 'fix'] });

    expect(output).toContain(`- Use [this format](${LINK}):\n  - a\n    - b\n`);
    expect(output).toContain('- Types: `feat`,\n  - c\n  - d\n\n  `fix`\n');
  });
});

describe('a tech stack with very many lines', () => {
  it('is read for cursor', { timeout: 60_000 }, () => {
    const properties = { techStack: 'a\n'.repeat(150_000) };
    const content = { type: 'ObjectContent' as const, properties, loc: createLoc(1) };

    const output = renderTarget('cursor', createProgram([createBlock('context', content, 1)]));

    expect(output).toContain(`Tech stack: ${'a, '.repeat(149_999)}a\n`);
  });
});
