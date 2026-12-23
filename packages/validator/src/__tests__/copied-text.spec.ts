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

  it('should blank only the ranges of skipped values and keep the offsets', () => {
    const loc = joined(
      { text: 'a: same\n', loc: at('own.md') },
      {
        text: 'same:\n  same one\n  two',
        loc: at('own.md'),
        copies: [
          { at: 8, length: 8, loc: at('import.md') },
          { at: 19, length: 3, loc: at('own.md') },
        ],
      },
      { text: '\nb: same', loc: at('own.md') }
    );

    expect(textToScan('a: same\nsame:\n  same one\n  two\nb: same', loc, isImported)).toBe(
      'a: same\nsame:\n          \n  two\nb: same'
    );
  });

  it('should scan the parts of other places in a text of a skipped place', () => {
    const copies = [{ at: 0, length: 3, loc: at('import.md') }];
    const loc = {
      ...joined(
        { text: 'one', loc: at('import.md') },
        { text: 'two', loc: at('own.md') },
        // A part with copies was made from several places, so the rest is scanned
        { text: 'six ten', loc: at('import.md'), copies }
      ),
      file: 'import.md',
    };

    expect(textToScan('one\n\ntwo\nsix ten', loc, isImported)).toBe('   \n\ntwo\n    ten');
  });

  it('should not scan a text of a skipped place whose parts are all skipped', () => {
    const loc = { ...joined({ text: 'one', loc: at('import.md') }), file: 'import.md' };

    expect(textToScan('one', loc, isImported)).toBeUndefined();
  });

  it('should still find a part after a text which is in no part', () => {
    const copies = [{ at: 0, length: 3, loc: at('import.md') }];
    const loc = {
      ...joined({ text: 'lost', loc: at('own.md') }, { text: 'two', loc: at('own.md'), copies }),
      file: 'import.md',
    };

    expect(textToScan('one two', loc, isImported)).toBe('    two');
  });

  it('should keep the line breaks of a blanked range', () => {
    const copies = [{ at: 0, length: 7, loc: at('import.md') }];
    const loc = joined({ text: 'one\ntwo', loc: at('own.md'), copies });

    expect(textToScan('one\ntwo', loc, isImported)).toBe('   \n   ');
  });

  it('should scan a joined part of a skipped place which is no copy', () => {
    const loc = joined({ text: 'one', loc: at('import.md') }, { text: 'two', loc: at('own.md') });

    expect(textToScan('one\ntwo', loc, isImported)).toBe('one\ntwo');
  });

  it('should scan a copy when the text is not made of the parts', () => {
    const copies = [{ at: 0, length: 3, loc: at('import.md') }];
    const loc = joined({ text: 'one', loc: at('own.md'), copies });

    expect(textToScan('text one', loc, isImported)).toBe('text one');
  });
});
