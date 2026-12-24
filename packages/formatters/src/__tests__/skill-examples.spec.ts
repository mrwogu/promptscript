import type { Program, Value } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import { CodexFormatter } from '../formatters/codex.js';

const loc = { file: 'test.prs', line: 1, column: 1 };

function render(content: string, examples: Record<string, Value>): string {
  const ast: Program = {
    type: 'Program',
    uses: [],
    extends: [],
    blocks: [
      {
        type: 'Block',
        name: 'skills',
        content: {
          type: 'ObjectContent',
          properties: { demo: { description: 'Demo', content, examples } },
          loc,
        },
        loc,
      },
    ],
    loc,
  };
  const output = new CodexFormatter().format(ast, { version: 'full' });
  const file = output.additionalFiles?.find((f) => f.path.endsWith('demo/SKILL.md'));
  return file?.content.split('---\n\n')[1] ?? '';
}

describe('examples in a skill file', () => {
  it.each([
    ['an Examples heading in a code block', '```\n## Examples\n```'],
    ['a section of the author', '## Examples\n\nOwn text.\n\n## Rules\n\nStay short.'],
    ['an example of the same name by the author', '## Examples\n\n### Example: one\n\nOwn.'],
  ])('appends the declared examples after %s', (_case, content) => {
    const body = render(content, { one: { input: 'a', output: 'b' } });

    expect(body.startsWith(`${content}\n\n## Examples\n\n### Example: one\n`)).toBe(true);
  });

  it.each([
    ['a longer run', '````\nx\n````', '`````'],
    ['very many runs', '``` '.repeat(150_000).trim(), '````'],
  ])('wraps a value with %s in a longer fence', (_case, input, fence) => {
    const body = render('Text.', { one: { input, output: 'b' } });

    expect(body).toContain(`${fence}\n${input}\n${fence}`);
  });
});
