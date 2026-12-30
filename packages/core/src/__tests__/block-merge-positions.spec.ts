import { describe, expect, it } from 'vitest';
import { INHERITANCE_MERGE_POLICY, mergeBlockContent } from '../block-merge.js';
import { interpolateAST, interpolateContent } from '../template.js';
import {
  createBlockBody,
  createValueNode,
  moveSkillFileValues,
  valueNodeToValue,
} from '../canonical-ast.js';
import type {
  BlockContent,
  SourceLocation,
  TextContent,
  Value,
  ObjectValueNode,
  ValueNode,
  ArrayValueNode,
} from '../types/index.js';
import { appendText, findTextPart, joinedLocation } from '../utils/index.js';
import { TEXT_PARTS } from '../types/source.js';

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

    const parts = joinedLocation(at('c.prs'), joined, third)[TEXT_PARTS];

    expect(parts?.map((part) => part.loc.file)).toEqual(['a.prs', 'b.prs', 'c.prs']);
  });

  it('should find the part and the index in it without the outer white space', () => {
    const parts = joinedLocation(at('b.prs'), first, second)[TEXT_PARTS];

    expect(findTextPart(parts!, 'one\n\ntwo', 0)).toMatchObject({ index: 2 });
    expect(findTextPart(parts!, 'one\n\ntwo', 5)).toMatchObject({
      part: { text: 'two' },
      index: 0,
    });
    expect(findTextPart(parts!, 'one\n\ntwo', 20)).toBeUndefined();
  });

  it('should skip an empty part and a part which is not in the value', () => {
    const parts = joinedLocation(at('b.prs'), textOf(' ', 'a.prs'), second)[TEXT_PARTS];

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

    expect(joined.loc[TEXT_PARTS]).toEqual([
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
      [TEXT_PARTS]: [{ text: 'one\ntwo', loc: at('base.prs') }],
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
      loc: { ...at('a.prs'), [TEXT_PARTS]: [{ text: '{{a}} x', loc: at('b.prs') }] },
    };

    const filled = interpolateContent(content, {
      params: new Map([['a', 'A']]),
      sourceFile: 'a.prs',
    });

    expect((filled as TextContent).loc[TEXT_PARTS]).toEqual([
      {
        text: 'A x',
        loc: at('b.prs'),
        from: {
          part: { text: '{{a}} x', loc: at('b.prs') },
          edits: [{ at: 0, length: 1, sourceLength: 5 }],
        },
      },
    ]);
  });
});

const field = (name: string, value: ValueNode) => ({
  type: 'ObjectFieldNode' as const,
  name,
  value,
  loc: value.loc,
});

describe('the values of a SKILL.md after a block-form @extend skills', () => {
  const statement = at('project.prs', 3);
  const declared = at('lib.prs', 2);
  const written = at('/skills/a/SKILL.md', 4);

  /** A value read from SKILL.md for the statement in the library. */
  const fromSkillFile = (text: string): ValueNode => ({
    type: 'ScalarValueNode',
    value: text,
    loc: { ...declared, [TEXT_PARTS]: [{ text, loc: written }] },
  });
  const skill: ValueNode = {
    type: 'ObjectValueNode',
    loc: statement,
    fields: [
      field('license', fromSkillFile('L')),
      field('metadata', {
        type: 'ObjectValueNode',
        loc: declared,
        fields: [field('z', fromSkillFile('Z'))],
      }),
      field('allowedTools', {
        type: 'ArrayValueNode',
        loc: declared,
        elements: [{ type: 'ArrayElementNode', value: fromSkillFile('Read'), loc: declared }],
      }),
      field('requires', createValueNode(['b'], declared)),
      field('references', createValueNode({ c: 'd' }, declared)),
    ],
  };
  const body = createBlockBody(
    [
      { type: 'FieldEntry', name: 'a', value: skill, loc: statement },
      { type: 'FieldEntry', name: 'other', value: skill, loc: declared },
      { type: 'FieldEntry', name: 'text', value: createValueNode('t', declared), loc: declared },
    ],
    statement
  );

  const fieldsOf = (index: number): ObjectValueNode['fields'] => {
    const moved = moveSkillFileValues(body, new Set(['a', 'text']));
    const entry = moved.entries[index] as { value: ObjectValueNode };
    return entry.value.fields;
  };

  it('should move to the statement and keep the place in the file', () => {
    const [license, metadata, tools] = fieldsOf(0);

    expect(license!.value.loc).toEqual({
      ...statement,
      [TEXT_PARTS]: [{ text: 'L', loc: written }],
    });
    expect(license!.loc).toEqual(license!.value.loc);
    expect((metadata!.value as ObjectValueNode).fields[0]!.value.loc.file).toBe('project.prs');
    expect(tools!.value).toMatchObject({
      loc: { file: 'project.prs' },
      elements: [{ value: { loc: { file: 'project.prs' } }, loc: { file: 'project.prs' } }],
    });
    expect(valueNodeToValue(tools!.value)).toEqual(['Read']);
  });

  it('should leave the values which no SKILL.md holds', () => {
    const [, , , requires, references] = fieldsOf(0);

    expect(requires!.value.loc.file).toBe('lib.prs');
    expect(references!.value.loc.file).toBe('lib.prs');
  });

  it('should leave a text which is composed of phases', () => {
    const composed: ValueNode = {
      type: 'ScalarValueNode',
      value: 'C',
      loc: {
        ...declared,
        [TEXT_PARTS]: [
          { text: '## Phase 1: a', loc: declared, reshaped: true },
          { text: 'C', loc: written },
        ],
      },
    };
    const value: ValueNode = {
      type: 'ObjectValueNode',
      loc: statement,
      fields: [field('content', composed)],
    };
    const entry = { type: 'FieldEntry' as const, name: 'a', value, loc: statement };

    const moved = moveSkillFileValues(createBlockBody([entry], statement), new Set(['a']));

    expect(moved.entries[0]).toEqual(entry);
  });

  it('should leave a skill which is not extended', () => {
    expect(fieldsOf(1)[0]!.value.loc.file).toBe('lib.prs');
  });
});

describe('a text with one source which parameters fill', () => {
  const content: TextContent = { type: 'TextContent', value: '{{p}} {{p}}', loc: at('b.prs', 3) };
  const fill = (value: string): TextContent =>
    interpolateContent(content, {
      params: new Map([['p', value]]),
      sourceFile: 'a.prs',
    }) as TextContent;

  it('should remember each place it filled', () => {
    expect(fill('a\nb').loc[TEXT_PARTS]).toEqual([
      {
        text: 'a\nb a\nb',
        loc: at('b.prs', 3),
        from: {
          part: { text: '{{p}} {{p}}', loc: at('b.prs', 3) },
          edits: [
            { at: 0, length: 3, sourceLength: 5 },
            { at: 4, length: 3, sourceLength: 5 },
          ],
        },
      },
    ]);
  });

  it('should fill a text which has no position of the parser', () => {
    const written = { ...content, loc: {} as SourceLocation };

    const filled = interpolateContent(written, {
      params: new Map([['p', 'a\nb']]),
      sourceFile: 'a.prs',
    }) as TextContent;

    expect(filled).toEqual({ type: 'TextContent', value: 'a\nb a\nb', loc: {} });
  });

  it('should keep its position when nothing is filled', () => {
    const plain: TextContent = { ...content, value: '{{input.name}}' };

    const filled = interpolateContent(plain, { params: new Map(), sourceFile: 'a.prs' });

    expect((filled as TextContent).loc).toEqual(at('b.prs', 3));
  });
});

describe('the parts of the placed values of a canonical body', () => {
  const placed = (): ValueNode => ({
    type: 'ScalarValueNode',
    value: '{{p}} x',
    loc: { ...at('a.prs'), [TEXT_PARTS]: [{ text: '{{p}} x', loc: at('SKILL.md', 3) }] },
  });
  const skill: ValueNode = {
    type: 'ObjectValueNode',
    loc: at('a.prs'),
    fields: [
      { type: 'ObjectFieldNode', name: 'description', value: placed(), loc: at('a.prs') },
      {
        type: 'ObjectFieldNode',
        name: 'inputs',
        value: {
          type: 'ArrayValueNode',
          elements: [{ type: 'ArrayElementNode', value: placed(), loc: at('a.prs') }],
          loc: at('a.prs'),
        },
        loc: at('a.prs'),
      },
    ],
  };

  it('should be filled as their values are', () => {
    const block = {
      type: 'Block' as const,
      name: 'skills',
      content: object('a.prs', 'x'),
      canonicalBody: createBlockBody(
        [{ type: 'FieldEntry', name: 's', value: skill, loc: at('a.prs') }],
        at('a.prs')
      ),
      loc: at('a.prs'),
    };

    const filled = interpolateAST(
      { type: 'Program', blocks: [block], uses: [], extends: [], loc: at('a.prs') },
      { params: new Map([['p', 'v']]), sourceFile: 'a.prs' }
    );

    const entry = filled.blocks[0]!.canonicalBody!.entries[0] as { value: ObjectValueNode };
    const [description, inputs] = entry.value.fields;
    const item = (inputs!.value as ArrayValueNode).elements[0]!.value;
    for (const node of [description!.value, item]) {
      expect(node.loc[TEXT_PARTS]![0]!.text).toBe('v x');
    }
  });
});

describe('a canonical string whose lines parameters change', () => {
  const entry = (value: ValueNode): ValueNode => {
    const block = {
      type: 'Block' as const,
      name: 'standards',
      content: object('a.prs', 'x'),
      canonicalBody: createBlockBody(
        [{ type: 'FieldEntry', name: 'a', value, loc: at('a.prs') }],
        at('a.prs')
      ),
      loc: at('a.prs'),
    };
    const filled = interpolateAST(
      { type: 'Program', blocks: [block], uses: [], extends: [], loc: at('a.prs') },
      { params: new Map([['p', 'v\nw']]), sourceFile: 'a.prs' }
    );
    return (filled.blocks[0]!.canonicalBody!.entries[0] as { value: ValueNode }).value;
  };

  it.each([
    ['a string', { type: 'ScalarValueNode', value: '{{p}} x', loc: at('a.prs') }, true],
    ['a bare variable', { type: 'TemplateValueNode', name: 'p', loc: at('a.prs') }, true],
    [
      'a string without variables',
      { type: 'ScalarValueNode', value: 'x', loc: at('a.prs') },
      false,
    ],
    ['a number', { type: 'ScalarValueNode', value: 1, loc: at('a.prs') }, false],
    [
      'a type',
      {
        type: 'TypeExpressionValueNode',
        expression: { type: 'TypeExpression', kind: 'string', loc: at('a.prs') },
        loc: at('a.prs'),
      },
      false,
    ],
  ] as [string, ValueNode, boolean][])('should be noted for %s', (_form, value, noted) => {
    const filled = entry(value);

    expect(filled.loc[TEXT_PARTS] !== undefined).toBe(noted);
  });
});

describe('a skill value which holds inputs of two origins', () => {
  const statement = at('project.prs', 9);
  const written = at('/skills/a/SKILL.md', 4);
  const native: ValueNode = {
    type: 'ScalarValueNode',
    value: 'N',
    loc: { ...at('lib.prs', 2), [TEXT_PARTS]: [{ text: 'N', loc: written }] },
  };
  const own = createValueNode('P', at('mid.prs', 5));
  const inputs: ValueNode = {
    type: 'ObjectValueNode',
    loc: at('lib.prs', 2),
    fields: [field('native', native), field('own', own)],
  };
  const skill: ValueNode = {
    type: 'ObjectValueNode',
    loc: statement,
    fields: [field('inputs', inputs)],
  };

  it('should move only what the SKILL.md holds', () => {
    const body = createBlockBody(
      [{ type: 'FieldEntry', name: 'a', value: skill, loc: statement }],
      statement
    );

    const moved = moveSkillFileValues(body, new Set(['a']));

    const entry = moved.entries[0] as { value: ObjectValueNode };
    const result = entry.value.fields[0]!.value as ObjectValueNode;
    expect(result.loc.file).toBe('lib.prs');
    expect(result.fields.map((f) => f.value.loc.file)).toEqual(['project.prs', 'mid.prs']);
  });
});
