import { describe, expect, it } from 'vitest';
import { TEXT_PARTS } from '@promptscript/core';
import { parse } from '../parse.js';

describe('the position of a string with escaped line breaks', () => {
  it.each([
    ['a field', '@standards {\n  a: "x\\ny"\n}', true],
    ['a list item', '@restrictions {\n  - "x\\ny"\n}', true],
    ['a field written over two lines', '@standards {\n  a: "x\ny"\n}', false],
  ])('should note that the lines of %s are not those of the file', (_form, block, reshaped) => {
    const result = parse(block);

    const entry = result.ast!.blocks[0]!.canonicalBody!.entries[0] as {
      value: { loc: { line: number; [TEXT_PARTS]?: readonly { reshaped?: boolean }[] } };
    };
    expect(entry.value.loc.line).toBe(2);
    expect(entry.value.loc[TEXT_PARTS]?.[0]?.reshaped === true).toBe(reshaped);
  });
});
