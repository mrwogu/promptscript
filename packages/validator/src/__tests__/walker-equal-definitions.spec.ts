import { describe, expect, it } from 'vitest';
import { EQUAL_DEFINITIONS_KEY, type Program, type Value } from '@promptscript/core';
import { walkText, type WalkTextOptions } from '../walker.js';

const at = (file: string): Program['loc'] => ({ file, line: 1, column: 1, offset: 0 });

/** An equal definition of another file with these texts. */
function definition(...texts: string[]): Value {
  const loc = at('two.prs');
  return JSON.stringify({ file: 'two.prs', texts: texts.map((text) => ({ text, loc })) });
}

/** The texts of the other file which a walk visits. */
function walked(skill: Value, options: WalkTextOptions): string[] {
  const loc = at('one.prs');
  const program: Program = {
    type: 'Program',
    uses: [],
    extends: [],
    loc,
    blocks: [
      {
        type: 'Block',
        name: 'skills',
        content: { type: 'ObjectContent', properties: { a: skill, text: 'plain' }, loc },
        loc,
      },
    ],
  };
  const texts: string[] = [];
  walkText(
    program,
    (text, location) => {
      if (location.file === 'two.prs') texts.push(text);
    },
    options
  );
  return texts;
}

const skill = (fields: Record<string, Value>, ...texts: string[]): Value => ({
  ...fields,
  [EQUAL_DEFINITIONS_KEY]: [definition(...texts)],
});

describe('walkText and equal definitions of a skill', () => {
  it('visits their texts when asked', () => {
    const texts = walked(skill({ content: 'c' }, 'c'), { equalDefinitions: true });

    expect(texts).toEqual(['c']);
  });

  it('visits none of them otherwise', () => {
    const texts = walked(skill({ content: 'c' }, 'c'), {});

    expect(texts).toEqual([]);
  });

  it('visits only a text which the skill still has, alone or as a part', () => {
    const appended = skill({ content: 'first\n\nmore' }, 'first', 'gone');

    const texts = walked(appended, { equalDefinitions: true });

    expect(texts).toEqual(['first']);
  });

  it('walks a @skills block which is a text', () => {
    const loc = at('two.prs');
    const texts: string[] = [];
    const program: Program = {
      type: 'Program',
      uses: [],
      extends: [],
      loc,
      blocks: [
        { type: 'Block', name: 'skills', content: { type: 'TextContent', value: 't', loc }, loc },
      ],
    };

    walkText(program, (text) => texts.push(text), { equalDefinitions: true });

    expect(texts).toEqual(['t']);
  });
});
