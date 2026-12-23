import { describe, expect, it } from 'vitest';
import { CODE_BLOCK_REGEX, OUTPUT_BLOCK_REGEX } from './docs-fences.mjs';

const F3 = '```';
const F4 = '````';

function codes(markdown: string): string[] {
  return [...markdown.matchAll(CODE_BLOCK_REGEX)].map((match) => match[2]!);
}

describe('CODE_BLOCK_REGEX', () => {
  it('reads a four backtick block past an inner fence', () => {
    const code = `${F3}ts\nconst a = 1;\n${F3}\n`;

    expect(codes(`${F4}promptscript\n${code}${F4}\n`)).toEqual([code]);
  });

  it('accepts a closing fence longer than the opening one', () => {
    expect(codes(`${F3}prs title="a"\nx\n${F4}\n`)).toEqual(['x\n']);
  });

  it('does not start a shorter block inside an unclosed longer fence', () => {
    expect(codes(`${F4}promptscript\nx\n${F3}\n`)).toEqual([]);
  });
});

describe('OUTPUT_BLOCK_REGEX', () => {
  it('reads a four backtick output block past an inner fence', () => {
    const output = `${F3}ts\nconst a = 1;\n${F3}\n`;
    const markdown = `<!-- output:claude for="a" -->\n${F4}markdown\n${output}${F4}\n<!-- /output -->`;

    const [match] = [...markdown.matchAll(OUTPUT_BLOCK_REGEX)];

    expect(match![4]).toBe(F4);
    expect(match![5]).toBe(output);
    expect(match![0]).toBe(markdown);
  });

  it('closes only at a fence on its own line', () => {
    const output = `a ${F4} b\n${F4}x\n`;
    const markdown = `<!-- output:claude for="a" -->\n${F4}markdown\n${output}  ${F4} \n<!-- /output -->`;

    const [match] = [...markdown.matchAll(OUTPUT_BLOCK_REGEX)];

    expect(match![5]).toBe(output);
    expect(match![0]).toBe(markdown);
  });

  it('keeps the blank line after a block with no closing comment', () => {
    const block = `<!-- output:claude for="a" -->\n${F3}\nx\n${F3}`;

    const [match] = [...`${block}\n\n## Next\n`.matchAll(OUTPUT_BLOCK_REGEX)];

    expect(match![0]).toBe(block);
  });

  it('keeps other line separators in the output', () => {
    const output = 'a\r\nb\u2028c\u2029d\n';
    const markdown = `<!-- output:claude for="a" -->\n${F3}\n${output}${F3}`;

    const [match] = [...markdown.matchAll(OUTPUT_BLOCK_REGEX)];

    expect(match?.[5]).toBe(output);
  });

  it('reads an empty output block', () => {
    const [match] = [...`<!-- output:a for="a" -->\n${F3}\n${F3}`.matchAll(OUTPUT_BLOCK_REGEX)];

    expect(match![5]).toBe('');
  });
});
