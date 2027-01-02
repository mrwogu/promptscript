import { describe, expect, it } from 'vitest';
import { isPseudoCode, withoutCode } from './docs-pseudo-code.mjs';

const F3 = '```';
const F4 = '````';
const OUTSIDE = 'after: ["..."]';

/** A prompt with the lines, and a block after it. */
function snippet(quotes: string, lines: string[], after = ''): string {
  const text = lines.map((line) => `    ${line}`).join('\n');
  return `@identity {\n  ${quotes}\n${text}\n  ${quotes}\n}\n\n@context { ${after} }\n`;
}

const FORMS: Array<[string, string[]]> = [
  ['a fence', [`${F3}ts`, 'f(...a);', F3]],
  ['a fence without a name', [F3, 'f(...a);', F3]],
  ['a longer closing fence', [`${F3}ts`, 'f(...a);', F4]],
  ['a fence with a name inside of a longer one', [`${F4}md`, `${F3}ts`, 'f(...a);', F3, '...', F4]],
  ['a fence without a name inside of a longer one', [F4, F3, 'f(...a);', F3, '...', F4]],
  ['backticks at the start of a code line', [`${F3}ts`, `${F3} x`, 'f(...a);', F3]],
  ['two fences', [`${F3}ts`, 'f(...a);', F3, 'Text.', F3, '...', F3]],
  ['an open fence at the end of the text', [`${F3}ts`, 'f(...a);']],
  ['an open longer fence', [F4, 'f(...a);', F3]],
];

describe.each(['"""', '""""'])('code in a %s text', (quotes) => {
  it.each(FORMS)('leaves out the dots of %s', (_form, lines) => {
    expect(isPseudoCode(snippet(quotes, lines))).toBe(false);
  });

  it.each(FORMS)('sees the dots of the block after %s', (_form, lines) => {
    expect(isPseudoCode(snippet(quotes, lines, OUTSIDE))).toBe(true);
  });

  it('sees dots in the text before and after the code', () => {
    const code = [`${F3}ts`, 'a();', F3];

    expect(isPseudoCode(snippet(quotes, ['...', ...code]))).toBe(true);
    expect(isPseudoCode(snippet(quotes, [...code, '...']))).toBe(true);
  });

  it('does not take code in one line for a fence', () => {
    expect(isPseudoCode(snippet(quotes, [`${F3}a${F3}`, '...']))).toBe(true);
  });
});

describe('isPseudoCode', () => {
  it('sees dots and an optional alias without a text block', () => {
    expect(isPseudoCode('@identity { ... }')).toBe(true);
    expect(isPseudoCode('@use ./path [as alias]')).toBe(true);
    expect(isPseudoCode('@use ./path as alias')).toBe(false);
  });

  it('starts again with each text', () => {
    const open = snippet('"""', [F3, 'f(...a);']);

    expect(isPseudoCode(open + open)).toBe(false);
    expect(isPseudoCode(open + snippet('"""', ['...']))).toBe(true);
  });
});

describe('withoutCode', () => {
  it('keeps what is not code', () => {
    const code = `a: """\n  before\n  ${F3}ts\n  b();\n  ${F3}\n  after\n""" c: 1`;

    expect(withoutCode(code)).toBe('a: \n  before\n  after\n c: 1');
  });
});
