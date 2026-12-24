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
  it('ignores an Examples heading inside a code block', () => {
    const body = render('```\n## Examples\n```', { one: { input: 'a', output: 'b' } });

    expect(body).toContain('```\n## Examples\n```\n\n## Examples\n\n### Example: one');
  });

  it('adds to a section of the author which ends the content', () => {
    const body = render('## Examples\n\nOwn text.\n', { one: { input: 'a', output: 'b' } });

    expect(body).toContain('## Examples\n\nOwn text.\n\n### Example: one');
    expect(body.split('## Examples')).toHaveLength(2);
  });

  it('keeps the content when the author names every example', () => {
    const content = '## Examples\n\n### Example: one\n\nOwn text.';

    const body = render(content, { one: { input: 'a', output: 'b' } });

    expect(body).toBe(`${content}\n`);
  });

  it('wraps a value in a fence longer than the ones it has', () => {
    const body = render('Text.', { one: { input: '````\nx\n````', output: 'b' } });

    expect(body).toContain('`````\n````\nx\n````\n`````');
  });
});
