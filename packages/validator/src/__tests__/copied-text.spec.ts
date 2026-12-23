import { describe, expect, it } from 'vitest';
import { TEXT_PARTS, type SourceLocation, type TextPart } from '@promptscript/core';
import { textToScan } from '../copied-text.js';

const at = (file: string): SourceLocation => ({ file, line: 1, column: 1 });
const isImported = (loc: SourceLocation): boolean => loc.file === 'import.md';
const joined = (...parts: TextPart[]): SourceLocation => ({ ...at('own.md'), [TEXT_PARTS]: parts });

describe('textToScan', () => {
  it('should not scan a text which is held in a skipped place', () => {
    expect(textToScan('text', at('import.md'), isImported)).toBeUndefined();
  });

  it('should scan a text without parts as it is', () => {
    expect(textToScan('text', at('own.md'), isImported)).toBe('text');
  });

  it('should blank only the copy of a skipped value and keep the offsets', () => {
    const loc = joined(
      { text: 'a: same\n', loc: at('own.md') },
      { text: 'same\n  one', loc: at('own.md'), copyOf: [at('own.md'), at('import.md')] },
      { text: '\nb: same', loc: at('own.md'), copyOf: [at('own.md')] }
    );

    expect(textToScan('a: same\nsame\n  one\nb: same', loc, isImported)).toBe(
      'a: same\n    \n     \nb: same'
    );
  });

  it('should scan a joined part of a skipped place which is no copy', () => {
    const loc = joined({ text: 'one', loc: at('import.md') }, { text: 'two', loc: at('own.md') });

    expect(textToScan('one\ntwo', loc, isImported)).toBe('one\ntwo');
  });

  it('should scan a copy which is not in the text', () => {
    const loc = joined({ text: 'gone', loc: at('own.md'), copyOf: [at('import.md')] });

    expect(textToScan('text', loc, isImported)).toBe('text');
  });
});
