import { describe, expect, it } from 'vitest';
import { parse } from '../parse.js';

const META = '@meta { id: "t" syntax: "1.4.0" }\n';

function errorsOf(body: string): string[] {
  return parse(META + body, { filename: 'a.prs' }).errors.map((error) => error.message);
}

describe('keys reserved for source positions', () => {
  it.each([
    ['a block field', '@standards { loc: { file: "x" } }'],
    ['a quoted field', '@standards { "loc": { "line": 1 } }'],
    ['a nested field', '@standards { a: { b: { loc: { column: 1 } } } }'],
    ['a list item', '@standards { a: [{ loc: { offset: 1 } }] }'],
    ['a field default', '@standards { a: string = { loc: { line: 1 } } }'],
    ['a meta field', '@custom { loc: { city: "x", line: 2 } }'],
    ['an extend body field', '@extend standards.a { loc: { file: "x" } }'],
    ['a replaced field', '@extend standards { loc!: { file: "x" } }'],
    ['an extend path ending at loc', '@extend standards.a.loc { file: "x" }'],
    ['an extend path through loc', '@extend standards.a.loc.line { """x""" }'],
    ['an extend path ending at a second loc', '@extend standards.loc.loc { file: "x" }'],
    ['an extend path through a second loc', '@extend standards.a.loc.loc.file { """x""" }'],
    ['a loc field below an alias', '@use ./b as b\n@extend b.standards.loc { file: "x" }'],
    ['an override of a second loc', '@override standards.loc.loc { line: 1 }'],
    ['an override block', '@override standards.a.loc { offset: 1 }'],
    ['an override value', '@override standards.a.loc { { line: 1 } }'],
    ['an override path through loc', '@override standards.a.loc.column { 3 }'],
    ['a use argument', '@use ./b(p: { file: "x" })'],
    ['an inherit argument', '@inherit ./b(p: { type: "TextContent", line: 1 })'],
    ['an inline use argument', '@skills { @use ./b(p: { column: 1 }) }'],
  ])('refuses %s', (_name, body) => {
    const errors = errorsOf(body);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('reserved for source positions');
  });

  it.each([
    ['a text loc', '@standards { loc: "Warsaw" }'],
    ['other keys under loc', '@standards { loc: { city: "x" } }'],
    ['the reserved keys elsewhere', '@standards { a: { file: "x", line: 1 } }'],
    ['a text block under loc', '@standards { loc: """x""" }'],
    ['an extend adding other keys to loc', '@extend standards.a.loc { city: "x" }'],
    ['an extend of a block named loc', '@extend loc { file: "x" }'],
    ['an extend of a block named loc of an alias', '@use ./b as b\n@extend b.loc { file: "x" }'],
    [
      'an override of a block named loc of an alias',
      '@use ./b as b\n@override b.loc { file: "x" }',
    ],
    ['an extend below a key under loc', '@extend standards.a.loc.city { file: "x" }'],
    ['an override of loc with text', '@override standards.a.loc { "Warsaw" }'],
    ['an argument with other keys', '@use ./b(p: { city: "x" })'],
  ])('accepts %s', (_name, body) => {
    expect(errorsOf(body)).toEqual([]);
  });

  it('refuses a parameter default', () => {
    const result = parse('@meta { id: "t" params: { p: string = { offset: 1 } } }');

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toContain('reserved for source positions');
  });

  it('names the key and points at the field', () => {
    const result = parse(`${META}@standards {\n  loc: { line: 1 }\n}`, { filename: 'a.prs' });

    expect(result.errors[0]?.message).toContain('"line"');
    expect(result.errors[0]?.location).toMatchObject({ file: 'a.prs', line: 3, column: 3 });
  });
});
