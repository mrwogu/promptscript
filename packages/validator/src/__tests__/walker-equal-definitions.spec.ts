import { describe, expect, it } from 'vitest';
import {
  EQUAL_DEFINITIONS_KEY,
  createValueNode,
  type Program,
  type Value,
} from '@promptscript/core';
import { walkText, type WalkTextOptions } from '../walker.js';

const at = (file: string): Program['loc'] => ({ file, line: 1, column: 1, offset: 0 });

/** An equal definition of another file, with or without its entry. */
function definition(value: Value, withEntry = true): Value {
  const loc = at('two.prs');
  const entry = { type: 'FieldEntry', name: 'a', value: createValueNode(value, loc), loc };
  return { file: 'two.prs', value, ...(withEntry ? { entry } : {}) } as unknown as Value;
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

const copy = { description: 'd', content: 'c', resources: ['r'], __baseSource: 'two.prs' };

describe('walkText and equal definitions of a skill', () => {
  it('visits their texts when asked', () => {
    const skill = { [EQUAL_DEFINITIONS_KEY]: [definition(copy)] };

    const texts = walked(skill, { equalDefinitions: true });

    expect(texts).toEqual(['d', 'c', 'r']);
  });

  it('visits none of them otherwise', () => {
    const skill = { [EQUAL_DEFINITIONS_KEY]: [definition(copy)] };

    const texts = walked(skill, {});

    expect(texts).toEqual([]);
  });

  it('leaves out skipped resources and fields which an @extend replaced', () => {
    const skill = {
      __layerTrace: [
        { property: 'content', action: 'replaced' },
        { property: 'description', action: 'appended' },
        'no record',
      ],
      [EQUAL_DEFINITIONS_KEY]: [definition(copy)],
    };

    const texts = walked(skill, { equalDefinitions: true, skipSkillResources: true });

    expect(texts).toEqual(['d']);
  });

  it('visits nothing for a definition without a place', () => {
    const skill = { [EQUAL_DEFINITIONS_KEY]: [definition(copy, false)] };

    const texts = walked(skill, { equalDefinitions: true });

    expect(texts).toEqual([]);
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
