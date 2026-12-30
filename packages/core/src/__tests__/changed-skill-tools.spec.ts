import { describe, expect, it } from 'vitest';
import type { Value } from '../index.js';
import { changedSkillTools, removedTools } from '../skill-extend.js';

describe('changedSkillTools', () => {
  it.each<[string, Value | undefined, Value, string[] | undefined]>([
    ['removes a tool and adds one', ['Read', 'Bash'], ['!Bash', 'Grep'], ['Read', 'Grep']],
    ['adds a tool which is there once', ['Read'], ['!Bash', 'Read'], ['Read']],
    ['works for a skill without tools', undefined, ['!Bash', 'Read'], ['Read']],
    ['is undefined for a list without a removal', ['Read'], ['Grep'], undefined],
    ['is undefined for a value which is no list', ['Read'], true, undefined],
  ])('%s', (_name, base, ext, expected) => {
    expect(changedSkillTools(base, ext)).toEqual(expected);
  });
});

describe('removedTools', () => {
  it('should give the names without the mark', () => {
    expect(removedTools(['Read', '!Bash', '! Grep'])).toEqual(['Bash', 'Grep']);
  });
});
