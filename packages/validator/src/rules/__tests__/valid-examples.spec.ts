import { describe, it, expect } from 'vitest';
import { validExamples } from '../valid-examples.js';
import type { Program, SourceLocation, Block, Value } from '@promptscript/core';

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

function validate(ast: Program): { message: string; suggestion?: string }[] {
  const messages: { message: string; suggestion?: string }[] = [];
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
});
