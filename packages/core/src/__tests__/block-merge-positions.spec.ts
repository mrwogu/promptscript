import { describe, expect, it } from 'vitest';
import { INHERITANCE_MERGE_POLICY, mergeBlockContent } from '../block-merge.js';
import type { BlockContent, SourceLocation, TextContent, Value } from '../types/index.js';
import { interpolateContent } from '../template.js';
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

const textOf = (value: string, file: string): TextContent => ({
  type: 'TextContent',
  value,
  loc: at(file),
});

describe('the parts of a joined text', () => {
  const first = textOf('  one\n', 'a.prs');
  const second = textOf('two', 'b.prs');
  const third = textOf('three', 'c.prs');

  it('should keep every part when a joined text is joined again', () => {
    const joined = {
      ...textOf('one\n\ntwo', 'b.prs'),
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
    expect(findTextPart(parts!, 'one\n\ntwo', 20)).toBeUndefined();
  });

  it('should skip an empty part and a part which is not in the value', () => {
    const { parts } = joinedLocation(at('b.prs'), textOf(' ', 'a.prs'), second);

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

describe('text nodes which the author wrote', () => {
  const written = (loc?: unknown): TextContent =>
    ({
      type: 'TextContent',
      value: 'mine',
      ...(loc === undefined ? {} : { loc }),
    }) as unknown as TextContent;
  const more: TextContent = { type: 'TextContent', value: 'more', loc: at('b.prs') };

  it.each([undefined, { parts: 5 }, { parts: [null] }])(
    'should keep the given position %j and add nothing to it',
    (loc) => {
      expect(appendText(more, written(loc)).loc).toEqual(loc);
    }
  );

  it('should not read parts which came with the text', () => {
    const joined = appendText(written({ parts: [{ text: 'x', loc: 'y' }] }), more);

    expect(joined.loc.parts).toEqual([
      { text: 'mine', loc: at('b.prs') },
      { text: 'more', loc: at('b.prs') },
    ]);
  });
});

describe('a text which already holds the incoming one', () => {
  it('should keep the incoming position and point the parts at the base', () => {
    const merged = mergeBlockContent(
      textOf('one\ntwo', 'base.prs'),
      textOf('two', 'project.prs'),
      INHERITANCE_MERGE_POLICY
    );

    expect((merged as TextContent).loc).toEqual({
      ...at('project.prs'),
      parts: [{ text: 'one\ntwo', loc: at('base.prs') }],
    });
  });
});

describe('a position in the space between two parts', () => {
  it('should belong to the part which follows', () => {
    const parts = [
      { text: 'one', loc: at('a.prs') },
      { text: '  two', loc: at('b.prs') },
    ];

    expect(findTextPart(parts, 'one\n\ntwo', 3)).toMatchObject({ part: parts[1], index: 2 });
  });
});

describe('a join with a position which the parser did not make', () => {
  const written = {
    type: 'TextContent',
    value: 'one two',
    loc: { city: 'c' },
  } as unknown as TextContent;

  it.each([
    ['holds the incoming text', textOf('one two three', 'b.prs'), written],
    ['is joined with another', textOf('three', 'b.prs'), written],
  ])('should keep it when the base %s', (_name, base, incoming) => {
    const merged = mergeBlockContent(
      { ...base, loc: at('a.prs') },
      incoming,
      INHERITANCE_MERGE_POLICY
    );

    expect((merged as TextContent).loc).toEqual({ city: 'c' });
  });

  it('should add no position to an incoming text without one', () => {
    const bare = { type: 'TextContent', value: 'two' } as unknown as TextContent;

    const held = mergeBlockContent(textOf('one two', 'a.prs'), bare, INHERITANCE_MERGE_POLICY);
    const joined = mergeBlockContent(textOf('one', 'a.prs'), bare, INHERITANCE_MERGE_POLICY);

    expect((held as TextContent).loc).toEqual(at('a.prs'));
    expect((joined as TextContent).loc).toBeUndefined();
  });
});

describe('the parts of a text with template variables', () => {
  it('should be filled like the text', () => {
    const content: BlockContent = {
      type: 'TextContent',
      value: '{{a}} x',
      loc: { ...at('a.prs'), parts: [{ text: '{{a}} x', loc: at('b.prs') }] },
    };

    const filled = interpolateContent(content, {
      params: new Map([['a', 'A']]),
      sourceFile: 'a.prs',
    });

    expect((filled as TextContent).loc.parts).toEqual([{ text: 'A x', loc: at('b.prs') }]);
  });
});
