import { describe, expect, it } from 'vitest';
import { REPLACED_TEXT_KEY, type TextContent, type Value } from '@promptscript/core';
import { withFileBody } from '../extended-content.js';

describe('withFileBody', () => {
  it('should forget the appended texts which the skill does not have any more', () => {
    const file = '/p/skills/s/SKILL.md';
    const body: TextContent = {
      type: 'TextContent',
      value: 'n',
      loc: { file, line: 1, column: 1 },
    };
    const record = { file, before: ['c'], appended: 'gone', replacedFile: null };
    const skill = { content: body, [REPLACED_TEXT_KEY]: record } as unknown as Record<
      string,
      Value
    >;

    const result = withFileBody(
      { body, written: 'n' },
      skill,
      { file: null, bodies: [] },
      '/p/project.prs'
    );

    expect(result[REPLACED_TEXT_KEY]).toMatchObject({ before: ['c'], appended: '' });
  });

  it('should keep the indent of the text which the body does not have', () => {
    const at = (file: string, value: string): TextContent => ({
      type: 'TextContent',
      value,
      loc: { file, line: 1, column: 1 },
    });
    const skill = {
      content: at('/p/base.prs', 'c\n\nparent\n\n    code'),
      __appendedContent: at('/p/project.prs', 'parent\n\n    code'),
      __inheritedContent: 'parent',
    } as unknown as Record<string, Value>;

    const result = withFileBody(
      { body: at('/p/skills/s/SKILL.md', 'c\n\nparent'), written: 'c\n\nparent' },
      skill,
      { file: null, bodies: [] },
      '/p/project.prs'
    );

    expect(result['content']).toMatchObject({ value: 'c\n\nparent\n\n    code' });
  });
});
