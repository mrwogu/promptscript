import { describe, expect, it } from 'vitest';
import { parse, parseCanonical, printProgram } from '../index.js';

const META = '@meta { id: "t" syntax: "1.6.0" }\n';

const WITHOUT_LOCATIONS = (key: string, value: unknown): unknown =>
  ['loc', 'offset', 'fieldLocs'].includes(key) ? undefined : value;

function content(source: string): unknown {
  const result = parse(META + source);
  expect(result.errors).toEqual([]);
  return JSON.parse(JSON.stringify(result.ast, WITHOUT_LOCATIONS)).blocks[0].content.properties;
}

const STRING = { type: 'TypeExpression', kind: 'string' };
const NUMBER = { type: 'TypeExpression', kind: 'number' };
const BOOLEAN = { type: 'TypeExpression', kind: 'boolean' };
const ENUM = { type: 'TypeExpression', kind: 'enum', constraints: { options: ['p', 'q'] } };
const RANGE = { type: 'TypeExpression', kind: 'range', constraints: { min: 1, max: 5 } };

describe('type names in nested values', () => {
  it.each([
    ['a single type name', '{ x: string }', { x: STRING }],
    ['an optional field', '{ x?: number }', { x: NUMBER }],
    ['an enum first', '{ x: enum("p", "q"), y: "b" }', { x: ENUM, y: 'b' }],
    ['a type name before a value', '{ x: boolean, y: "b" }', { x: BOOLEAN, y: 'b' }],
    ['a type name after a value', '{ y: "b", x: string }', { y: 'b', x: STRING }],
    ['a range', '{ x: range(1..5) }', { x: RANGE }],
    ['a deeper object', '{ b: { c: { x: number } } }', { b: { c: { x: NUMBER } } }],
    ['a list of objects', '[{ x: boolean }, [{ y: string }]]', [{ x: BOOLEAN }, [{ y: STRING }]]],
    ['a field named params', '{ params: { x: string } }', { params: { x: STRING } }],
  ])('reads %s', (_name, source, expected) => {
    expect(content(`@standards { a: ${source} }`)).toEqual({ a: expected });
  });

  it.each([
    ['@context { d: { e: { f: number } } }', { d: { e: { f: NUMBER } } }],
    ['@standards { git: { format: string } }', { git: { format: STRING } }],
  ])('reads %s', (source, expected) => {
    expect(content(source)).toEqual(expected);
  });

  it('keeps the content of a params field outside the meta block', () => {
    expect(content('@skills { params: { x: string } }')).toEqual({ params: { x: STRING } });
  });

  it('reads a type name in an extend block', () => {
    const result = parse(`${META}@standards { a: {} }\n@extend standards.a { b: { x: string } }`);

    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({
      ast: { extends: [{ content: { properties: { b: { x: STRING } } } }] },
    });
  });

  it.each([
    ['a nested value of the meta block', '@meta { id: "t" owner: { x: string } }'],
    ['a nested params field of the meta block', '@meta { id: "t" a: { params: { x: string } } }'],
  ])('reads %s', (_name, source) => {
    const result = parse(source);

    expect(result.errors).toEqual([]);
    expect(JSON.stringify(result.ast, WITHOUT_LOCATIONS)).toContain('"x":{"type":"TypeExpression"');
  });

  it.each(['params', '"params"'])('still reads meta %s as parameter definitions', (key) => {
    const result = parse(`@meta { id: "t" ${key}: { x: string, y?: number = 2 } }`);

    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({
      ast: {
        meta: {
          params: [
            { name: 'x', paramType: { kind: 'string' }, optional: false },
            { name: 'y', paramType: { kind: 'number' }, optional: true, defaultValue: 2 },
          ],
        },
      },
    });
  });

  it('round trips nested type names through the printer', () => {
    const source = `${META}@standards {
  a: { x: string, y: enum("p", "q"), b: [{ z: range(1..5) }] }
  params: { n: number }
}
`;
    const first = parseCanonical(source);
    const printed = printProgram(first.ast!, first.comments);
    const second = parse(printed);

    expect(second.errors).toEqual([]);
    expect(JSON.stringify(second.ast, WITHOUT_LOCATIONS)).toBe(
      JSON.stringify(parse(source).ast, WITHOUT_LOCATIONS)
    );
  });

  it('keeps the optional mark and the default of a nested field when printing', () => {
    const source = `${META}@standards {
  a: {
    x?: string = "d"
    y?: number
    z: [{ w?: "b" = "c" }]
  }
  b: {
    # note
    v?: boolean = true
  }
}
`;
    const first = parseCanonical(source);
    const printed = printProgram(first.ast!, first.comments);

    expect(printed).toContain('x?: string = "d"\n');
    expect(printed).toContain('y?: number\n');
    expect(printed).toContain('w?: "b" = "c"\n');
    expect(printed).toContain('# note\n');
    expect(printed).toContain('v?: boolean = true\n');
  });

  it.each([
    ['a block field', '@skills {\n  params?: {\n    x: string\n  } = {\n    x: "a"\n  }\n}\n'],
    [
      'a nested field',
      '@skills {\n  s: {\n    params?: {\n      x?: string = "d"\n    } = {\n      x: "a"\n    }\n  }\n}\n',
    ],
  ])('keeps the mark and the default of params in %s', (_name, source) => {
    const first = parseCanonical(META + source);

    expect(first.errors).toEqual([]);
    expect(JSON.stringify(first.ast)).toContain('"optional":true,"defaultValue"');
    expect(printProgram(first.ast!, first.comments)).toContain(source);
  });

  it('prints deeply nested defaults once per level', { timeout: 3000 }, () => {
    let value = '"z"';
    for (let depth = 0; depth < 24; depth++) value = `{ a?: "x" = ${value} }`;
    const first = parseCanonical(`${META}@standards { k?: "x" = ${value} }\n`);

    const printed = printProgram(first.ast!, first.comments);

    expect(parse(printed).errors).toEqual([]);
  });
});
