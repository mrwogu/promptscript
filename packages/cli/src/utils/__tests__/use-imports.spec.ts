import { describe, expect, it } from 'vitest';
import { readImports } from '../use-imports.js';

const Q4 = '"'.repeat(4);
const Q3 = '"'.repeat(3);
const META = '@meta { id: "a" syntax: "1.6.0" }';

function read(lines: string[], eol = '\n'): { paths: string[]; spans: string[]; valid: boolean } {
  const source = lines.join(eol);
  const { uses, valid } = readImports(source, 'project.prs');
  return {
    paths: uses.map((use) => use.path),
    spans: uses.map((use) => source.slice(use.start, use.end)),
    valid,
  };
}

describe('readImports', () => {
  it.each(['\n', '\r\n'])('reads a whole import of several lines with %j', (eol) => {
    const use = ['@use ../skills/real(', '  x: "1)",', '  y: 2', ') as foo'].join(eol);

    expect(read([META, use, `@use${eol}  ./next into "skills/x"`], eol)).toEqual({
      paths: ['../skills/real', './next'],
      spans: [use, `@use${eol}  ./next into "skills/x"`],
      valid: true,
    });
  });

  it('leaves out a comment after an import', () => {
    const result = read([META, '@use ../skills/real # note', '@use ../skills/new(x: "1") # n']);

    expect(result.paths).toEqual(['../skills/real', '../skills/new']);
    expect(result.spans).toEqual(['@use ../skills/real', '@use ../skills/new(x: "1")']);
  });

  it.each([
    ['a text block', ['@identity {', `  ${Q3}`, '@use ./text', `  ${Q3}`, '}']],
    ['a long fence', ['@identity {', `  ${Q4}`, '@use ./text', `  ${Q4}`, '}']],
    ['a string', ['@identity {', '  role: "', '@use ./text', '"', '}']],
    ['a comment', [`# ${Q3}`, '# @use ./text']],
  ])('does not take text in %s for an import', (_name, lines) => {
    expect(read([META, '@use ./real', ...lines]).paths).toEqual(['./real']);
  });

  it('reads a file of an older syntax as the parser does', () => {
    const text = ['{', `  ${Q4}`, `  text ${Q3}`, '}'];
    const result = read([
      META,
      `@identity ${text.join('\n')}`,
      '@use ../skills/real',
      `@context ${text.join('\n')}`,
    ]);

    expect(result).toMatchObject({ paths: ['../skills/real'], valid: true });
  });

  it('reads an inline import of a block', () => {
    const source = [META, '@use ./top', '@skills {', '  @use ./inline', '}'].join('\n');

    expect(readImports(source, 'project.prs').uses).toEqual([
      expect.objectContaining({ path: './top', topLevel: true }),
      expect.objectContaining({ path: './inline', topLevel: false }),
    ]);
  });

  it.each(['@extend skills {', '@override skills {'])('reads an import inside %s', (header) => {
    const result = read(['@meta { id: "a" syntax: "1.7.0" }', header, '  @use ./inline', '}']);

    expect(result).toMatchObject({ paths: ['./inline'], valid: true });
  });

  it('reads only the imports among the entries of replaced blocks and values', () => {
    const result = read([
      '@meta { id: "a" syntax: "1.7.0" }',
      '@override skills {',
      '  a: "b"',
      '  @use ./inline',
      '}',
      '@override skills.a { "c" }',
    ]);

    expect(result).toMatchObject({ paths: ['./inline'], valid: true });
  });

  it('reads the span of @inherit', () => {
    const source = `${META}\n@inherit ./base(\n  x: "1"\n)\n`;

    const { inherit } = readImports(source, 'project.prs');

    expect(source.slice(inherit!.start, inherit!.end)).toBe('@inherit ./base(\n  x: "1"\n)');
  });

  it('reads the span of an @inherit that follows a @use', () => {
    const source = `${META}\n@use ../skills/new\n@inherit ./base(\n  x: "1"\n)\n`;

    const { inherit, valid } = readImports(source, 'project.prs');

    expect(valid).toBe(true);
    expect(source.slice(inherit!.start, inherit!.end)).toBe('@inherit ./base(\n  x: "1"\n)');
  });

  it('reads an import behind a byte order mark', () => {
    expect(read(['\uFEFF@use ./real']).paths).toEqual(['./real']);
  });

  it.each([
    ['an unclosed string', ['@identity { role: "abc }']],
    ['apostrophes', ["@identity { a: don't }", "@context { b: won't }"]],
  ])('keeps the imports of a source with %s', (_name, broken) => {
    const result = read([META, '@use ./one # note', ...broken, '@use ./two as t'], '\r\n');

    expect(result).toEqual({
      paths: ['./one', './two'],
      spans: ['@use ./one', '@use ./two as t'],
      valid: false,
    });
  });

  it('reads the span of an import as an older syntax is parsed', () => {
    const use = ['@use ./foo(', `  a: ${Q4}`, `  ${Q3},`, '  b:', `  ${Q4}`, '  (', `  ${Q3}`, ')'];

    const result = read([META, ...use]);

    expect(result).toEqual({ paths: ['./foo'], spans: [use.join('\n')], valid: true });
  });

  const BROKEN = '@context { a: } }';

  it.each([
    ['a text block', Q3],
    ['a long fence', Q4],
  ])('leaves out a @use line in %s of a source that does not parse', (_name, quotes) => {
    const text = ['@identity {', `  ${quotes}`, '@use ./text # note', `  ${quotes}`, '}'];

    expect(read([META, ...text, BROKEN, '@use ./real'])).toMatchObject({
      paths: ['./real'],
      valid: false,
    });
  });

  it.each([
    ['a block header', ['@context {', `  ${Q3}`]],
    ['a field with a comment', ['@skills { a: { # c', '  content: # d', `  ${Q3}`]],
    ['a header on the line of the quotes', [`@context { ${Q3}`]],
  ])('keeps the @use lines after an unclosed fence that pairs with %s', (_name, next) => {
    const lines = ['@identity {', `  ${Q3}`, '}', '@use ./real', ...next, 'x', `  ${Q3}`, '}'];

    expect(read(lines).paths).toContain('./real');
  });

  const UNCLOSED = ['@identity {', `  ${Q3}`, '  You help.', '}'];

  it.each([
    ['quotes after a field', ['@context {', '  a: "b"', `  ${Q3}`, '  T', `  ${Q3}`, '}']],
    ['a comment before the next text', ['@context {', '  # c', `  ${Q3}`, '  T', `  ${Q3}`, '}']],
    [
      'a list of texts',
      ['@context {', '  a: [', '  "b",', `  ${Q3}`, '  T', `  ${Q3}`, '  ]', '}'],
    ],
    ['a block without its opening quotes', ['@context {', '  T', `  ${Q3}`, '}', '}']],
  ])('keeps a @use line after an unclosed fence, before %s', (_name, next) => {
    for (const eol of ['\n', '\r\n']) {
      const result = read([META, ...UNCLOSED, '@use ../v/real', ...next], eol);

      expect(result).toMatchObject({ paths: ['../v/real'], valid: false });
    }
  });

  it('keeps a @use line after an unclosed fence in an indented source', () => {
    const lines = [
      '  @identity {',
      `    ${Q3}`,
      '  }',
      '  @use ../v/real',
      '  @context {',
      '    a: "b"',
      `    ${Q3}`,
      '    T',
      `    ${Q3}`,
      '  }',
    ];

    expect(read(lines)).toMatchObject({ paths: ['../v/real'], valid: false });
  });

  it('keeps a @use line between an unclosed fence and a block header', () => {
    const lines = ['@identity {', `  ${Q3}`, '@use ./real', '@context {', '  # c', `  ${Q3}`];

    expect(read(lines).paths).toEqual(['./real']);
  });

  it('keeps the @use lines after an unclosed long fence', () => {
    const lines = ['@identity {', `  ${Q4}`, '}', '@use ./real', `x ${Q3}`];

    expect(read(lines)).toMatchObject({ paths: ['./real'], valid: false });
  });

  it('takes the line of an unclosed list that ends the source', () => {
    expect(read(['@use ./open('])).toMatchObject({ spans: ['@use ./open('], valid: false });
  });

  it('keeps a path that the lexer cannot read', () => {
    const result = read(['@use my dir/skill as s', '@use ./open(', '  x: "1"']);

    expect(result.paths).toEqual(['my dir/skill', './open']);
    expect(result.spans[0]).toBe('@use my dir/skill as s');
  });
});
