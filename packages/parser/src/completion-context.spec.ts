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

describe('getCompletionContext', () => {
  it.each([
    '|',
    '@|',
    '  @iden|tity {}',
    '@meta {} @|',
    '# """\n@|',
    '@identity { """text""" }\n|',
    '@context { @hea|',
    '@use ./rules\n@|',
    '@context { """"\n"""\n"""" }\n@|',
  ])('recognizes directives in %s', (source) => {
    expect(context(source)).toEqual({ kind: 'directive' });
  });

  it.each([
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
  ])('offers nothing in %s', (source) => {
    expect(context(source)).toEqual({ kind: 'none' });
  });

  it.each([
    ['@meta { |', 'meta'],
    ['\uFEFF@meta { id: "# } @use" sy|ntax: "1.6.0" }', 'meta'],
    ['@guards { a: { content: """}""" } gl|', 'guards'],
    ['@meta { # """ {\r\n ta|', 'meta'],
    ['@meta { tags: ["@"] |', 'meta'],
    ['@extend standards { co|', 'standards'],
  ])('finds block fields in %s', (source, block) => {
    expect(context(source)).toEqual({ kind: 'field', block, scope: 'block' });
  });

  it.each([
    ['@hooks { lint: { ev|', 'hooks'],
    ['@skills { "my-skill": { | } }', 'skills'],
    ['@agents { a: { tools: ["Read"] mo|', 'agents'],
    ['@extend skills.review { |', 'skills'],
  ])('finds named entry fields in %s', (source, block) => {
    expect(context(source)).toEqual({ kind: 'field', block, scope: 'entry' });
  });

  it.each([
    '@use |',
    '@use @|',
    '@use @org/ru|les',
    '@use ./|',
    '@use github.com/a/b@|',
    '@context { @use ../ba|',
  ])('recognizes import paths in %s', (source) => {
    expect(context(source)).toEqual({ kind: 'path', directive: 'use' });
  });

  it.each(['@inherit |', '@inherit ../ba|se'])('recognizes parent paths in %s', (source) => {
    expect(context(source)).toEqual({ kind: 'path', directive: 'inherit' });
  });

  it.each([
    '@extend skills.|',
    '@extend skills.rev|',
    '@override standards.testing|',
    '@extend skills.review |',
    '@extend skills.review.examples { |',
    'mail@|',
  ])('offers nothing behind a dot of a target in %s', (source) => {
    expect(context(source)).toEqual({ kind: 'none' });
  });

  it.each(['@extend\n@me|', '@use ./a\n\n@he|', '\uFEFF@|', '@meta {\n\n@identity |'])(
    'recognizes the next directive in %s',
    (source) => {
      expect(context(source)).toEqual({ kind: 'directive' });
    }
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

  it.each([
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
  ])('offers no field inside of a value in %s', (source) => {
    expect(context(source)).toEqual({ kind: 'none' });
  });

  it.each([
    '@guards { maxFileSize: 1.5 |',
    '@guards { maxFileSize: -5\n  |',
    '@guards { cwd: ./src |',
    '@guards { a: b.c, gl|',
  ])('offers fields behind a finished value in %s', (source) => {
    expect(context(source)).toEqual({ kind: 'field', block: 'guards', scope: 'block' });
  });

  it.each([
    '@guards { globs: @|',
    '@guards { globs:\n  @he|',
    '@guards { globs: [ @|',
    '@guards { globs: ["a", @|',
    '@restrictions { - @|',
    '@context { a: {{ @|',
  ])('offers no directive at the place of a value in %s', (source) => {
    expect(context(source)).toEqual({ kind: 'none' });
  });

  it.each([
    '@guards { @|',
    '@guards { maxFileSize: 1 @|',
    '@skills { a: { b: "c" }\n  @use|',
    '@context { """text""" @he|',
    '@restrictions { - "a"\n  @|',
  ])('keeps the directives where one can stand in %s', (source) => {
    expect(context(source)).toEqual({ kind: 'directive' });
  });

  it.each([':', ' : "1.6.0"', '?: string', '  !: 1', ' = 2'])(
    'sees the separator of a field in %j',
    (rest) => {
      expect(hasFieldSeparator(rest)).toBe(true);
    }
  );

  it.each(['', ' ', ' }', ' "x"', ', id: 1'])('sees no separator in %j', (rest) => {
    expect(hasFieldSeparator(rest)).toBe(false);
  });

  it.each(['@extend |', '@extend sta|ndards {', '@override |'])(
    'recognizes targets in %s',
    (source) => {
      expect(context(source)).toEqual({ kind: 'block' });
    }
  );
});
