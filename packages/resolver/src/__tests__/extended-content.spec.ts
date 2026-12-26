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
});
