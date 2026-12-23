import { describe, expect, it } from 'vitest';
import { parse } from '../index.js';
import { tokenize } from '../lexer/lexer.js';

const META = '@meta { id: "t" syntax: "1.6.0" }\n';

const names = (source: string): string[] =>
  tokenize(source).tokens.map((token) => token.tokenType.name);

const withoutLocations = (source: string): string =>
  JSON.stringify(parse(META + source).ast, (key, value: unknown) =>
    key === 'loc' || key === 'fieldLocs' ? undefined : value
  );

describe('braces written without a space', () => {
  it.each([
    [
      'two closing braces',
      '@standards { code: { style: "strict" }}',
      '@standards { code: { style: "strict" } }',
    ],
    [
      'three closing braces',
      '@standards { a: { b: { c: 1 }}}',
      '@standards { a: { b: { c: 1 } } }',
    ],
    [
      'closing braces after a template',
      '@standards { a: { b: {{x}}}}',
      '@standards { a: { b: {{x}} } }',
    ],
    [
      'an override with an object value',
      '@override standards.a {{ x: "y" }}',
      '@override standards.a { { x: "y" } }',
    ],
    [
      'an override with a quoted key',
      '@override standards.a {{ "x": 1 }}',
      '@override standards.a { { "x": 1 } }',
    ],
    [
      'a comment before the first key',
      '@override standards.a {{ # note\n x: 1 }}',
      '@override standards.a { { x: 1 } }',
    ],
    [
      'an override with an empty object',
      '@override standards.a {{}}',
      '@override standards.a { { } }',
    ],
  ])('reads %s', (_name, source, spaced) => {
    expect(parse(META + source).errors).toEqual([]);
    expect(withoutLocations(source)).toBe(withoutLocations(spaced));
  });

  it.each(['{{name}}', '{{ name }}', '{{\n  name\n}}'])(
    'still reads %j as a template',
    (source) => {
      expect(names(source)).toEqual(['TemplateOpen', 'Identifier', 'TemplateClose']);
    }
  );

  it('reads the braces of objects one by one', () => {
    expect(names('{ a: { b: 1 }}').slice(-2)).toEqual(['RBrace', 'RBrace']);
  });
});

describe('closing braces with nothing open', () => {
  it('should be reported', () => {
    expect(parse('}}').errors).not.toEqual([]);
  });
});
