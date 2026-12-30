import { describe, it, expect } from 'vitest';
import { parse, maskLongFences, readTokens } from '../parse.js';
import { tokenize } from '../lexer/index.js';

const BOM = '\uFEFF';
const SOURCE = '@meta { id: "a" syntax: "1.6.0" } # c\n@identity {\n  role: "x"\n}\n';

describe('byte order mark at the start', () => {
  it('parses with the lines and columns of the source without it', () => {
    const plain = parse(SOURCE);

    const result = parse(BOM + SOURCE);

    expect(result.errors).toEqual([]);
    expect(result.ast?.meta?.loc).toEqual({ ...plain.ast?.meta?.loc, offset: 1 });
    expect(result.ast?.blocks[0]?.loc).toMatchObject({ line: 2, column: 1 });
    expect(result.comments[0]?.loc).toMatchObject({
      line: 1,
      column: plain.comments[0]!.loc.column,
      offset: plain.comments[0]!.loc.offset! + 1,
    });
  });

  it.each([
    ['tokenize', (source: string) => tokenize(source).tokens],
    ['readTokens', readTokens],
  ])('gives %s offsets into the source', (_name, read) => {
    const tokens = read(BOM + SOURCE);

    expect(tokens[0]).toMatchObject({ startOffset: 1, endOffset: 1, startColumn: 1 });
    expect(tokens.map(({ image }) => image)).toEqual(read(SOURCE).map(({ image }) => image));
  });

  it('reports an error after it at the right place', () => {
    const result = parse(`${BOM}@identity { % }`);

    expect(result.errors[0]?.location).toMatchObject({ line: 1, column: 13 });
  });

  it('reads an empty file that holds only the mark', () => {
    expect(parse(BOM).errors).toEqual(parse('').errors);
  });

  it('keeps it when it masks a long fence', () => {
    const source = `${BOM}@meta { id: "a" syntax: "1.7.0" }\n@identity {\n""""\nT\n""""\n}\n`;

    const masked = maskLongFences(source);

    expect(masked).toHaveLength(source.length);
    expect(masked.startsWith(`${BOM}@meta`)).toBe(true);
    expect(masked).not.toContain('""""');
  });

  it('is an error when there is a second one', () => {
    expect(parse(BOM + BOM + SOURCE).errors).not.toEqual([]);
  });
});
