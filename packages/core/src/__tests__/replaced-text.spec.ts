import { describe, expect, it } from 'vitest';
import type { SourceLocation, TextPart } from '../types/index.js';
import { replacedText } from '../utils/source-location.js';

const at = (file: string): SourceLocation => ({ file, line: 1, column: 1 });

describe('replacedText', () => {
  it('should move the copies with the text around them', () => {
    const text = '{{a}} first: {{b}} one\nsecond';
    const part: TextPart = {
      text,
      loc: at('own.md'),
      copies: ['{{a}}', 'first', '{{b}} one', 'second'].map((copy) => ({
        at: text.indexOf(copy),
        length: copy.length,
        loc: at('import.md'),
      })),
    };

    const filled = replacedText(part, /\{\{(\w+)\}\}/g, (_match, name) =>
      name === 'a' ? 'x' : 'much longer'
    );

    expect(filled.text).toBe('x first: much longer one\nsecond');
    expect(filled.copies?.map((copy) => filled.text.slice(copy.at, copy.at + copy.length))).toEqual(
      ['x', 'first', 'much longer one', 'second']
    );
  });

  it('should return the same part when nothing is replaced', () => {
    const part: TextPart = { text: 'text', loc: at('own.md') };

    expect(replacedText(part, /\{\{(\w+)\}\}/g, () => 'x')).toBe(part);
  });
});
