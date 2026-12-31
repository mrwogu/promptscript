import { describe, expect, it } from 'vitest';
import { parseJsonc } from './jsonc.js';

describe('parseJsonc', () => {
  it('drops comments and last commas, but not inside of strings', () => {
    const text = `\uFEFF{
      // a line, with a "quote"
      /* a block // with a line,
         and ] more */
      "url": "https://example.com/*/x", // end
      "text": "a \\"quoted\\" // text, ]",
      "list": [1, 2, /* last */ ],
    }`;

    expect(parseJsonc(text)).toEqual({
      url: 'https://example.com/*/x',
      text: 'a "quoted" // text, ]',
      list: [1, 2],
    });
  });

  it.each(['{"a":1}/* open', '{"a":1}/*/', '{"a":1/* comment */2}', '{"a":tr/* comment */ue}'])(
    'makes no valid text out of %s',
    (text) => {
      expect(() => parseJsonc(text)).toThrow(SyntaxError);
    }
  );

  it.each(['{ a: 1 }', '{ "a": 1 /* open', '"' + String.raw`\"`.repeat(200_000)])(
    'throws for text which is no JSON',
    (text) => {
      expect(() => parseJsonc(text)).toThrow(SyntaxError);
    }
  );
});
