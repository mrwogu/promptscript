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

  it('throws for text which is no JSON', () => {
    expect(() => parseJsonc('{ a: 1 }')).toThrow(SyntaxError);
  });
});
