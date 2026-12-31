import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatSource } from '../format.js';
import { findSourceLoss } from '../source-loss.js';

const printOverride = vi.hoisted(() => ({ output: undefined as string | undefined }));

vi.mock('../printer.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../printer.js')>();
  return {
    ...actual,
    printProgram: (...args: Parameters<typeof actual.printProgram>): string =>
      printOverride.output ?? actual.printProgram(...args),
  };
});

const MESSY = '@meta{id:"a" syntax:"1.0.0"}\n\n\n@identity{\n"""\nHi\n"""\n}';
const CLEAN = '@meta {\n  id: "a"\n  syntax: "1.0.0"\n}\n\n@identity {\n  """\n    Hi\n  """\n}\n';

describe('formatSource', () => {
  afterEach(() => {
    printOverride.output = undefined;
  });

  it('prints the canonical form', () => {
    expect(formatSource(MESSY)).toEqual({ ok: true, formatted: CLEAN });
  });

  it('returns a canonical source as it is', () => {
    expect(formatSource(CLEAN)).toEqual({ ok: true, formatted: CLEAN });
  });

  it('keeps the byte order mark', () => {
    expect(formatSource(`\uFEFF${MESSY}`)).toEqual({ ok: true, formatted: `\uFEFF${CLEAN}` });
  });

  it('does not format a source with errors', () => {
    const result = formatSource('@meta {', 'a.prs');

    expect(result).toMatchObject({ ok: false, problem: 'syntax' });
    expect(
      result.ok === false && result.problem === 'syntax' && result.errors[0]?.location
    ).toEqual(expect.objectContaining({ file: 'a.prs' }));
  });

  it('refuses output that does not parse', () => {
    printOverride.output = '@meta {{{ garbage';

    expect(formatSource(MESSY)).toEqual({ ok: false, problem: 'unparseable' });
  });

  it('refuses output that parses to a different program', () => {
    printOverride.output = '@meta {\n  id: "a"\n  syntax: "1.0.0"\n}\n@identity {\n  x: 1\n}\n';

    expect(formatSource(MESSY)).toEqual({ ok: false, problem: 'changed' });
  });

  it('refuses output that adds a syntax feature', () => {
    printOverride.output = '@identity {\n  a: ${A}\n}\n';

    expect(formatSource('@identity { a: "${A}" }')).toEqual({ ok: false, problem: 'changed' });
  });

  const TWICE = 'A field which stands twice keeps only its last value';

  it.each([
    ['@meta{id:"keep" id:"replace" syntax:"1.6.0"}', 'id', 1, 10],
    ['@meta{id:"a" syntax:"1.6.0" x:{n:"one" n:"two"}}', 'n', 1, 34],
    ['@meta{id:"a" syntax:"1.6.0"}\n@use ./b(o: {a:1 b:2 a:1})', 'a', 2, 22],
    ['@meta{syntax:"1.6.0"}\n@use ./b(o: {a:{n:1} a:{n:2}})', 'a', 2, 19],
    ['@meta{syntax:"1.6.0"}\n@use ./b(o: {a:[1] a:[2]})', 'a', 2, 17],
  ])('says which field stands twice: %s', (source, field, line, column) => {
    expect(formatSource(source)).toEqual({
      ok: false,
      problem: 'lossy',
      message: `A value of the field "${field}" at line ${line}, column ${column} would get lost. ${TWICE}.`,
      line,
      column,
    });
  });

  it.each([
    ['@use ./b(o: {a: 1 = 2})', '`=`', 19],
    ['@use ./b(o: {a?: 1})', '`?`', 15],
  ])('only says what would get lost when no field stands twice: %s', (use, what, column) => {
    expect(formatSource(`@meta{syntax:"1.6.0"}\n${use}`)).toMatchObject({
      ok: false,
      message: `${what} at line 2, column ${column} would get lost.`,
    });
  });

  it('joins a title although numbers as keys change the order', () => {
    const source = '@meta{syntax:"1.6.0" x:{z:1 "1":"a"}}\n@identity{ """## A""" """b""" }';

    expect(formatSource(source)).toMatchObject({ ok: true });
  });

  it('refuses lost texts which no title joins', () => {
    const source = '@meta{syntax:"1.6.0" x:{a:["""p""", """r"""] a:["""q"""]}}';

    expect(formatSource(source)).toMatchObject({ ok: false, problem: 'lossy' });
  });

  it('keeps a field which stands twice in a value of a block', () => {
    const result = formatSource('@context{n:{a:"one" a:"two"}}');

    expect(result).toMatchObject({ ok: true });
    expect(result).toHaveProperty('formatted', expect.stringMatching(/"one"[\s\S]*"two"/));
  });

  it('refuses a number which would be rounded', () => {
    const result = formatSource(
      '@meta{id:"a" syntax:"1.6.0"}\n@context {\n  n: 9007199254740993\n}'
    );

    expect(result).toEqual({
      ok: false,
      problem: 'lossy',
      message:
        'The number 9007199254740993 at line 3, column 6 would be written as 9007199254740992.',
      line: 3,
      column: 6,
    });
  });

  it('refuses output which lost a comment', () => {
    printOverride.output = CLEAN;

    expect(formatSource(`# why\n${MESSY}`)).toMatchObject({
      ok: false,
      problem: 'lossy',
      message: 'The comment at line 1, column 1 would get lost.',
    });
  });

  it.each([
    "@meta{id:'a' syntax:\"1.6.0\"}\n@context{n:007 m:1.50 z:-0 s:'x\\d' t:true}",
    '@meta{syntax:"1.6.0" params:{p?: string = "x", q?: enum("a","b") = "a", r?: number}}',
    '@meta{syntax:"1.6.0"}\n@use ./b(x: 1) as c\n@use ./d()\n@identity{"""\n  ##   Title\n\n  Text\n"""}',
    '@meta{syntax:"1.6.0"}\n@restrictions { - "a" }\n@restrictions { - "a" }\n@context{a: {} b: [] "c d": 1}',
    '@meta{syntax:"1.6.0"}\n@context{o?: {a: 1}}',
    '@meta{syntax:"1.6.0"}\n@identity{ """## A""" """b""" }',
    '@meta{syntax:"1.6.0"}\n@extend identity{ """##  A""" """b""" }',
    '@meta{syntax:"1.6.0"}\n@context{x: ["""## A""", """b"""]}',
    '@meta{syntax:"1.6.0"}\n@use ./b(o: {z:1 "1": "a"})',
    '# a\n@meta{syntax:"1.6.0"} # b\n# a',
  ])('formats a source which only changes its spelling: %s', (source) => {
    expect(formatSource(source)).toMatchObject({ ok: true });
  });
});

describe('a loss behind a joined title', () => {
  it('names the place of the loss, not of the title', () => {
    const source =
      '@meta{syntax:"1.6.0"}\n@identity{ """## A""" """b""" }\n@context{n: 9007199254740993}';

    expect(formatSource(source)).toMatchObject({ ok: false, problem: 'lossy', line: 3 });
  });
});

describe('a printed text which only has more', () => {
  it('has lost nothing', () => {
    const read = (text: string): { text: string; comments: [] } => ({ text, comments: [] });

    expect(findSourceLoss(read('@context{a: 1}'), read('@context{a: 1 b: 2}'))).toBeUndefined();
  });
});
