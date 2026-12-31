import { describe, expect, it } from 'vitest';
import {
  getCompletionContext,
  hasFieldSeparator,
  type CompletionContext,
} from './completion-context.js';

function context(marked: string): CompletionContext {
  const offset = marked.indexOf('|');
  return getCompletionContext(marked.slice(0, offset) + marked.slice(offset + 1), offset);
}

/** One case for each source, all with the same answer. */
function answers(title: string, expected: CompletionContext, sources: readonly string[]): void {
  it.each(sources)(title, (source) => {
    expect(context(source)).toEqual(expected);
  });
}

describe('getCompletionContext', () => {
  answers('recognizes directives in %s', { kind: 'directive' }, [
    '|',
    '@|',
    '  @iden|tity {}',
    '@meta {} @|',
    '# """\n@|',
    '@identity { """text""" }\n|',
    '@context { @hea|',
    '@use ./rules\n@|',
    '@context { """"\n"""\n"""" }\n@|',
  ]);

  answers('offers nothing in %s', { kind: 'none' }, [
    '@identity { """mail @|here""" }',
    '@identity { """\n# @|\n',
    '@identity { """a "quoted" word @|',
    '@identity { """"\n"""\n@|\n"""" }',
    '@identity { """"\n"""\n@|',
    '@identity { """"\n@|',
    '  # @|',
    '@meta {} # @|more',
    '@meta { # } @|',
    '@meta { id: "x \\" @|x" }',
    "@meta { id: 'a@|b' }",
    '@meta { id: "x @|',
    "@meta { id: 'x @|",
    'owner: a@|',
    '@context { a: ""|',
    '@context { a: "x"|',
    '{ |',
    '@meta { id: |',
    '@meta { tags: [|',
    '@agents { a: { tools: [|',
    '@hooks { lint: { targets: { |',
    '@context { project: {{na|me}} }',
  ]);

  it.each([
    ['@meta { |', 'meta', 'block'],
    ['\uFEFF@meta { id: "# } @use" sy|ntax: "1.6.0" }', 'meta', 'block'],
    ['@guards { a: { content: """}""" } gl|', 'guards', 'block'],
    ['@meta { # """ {\r\n ta|', 'meta', 'block'],
    ['@meta { tags: ["@"] |', 'meta', 'block'],
    ['@extend standards { co|', 'standards', 'block'],
    ['@hooks { lint: { ev|', 'hooks', 'entry'],
    ['@skills { "my-skill": { | } }', 'skills', 'entry'],
    ['@agents { a: { tools: ["Read"] mo|', 'agents', 'entry'],
    ['@extend skills.review { |', 'skills', 'entry'],
  ])('finds the fields in %s', (source, block, scope) => {
    expect(context(source)).toEqual({ kind: 'field', block, scope });
  });

  answers('recognizes import paths in %s', { kind: 'path', directive: 'use' }, [
    '@use |',
    '@use @|',
    '@use @org/ru|les',
    '@use ./|',
    '@use github.com/a/b@|',
    '@context { @use ../ba|',
  ]);

  answers('recognizes parent paths in %s', { kind: 'path', directive: 'inherit' }, [
    '@inherit |',
    '@inherit ../ba|se',
  ]);

  answers('offers nothing behind a dot of a target in %s', { kind: 'none' }, [
    '@extend skills.|',
    '@extend skills.rev|',
    '@override standards.testing|',
    '@extend skills.review |',
    '@extend skills.review.examples { |',
    'mail@|',
  ]);

  answers('recognizes the next directive in %s', { kind: 'directive' }, [
    '@extend\n@me|',
    '@use ./a\n\n@he|',
    '\uFEFF@|',
    '@meta {\n\n@identity |',
  ]);

  answers(
    'offers the directives behind a block which is not closed in %j',
    { kind: 'directive' },
    ['', ' globs:', ' a =', ' -'].map((value) => `@guards {${value}\n@meta|`)
  );

  it('leaves a block which is not closed at the next top level block', () => {
    expect(context('@meta {\n  id: "a"\n\n@standards {\n  |')).toEqual({
      kind: 'field',
      block: 'standards',
      scope: 'block',
    });
  });

  it('keeps the block at a directive which belongs inside of it', () => {
    expect(context('@skills {\n@use ./a\n  |')).toEqual({
      kind: 'field',
      block: 'skills',
      scope: 'block',
    });
  });

  it('never throws at any offset of a broken file', () => {
    const source =
      '@meta { id: "x" }\r\n# note @\n@skills { a: { content: """\n \'q\' {{x}}\n""" } }\n@extend a.b {';
    for (let cut = 0; cut <= source.length; cut++) {
      for (let offset = 0; offset <= cut; offset++) {
        expect(() => getCompletionContext(source.slice(0, cut), offset)).not.toThrow();
      }
    }
  });

  it('answers fast in a long file with many quotes', () => {
    const source = '@standards {\n' + '  a: ["x", \'y\', """z""", "@"]\n'.repeat(1600) + '@extend ';
    const word = 'a'.repeat(100_000);
    const started = performance.now();
    getCompletionContext(source + word, source.length + word.length);

    expect(performance.now() - started).toBeLessThan(2000);
  });

  answers('offers no field inside of a value in %s', { kind: 'none' }, [
    '@guards { maxFileSize: 1.5|',
    '@guards { maxFileSize: 15|',
    '@guards { maxFileSize: -5|',
    '@guards { maxFileSize: 1.|',
    '@guards { maxFileSize: 1. |',
    '@guards { maxFileSize: 1|5 }',
    '@guards { maxFileSize: 15m|',
    '@guards { maxFileSize: 1e5|',
    '@hooks { a: { cwd: ./src|',
    '@hooks { a: { cwd: ../src/a|',
    '@standards { code: a.b|',
    '@standards { code: a/b|',
    '@meta { id? |',
  ]);

  answers(
    'offers fields behind a finished value in %s',
    { kind: 'field', block: 'guards', scope: 'block' },
    [
      '@guards { maxFileSize: 1.5 |',
      '@guards { maxFileSize: -5\n  |',
      '@guards { cwd: ./src |',
      '@guards { a: b.c, gl|',
    ]
  );

  answers('offers no directive at the place of a value in %s', { kind: 'none' }, [
    '@guards { globs: @|',
    '@guards { globs:\n  @he|',
    '@guards { globs: [ @|',
    '@guards { globs: ["a", @|',
    '@restrictions { - @|',
    '@context { a: {{ @|',
  ]);

  answers('keeps the directives where one can stand in %s', { kind: 'directive' }, [
    '@guards { @|',
    '@guards { maxFileSize: 1 @|',
    '@skills { a: { b: "c" }\n  @use|',
    '@context { """text""" @he|',
    '@restrictions { - "a"\n  @|',
  ]);

  it.each([':', ' : "1.6.0"', '?: string', '  !: 1', ' = 2'])(
    'sees the separator of a field in %j',
    (rest) => {
      expect(hasFieldSeparator(rest)).toBe(true);
    }
  );

  it.each(['', ' ', ' }', ' "x"', ', id: 1'])('sees no separator in %j', (rest) => {
    expect(hasFieldSeparator(rest)).toBe(false);
  });

  answers('recognizes targets in %s', { kind: 'block' }, [
    '@extend |',
    '@extend sta|ndards {',
    '@override |',
  ]);
});
