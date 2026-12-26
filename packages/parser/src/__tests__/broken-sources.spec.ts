import { describe, it, expect } from 'vitest';
import { createParser } from '../grammar/parser.js';
import { tokenize } from '../lexer/lexer.js';
import { parse } from '../parse.js';

const SOURCES = [
  `@meta {
  id: "a"
  syntax: "1.5.0"
}
@inherit @core/base(tone: "calm")
@use ./parts(x: 1, y: range(1..5), z: ["a", {k: 1}]) as parts
`,
  `@standards {
  code: ["a" "b", [1 2], {{x}}]
  kind: enum("a", "b")
  nested: { a: 1, b: [c d] }
  @use ./phase(n: 1)
}
`,
  `@extend standards.code {
  - "c"
}
@skills {
  ship: { content: """
    Run.
    """ }
}
@use ./a(x: 1 y:)
@identity {}
`,
];

/** Every source which is cut before, loses, or swaps one of its tokens. */
function mutate(source: string): string[] {
  const spans = tokenize(source).tokens.map((t) => [t.startOffset, t.endOffset! + 1] as const);
  return spans.flatMap(([start, end], i) => {
    const without = source.slice(0, start) + source.slice(end);
    const next = spans[i + 1];
    const swapped = next
      ? source.slice(0, start) +
        source.slice(next[0], next[1]) +
        source.slice(end, next[0]) +
        source.slice(start, end) +
        source.slice(next[1])
      : without;
    return [source.slice(0, start), without, swapped];
  });
}

/** Whether the grammar itself refuses the source, before any text is made for it. */
function isBroken(source: string): boolean {
  const lexed = tokenize(source);
  const parser = createParser();
  parser.input = lexed.tokens;
  parser.program();
  return lexed.errors.length > 0 || parser.errors.length > 0;
}

describe('broken sources', () => {
  it('returns from every mutation, with an error for each broken one', () => {
    const silent: string[] = [];

    for (const source of SOURCES.flatMap(mutate)) {
      const { errors } = parse(source);
      if (errors.length === 0 && isBroken(source)) silent.push(source);
    }

    expect(silent).toEqual([]);
  });

  it.each([
    ['unclosed lists', '[ 1 '.repeat(8000)],
    ['unclosed parameters', '( a: 1 '.repeat(8000)],
    ['a chain of names', '1 ' + 'a: '.repeat(30000)],
  ])('reads a long run of %s after a missing comma', (_, rest) => {
    const source = `@context {\n  z: ["x" "y"]\n  a: [ ${rest}\n}\n`;
    const start = performance.now();

    const { errors } = parse(source);

    expect(errors.length).toBeGreaterThan(0);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
