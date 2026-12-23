import { describe, expect, it } from 'vitest';
import { INHERITANCE_MERGE_POLICY, mergeBlockContent } from '../block-merge.js';
import type { BlockContent, SourceLocation, Value } from '../types/index.js';
import { appendText, findTextPart, joinedLocation } from '../utils/index.js';

const at = (file: string, line = 1): SourceLocation => ({ file, line, column: 1 });

const object = (file: string, a: Value): BlockContent => ({
  type: 'ObjectContent',
  properties: { a },
  loc: at(file),
});

const textNode: Value = {
  type: 'TextContent',
  value: 't',
  loc: at('base.prs'),
  k: 'x',
} as unknown as Value;

describe('block merge into a text which also has fields', () => {
  it('should not merge a field named loc or type into the node', () => {
    const merged = mergeBlockContent(
      object('base.prs', textNode),
      object('project.prs', { loc: { city: 'c' }, type: 'other' }),
      INHERITANCE_MERGE_POLICY
    );

    expect(merged).toMatchObject({
      properties: { a: { type: 'TextContent', loc: at('base.prs') } },
    });
    expect(JSON.stringify(merged)).not.toContain('city');
  });

  it('should move the node to the block which writes a new value', () => {
    const merged = mergeBlockContent(
      object('base.prs', textNode),
      object('project.prs', { value: 'new' }),
      INHERITANCE_MERGE_POLICY
    );

    expect(merged).toMatchObject({
      properties: { a: { value: 'new', loc: at('project.prs'), k: 'x' } },
    });
  });
});

describe('the parts of a joined text', () => {
  const content = (
    value: string,
    file: string
  ): Extract<BlockContent, { type: 'TextContent' }> => ({
    type: 'TextContent',
    value,
    loc: at(file),
  });
  const first = content('  one\n', 'a.prs');
  const second = content('two', 'b.prs');
  const third = content('three', 'c.prs');

  it('should keep every part when a joined text is joined again', () => {
    const joined = {
      ...content('one\n\ntwo', 'b.prs'),
      loc: joinedLocation(at('b.prs'), first, second),
    };

    const { parts } = joinedLocation(at('c.prs'), joined, third);

    expect(parts?.map((part) => part.loc.file)).toEqual(['a.prs', 'b.prs', 'c.prs']);
  });

  it('should find the part and the index in it without the outer white space', () => {
    const { parts } = joinedLocation(at('b.prs'), first, second);

    expect(findTextPart(parts!, 'one\n\ntwo', 0)).toMatchObject({ index: 2 });
    expect(findTextPart(parts!, 'one\n\ntwo', 5)).toMatchObject({
      part: { text: 'two' },
      index: 0,
    });
    expect(findTextPart(parts!, 'one\n\ntwo', 3)).toBeUndefined();
  });

  it('should skip an empty part and a part which is not in the value', () => {
    const { parts } = joinedLocation(at('b.prs'), content(' ', 'a.prs'), second);

    expect(findTextPart([...parts!, { text: 'gone', loc: at('d.prs') }], 'two', 1)).toMatchObject({
      index: 1,
    });
    expect(findTextPart([{ text: 'gone', loc: at('d.prs') }], 'two', 1)).toBeUndefined();
  });

  it('should append a text to another one or leave it alone', () => {
    expect(appendText(undefined, second)).toBe(second);
    expect(appendText(first, second)).toMatchObject({ value: '  one\n\n\ntwo' });
  });
});
