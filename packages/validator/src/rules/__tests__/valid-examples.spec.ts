import { describe, it, expect } from 'vitest';
import { validExamples } from '../valid-examples.js';
import { createValueNode } from '@promptscript/core';
import type { Program, SourceLocation, Block, Value, ValueNode } from '@promptscript/core';

const loc: SourceLocation = { file: 'test.prs', line: 1, column: 1 };

function makeExamplesBlock(properties: Record<string, unknown>): Block {
  return {
    type: 'Block',
    name: 'examples',
    content: {
      type: 'ObjectContent',
      properties: properties as Record<string, Value>,
      loc,
    },
    loc,
  };
}

function makeSkillsBlock(properties: Record<string, unknown>): Block {
  return {
    type: 'Block',
    name: 'skills',
    content: {
      type: 'ObjectContent',
      properties: properties as Record<string, Value>,
      loc,
    },
    loc,
  };
}

function makeAst(blocks: Block[]): Program {
  return {
    type: 'Program',
    loc,
    blocks,
    extends: [],
    uses: [],
  };
}

interface Finding {
  message: string;
  suggestion?: string;
  location?: SourceLocation;
}

function validate(ast: Program): Finding[] {
  const messages: Finding[] = [];
  validExamples.validate({
    ast,
    report: (msg) => messages.push(msg),
    config: {},
  });
  return messages;
}

describe('PS023: valid-examples', () => {
  it('should have correct metadata', () => {
    expect(validExamples.id).toBe('PS023');
    expect(validExamples.name).toBe('valid-examples');
    expect(validExamples.defaultSeverity).toBe('warning');
  });

  it('should pass when example has input and output', () => {
    const ast = makeAst([
      makeExamplesBlock({
        'greeting-example': {
          input: 'Hello',
          output: 'Hi there!',
        },
      }),
    ]);
    const messages = validate(ast);
    expect(messages).toHaveLength(0);
  });

  it('should report error when example is missing input', () => {
    const ast = makeAst([
      makeExamplesBlock({
        'bad-example': {
          output: 'Some output',
        },
      }),
    ]);
    const messages = validate(ast);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('missing required "input" field');
    expect(messages[0]!.message).toContain('bad-example');
  });

  it('should report error when example is missing output', () => {
    const ast = makeAst([
      makeExamplesBlock({
        'bad-example': {
          input: 'Some input',
        },
      }),
    ]);
    const messages = validate(ast);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('missing required "output" field');
    expect(messages[0]!.message).toContain('bad-example');
  });

  it('should report errors when example is missing both input and output', () => {
    const ast = makeAst([
      makeExamplesBlock({
        'empty-example': {
          description: 'just a description',
        },
      }),
    ]);
    const messages = validate(ast);
    expect(messages).toHaveLength(2);
    expect(messages[0]!.message).toContain('input');
    expect(messages[1]!.message).toContain('output');
  });

  it('should validate examples nested inside @skills', () => {
    const ast = makeAst([
      makeSkillsBlock({
        'review-code': {
          description: 'Review code',
          examples: {
            'good-review': {
              input: 'Review this code',
              output: 'LGTM',
            },
            'bad-review': {
              output: 'Needs work',
            },
          },
        },
      }),
    ]);
    const messages = validate(ast);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('review-code');
    expect(messages[0]!.message).toContain('bad-review');
    expect(messages[0]!.message).toContain('input');
  });

  it('should pass when no examples blocks exist', () => {
    const ast = makeAst([]);
    const messages = validate(ast);
    expect(messages).toHaveLength(0);
  });

  it.each([
    ['a string', 'not an object', 'text'],
    ['a text block', { type: 'TextContent', value: 'some text', loc }, 'text'],
    ['a list', ['item1', 'item2'], 'a list'],
    ['null', null, 'null'],
  ])('should report skill examples written as %s', (_name, value, kind) => {
    const ast = makeAst([
      makeSkillsBlock({ 'my-skill': { description: 'A skill', examples: value } }),
    ]);

    expect(validate(ast)).toEqual([
      {
        message: `Skill "my-skill" has ${kind} as "examples", but it must be an object with named examples.`,
        location: loc,
        suggestion: 'Write it as { name: { input: "..." output: "..." } }.',
      },
    ]);
  });

  it('should pass when a skill has no examples', () => {
    const ast = makeAst([makeSkillsBlock({ 'my-skill': { description: 'A skill' } })]);

    expect(validate(ast)).toEqual([]);
  });

  it('should skip skill entries that are not objects', () => {
    const ast = makeAst([
      makeSkillsBlock({
        'my-skill': 'just a string',
      }),
    ]);
    const messages = validate(ast);
    expect(messages).toHaveLength(0);
  });

  it.each([
    ['an object', { a: 'b' }, 'an object'],
    ['an object with a type of the author', { type: 'TextContent', value: 'a' }, 'an object'],
    ['a list', ['a', 'b'], 'a list'],
    ['null', null, 'null'],
  ])('should report %s as input or output', (_name, value, kind) => {
    const ast = makeAst([makeExamplesBlock({ bad: { input: value, output: value } })]);

    const messages = validate(ast);

    expect(messages).toEqual(
      ['input', 'output'].map((field) => ({
        message: `Example "bad" has ${kind} as "${field}", but it must be text.`,
        location: loc,
        suggestion: `Write "${field}" as a string, or as a text block in triple quotes when it has more than one line.`,
      }))
    );
  });

  it.each([
    ['a text block', { type: 'TextContent', value: 'text', loc }],
    ['a number', 0],
    ['a boolean', false],
    ['a type name', { type: 'TypeExpression', kind: 'string', loc }],
    ['a placeholder', { type: 'TemplateExpression', name: 'text', loc }],
  ])('should accept %s, which is printed as text', (_name, value) => {
    const ast = makeAst([makeExamplesBlock({ good: { input: value, output: value } })]);

    expect(validate(ast)).toEqual([]);
  });

  it.each([
    ['an empty string', ''],
    ['white space', ' \n '],
    ['an empty text block', { type: 'TextContent', value: ' ', loc }],
  ])('should report %s as input or output', (_name, value) => {
    const ast = makeAst([makeExamplesBlock({ bad: { input: value, output: value } })]);

    const messages = validate(ast);

    expect(messages).toEqual(
      ['input', 'output'].map((field) => ({
        message: `Example "bad" has an empty "${field}", so it is not printed.`,
        location: loc,
        suggestion: `Write the text of "${field}", or remove the example.`,
      }))
    );
  });

  it.each([
    ['a string', 'text', 'text'],
    ['a text block', { type: 'TextContent', value: 'text', loc }, 'text'],
    ['a number', 1, 'a number'],
    ['a boolean', true, 'a boolean'],
    ['a list', ['a'], 'a list'],
    ['null', null, 'null'],
    ['a type name', { type: 'TypeExpression', kind: 'string', loc }, 'a type name'],
    ['a placeholder', { type: 'TemplateExpression', name: 'x', loc }, 'a placeholder'],
  ])('should report %s as an example', (_name, value, kind) => {
    const ast = makeAst([makeExamplesBlock({ plain: value })]);

    expect(validate(ast)).toEqual([
      {
        message: `Example "plain" is ${kind}, but it must be an object with "input" and "output".`,
        location: loc,
        suggestion: 'Write it as { input: "..." output: "..." }.',
      },
    ]);
  });

  it('should check examples with a name in double underscores', () => {
    const ast = makeAst([makeExamplesBlock({ __init__: { input: 'a' }, __call__: 'text' })]);

    expect(validate(ast).map(({ message }) => message)).toEqual([
      'Example "__init__" is missing required "output" field.',
      'Example "__call__" is text, but it must be an object with "input" and "output".',
    ]);
  });

  it('should skip the layer trace of an examples object', () => {
    const ast = makeAst([makeExamplesBlock({ __layerTrace: ['a'] })]);

    expect(validate(ast)).toEqual([]);
  });

  it('should report a value that is not text in an example of a skill', () => {
    const ast = makeAst([
      makeSkillsBlock({ review: { examples: { bad: { input: 'a', output: { b: 'c' } } } } }),
    ]);

    const messages = validate(ast);

    expect(messages.map(({ message }) => message)).toEqual([
      'Skill "review", example "bad" has an object as "output", but it must be text.',
    ]);
  });

  describe('the place of a warning', () => {
    const at = (line: number): SourceLocation => ({ ...loc, line });
    const object = (line: number, fields: Record<string, ValueNode>): ValueNode => ({
      type: 'ObjectValueNode',
      fields: Object.entries(fields).map(([name, value]) => ({
        type: 'ObjectFieldNode',
        name,
        value,
        loc: value.loc,
      })),
      loc: at(line),
    });
    const text = (line: number): ValueNode => createValueNode('text', at(line));
    const place = (examples: Record<string, unknown>, nodes: Record<string, ValueNode>) => {
      const block = makeExamplesBlock(examples);
      const entries = Object.entries(nodes).map(([name, value]) => ({
        type: 'FieldEntry' as const,
        name,
        value,
        loc: value.loc,
      }));
      const title = { type: 'PresentationEntry', title: 'Title', source: 'explicit', loc };
      const body = { type: 'BlockBody', shape: 'object', entries: [title, ...entries], loc };
      const canonicalBody = body as never;
      return validate(makeAst([{ ...block, canonicalBody }])).map(({ location }) => location?.line);
    };

    it('is the value, or the example when the field is missing', () => {
      const examples = { bad: { input: ['a'], output: 'text' }, half: { input: 'text' } };
      const nodes = {
        bad: object(2, { input: createValueNode(['a'], at(3)), output: text(4) }),
        half: object(6, { input: text(7) }),
      };

      expect(place(examples, nodes)).toEqual([3, 6]);
    });

    it('is the value in an example which also has a text', () => {
      const note = { type: 'TextContent', value: 'NOTE', loc: at(2) };
      const example = {
        type: 'MixedContent',
        text: note,
        properties: { input: ['a'] },
        loc: at(2),
      };
      const node = object(2, {
        type: createValueNode('MixedContent', at(2)),
        text: createValueNode(note as Value, at(2)),
        properties: object(3, { input: createValueNode(['a'], at(4)) }),
        loc: createValueNode(at(2) as unknown as Value, at(2)),
      });

      expect(place({ one: example }, { one: node })).toEqual([2, 4, 2]);
    });

    it('is the block when the example has no place', () => {
      expect(place({ bad: 'text' }, { other: text(5) })).toEqual([1]);
    });
  });

  it('should skip a block of examples which is only text', () => {
    const text = { type: 'TextContent' as const, value: 'text', loc };

    expect(validate(makeAst([{ type: 'Block', name: 'examples', content: text, loc }]))).toEqual(
      []
    );
  });
});

describe('PS023: a text beside fields', () => {
  const example = { input: 'a', output: 'b' };
  const mixed = (properties: Record<string, unknown>): unknown => ({
    type: 'MixedContent',
    text: { type: 'TextContent', value: 'NOTE', loc },
    properties,
    loc,
  });

  const text = 'has a text beside its fields';
  const lost = ', and the text is not printed.';

  it.each([
    [
      'the examples of a skill',
      makeSkillsBlock({ s: { examples: mixed({ one: example }) } }),
      [`Skill "s" ${text} in "examples"${lost}`],
    ],
    [
      'an example of a skill',
      makeSkillsBlock({ s: { examples: { one: mixed(example) } } }),
      [`Skill "s", example "one" ${text}${lost}`],
    ],
    [
      'an example in @examples',
      makeExamplesBlock({ one: mixed(example) }),
      [`Example "one" ${text}${lost}`],
    ],
    [
      'the examples of a skill, one of which lacks a field',
      makeSkillsBlock({ s: { examples: mixed({ one: { input: 'a' } }) } }),
      [
        `Skill "s" ${text} in "examples"${lost}`,
        'Skill "s", example "one" is missing required "output" field.',
      ],
    ],
    [
      'an example which has a missing and an empty field',
      makeExamplesBlock({ one: mixed({ output: ' ' }) }),
      [
        `Example "one" ${text}${lost}`,
        'Example "one" is missing required "input" field.',
        'Example "one" has an empty "output", so it is not printed.',
      ],
    ],
    [
      'the @examples block',
      { type: 'Block', name: 'examples', content: mixed({ one: { input: 'a' } }), loc } as Block,
      [`@examples ${text}${lost}`, 'Example "one" is missing required "output" field.'],
    ],
  ])('names each problem of %s', (_case, block, messages) => {
    const findings = validate(makeAst([block]));

    expect(findings.map((finding) => finding.message)).toEqual(messages);
  });

  it('has no text to report when only the fields are left', () => {
    const fieldsOnly = { type: 'MixedContent', properties: example, loc };

    expect(validate(makeAst([makeExamplesBlock({ one: fieldsOnly })]))).toEqual([]);
  });

  it('skips an @extend of the examples', () => {
    const content = mixed({ one: {} }) as Block['content'];
    const extend = { type: 'ExtendBlock' as const, targetPath: 'examples', content, loc };

    expect(validate({ ...makeAst([]), extends: [extend] })).toEqual([]);
  });
});
