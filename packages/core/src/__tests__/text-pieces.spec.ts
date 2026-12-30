import { describe, expect, it } from 'vitest';
import type { SourceLocation, TextPart } from '../types/index.js';
import { replacedText, textPieces } from '../utils/index.js';

const at = (file: string): SourceLocation => ({ file, line: 1, column: 1 });
const VARIABLE = /\{(\w+)\}/g;

/** Each piece of a part as its text and its file. */
const read = (part: TextPart): [string, string][] =>
  textPieces(part).map(({ start, end, loc }) => [part.text.slice(start, end), loc.file]);

const fill = (part: TextPart, values: Record<string, string>, places: string[]): TextPart =>
  replacedText(
    part,
    VARIABLE,
    (match, name) => values[name] ?? match,
    (name) => (places.includes(name) ? at(`${name}.prs`) : undefined)
  );

describe('textPieces', () => {
  const written: TextPart = { text: 'a {x} b {y} c', loc: at('template.prs') };

  it('is the whole text of a part which nothing replaced', () => {
    expect(read(written)).toEqual([[written.text, 'template.prs']]);
  });

  it('gives a replacement with a location of its own that location', () => {
    expect(read(fill(written, { x: 'XX', y: 'Y' }, ['x']))).toEqual([
      ['a ', 'template.prs'],
      ['XX', 'x.prs'],
      [' b ', 'template.prs'],
      ['Y', 'template.prs'],
      [' c', 'template.prs'],
    ]);
  });

  const argument: TextPart = {
    text: '{q} b',
    loc: at('argument.prs'),
  };

  it.each([
    [
      'the parts of a value which was filled itself',
      fill(argument, { q: 'Q' }, ['q']),
      [
        ['Q', 'q.prs'],
        [' b', 'argument.prs'],
      ],
    ],
    [
      'the place of a value which was written in one piece',
      { text: 'Q b', loc: at('argument.prs') },
      [['Q b', 'argument.prs']],
    ],
    [
      'only the place of a value whose text is another one',
      { text: 'another', loc: at('argument.prs') },
      [['Q b', 'argument.prs']],
    ],
  ])('gives a replacement %s', (_name, value, pieces) => {
    const filled = replacedText(
      written,
      VARIABLE,
      (match, name) => (name === 'x' ? 'Q b' : match),
      (name) => (name === 'x' ? value : undefined)
    );

    expect(read(filled)).toEqual([['a ', 'template.prs'], ...pieces, [' b {y} c', 'template.prs']]);
  });

  it('keeps the location through a later replacement', () => {
    const first = fill(written, { x: '{z} {x2}' }, ['x']);

    expect(read(fill(first, { z: 'Z', y: 'Y' }, ['y']))).toEqual([
      ['a ', 'template.prs'],
      ['Z', 'x.prs'],
      [' {x2}', 'x.prs'],
      [' b ', 'template.prs'],
      ['Y', 'y.prs'],
      [' c', 'template.prs'],
    ]);
  });
});
