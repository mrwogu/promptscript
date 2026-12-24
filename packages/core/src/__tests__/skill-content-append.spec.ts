import { describe, expect, it } from 'vitest';
import { appendSkillContent, joinSkillText } from '../skill-extend.js';
import type { Block, ExtendBlock, ObjectContent, TextContent, Value } from '../types/index.js';
import { TEXT_PARTS } from '../types/source.js';

const loc = { file: 'p.prs', line: 1, column: 1 };
const text = (value: string, file = 'p.prs'): TextContent => ({
  type: 'TextContent',
  value,
  loc: { ...loc, file },
});
const skills = (demo: Value): ObjectContent => ({
  type: 'ObjectContent',
  properties: { demo },
  loc,
});
const block = (demo: Value): Block => ({
  type: 'Block',
  name: 'skills',
  content: skills(demo),
  loc,
});
const extension = (value: string): ExtendBlock => ({
  type: 'ExtendBlock',
  targetPath: 'skills.demo.content',
  content: text(value),
  loc,
});

describe('joinSkillText', () => {
  it.each(['/a/SKILL.md', 'SKILL.md', String.raw`C:\a\SKILL.md`])(
    'keeps the location of a text of %s',
    (file) => {
      const joined = joinSkillText(text('Body', file), text('More'));

      expect(joined.value).toBe('Body\n\nMore');
      expect(joined.loc.file).toBe(file);
      expect(joined.loc[TEXT_PARTS]?.map((part) => part.text)).toEqual(['Body', 'More']);
    }
  );

  it('takes the location of the second text for any other', () => {
    expect(joinSkillText(text('A', 'a.prs'), text('B', 'b.prs')).loc.file).toBe('b.prs');
  });
});

describe('appendSkillContent', () => {
  const content = (value: ReturnType<typeof appendSkillContent>): string | undefined => {
    const demo = (value as ObjectContent).properties['demo'] as { content?: TextContent };
    return demo.content?.value;
  };

  it.each<[string, Value, string]>([
    ['nothing', {}, 'P'],
    ['a string', { content: 'B' }, 'B\n\nP'],
    ['a string of two lines', { content: 'B\nC' }, 'B\nC\n\nP'],
    ['a text', { content: text('B') as Value }, 'B\n\nP'],
  ])('appends to %s', (_name, demo, expected) => {
    const merged = skills({ content: 'P' });

    const result = appendSkillContent(block(demo), merged, ['demo', 'content'], extension('P'));

    expect(content(result)).toBe(expected);
  });

  it('leaves any other extension as it is', () => {
    const merged = skills({ description: 'd' });

    expect(appendSkillContent(block({}), merged, ['demo', 'description'], extension('P'))).toBe(
      merged
    );
  });
});
