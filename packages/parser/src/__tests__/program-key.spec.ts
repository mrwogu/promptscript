import { describe, expect, it } from 'vitest';
import { parseCanonical } from '../parse.js';
import { programKey } from '../program-key.js';

function keyOf(source: string): string {
  const { ast, errors } = parseCanonical(source, { filename: 'a.prs' });
  expect(errors).toEqual([]);
  return programKey(ast);
}
const meta = (syntax: string): string => `@meta { id: "a" syntax: "${syntax}" }\n`;

describe('programKey', () => {
  it('ignores the layout of the source', () => {
    const compact = '@meta{id:"a" syntax:"1.6.0"}\n@standards{code:{style:"strict"} }\n';
    const spread =
      '\n@meta {\n  id: "a"\n  syntax: "1.6.0"\n}\n\n@standards {\n  code: {\n    style: "strict"\n  }\n}\n';

    expect(keyOf(spread)).toBe(keyOf(compact));
  });

  it('differs when a value differs', () => {
    const source = `${meta('1.6.0')}@standards { code: { style: "strict" } }\n`;

    expect(keyOf(source.replace('strict', 'loose'))).not.toBe(keyOf(source));
  });

  it('reads a long fence as the same text in triple quotes', () => {
    const block = (fence: string): string =>
      `${meta('1.7.0')}@identity {\n  ${fence}\n  Hello\n  ${fence}\n}\n`;

    expect(keyOf(block('"'.repeat(4)))).toBe(keyOf(block('"'.repeat(3))));
  });

  it('compares which syntax features occur, not how often or in what order', () => {
    const using = (...features: string[]): string =>
      programKey({ syntaxFeatures: features.map((feature) => ({ feature })) });

    expect(using('b', 'a', 'b')).toBe(using('a', 'b'));
    expect(using('a')).not.toBe(using('a', 'b'));
  });

  it('keeps a @meta field named syntaxFeatures as it is', () => {
    const using = (value: string): string => keyOf(`@meta { syntaxFeatures: ${value} }\n`);

    expect(using('[null]')).not.toBe(using('[]'));
    expect(using('["a", "a"]')).not.toBe(using('["a"]'));
  });

  it.each([
    ['under location', (line: number) => `{ location: { file: "a" line: ${line} column: 1 } }`],
    [
      'as fieldLocs of an object with type MetaBlock',
      (line: number) => `{ x: { type: "MetaBlock" fieldLocs: { line: ${line} } } }`,
    ],
  ])('keeps a user value that looks like a position %s', (_name, body) => {
    const inMeta = (line: number): string => `@meta ${body(line)}\n`;
    const inBlock = (line: number): string => `@standards ${body(line)}\n`;

    expect(keyOf(inMeta(2))).not.toBe(keyOf(inMeta(1)));
    expect(keyOf(inBlock(2))).not.toBe(keyOf(inBlock(1)));
  });

  it.each(['TextContent', 'TypeExpression', 'TemplateExpression'])(
    'keeps a user text named loc in an object with type %s',
    (type) => {
      const using = (loc: string): string =>
        keyOf(`@meta { x: { type: "${type}" value: "hello" loc: "${loc}" } }\n`);

      expect(using('London')).not.toBe(using('Paris'));
    }
  );

  it('reads a user field named type that is not a text', () => {
    const using = (loc: string): string =>
      keyOf(`@meta { type: { toString: "x" } loc: "${loc}" }\n`);

    expect(using('a')).not.toBe(using('b'));
  });

  it('keeps a user value that looks like a position in arguments and params', () => {
    const using = (line: number): string =>
      `@use ./a(x: { location: { file: "a" line: ${line} column: 1 } })\n`;
    const defaulting = (line: number): string =>
      `@meta { params: { x?: string = { location: { file: "a" line: ${line} column: 1 } } } }\n`;

    expect(keyOf(using(2))).not.toBe(keyOf(using(1)));
    expect(keyOf(defaulting(2))).not.toBe(keyOf(defaulting(1)));
  });

  it('ignores where the values of the parser stood inside user values', () => {
    const q = '"'.repeat(3);
    const source = (gap: string): string =>
      `@meta {${gap}note: ${q}x${q}${gap}kind: range(1..5)${gap}}\n` +
      `@use ./a(x:${gap}${q}y${q})\n@standards {${gap}a: [${q}z${q}, { b: range(1..2) }]\n  - "w"\n}\n`;

    expect(keyOf(source('\n\n  '))).toBe(keyOf(source(' ')));
  });

  it('keeps a field named like a position when it holds no position', () => {
    expect(programKey({ location: 'Krakow' })).not.toBe(programKey({ location: 'Paris' }));
    expect(keyOf('@meta { location: { line: 1 } }')).not.toBe(
      keyOf('@meta { location: { line: 2 } }')
    );
    const at = (line: number): string => programKey({ loc: { file: 'a.prs', line, column: 1 } });
    expect(at(1)).toBe(at(2));
  });
});
