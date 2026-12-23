import { describe, expect, it } from 'vitest';
import { parseCanonical, printProgram } from '../index.js';

/** Print, and check that a second print changes nothing. */
function format(source: string): string {
  const parsed = parseCanonical(source);
  expect(parsed.errors).toEqual([]);
  const printed = printProgram(parsed.ast!, parsed.comments);
  const again = parseCanonical(printed);
  expect(again.errors).toEqual([]);
  expect(printProgram(again.ast!, again.comments)).toBe(printed);
  return printed;
}

const PRIMARIES: [string, string][] = [
  ['a scalar', '"x"'],
  ['a type name', 'string'],
  ['an array', '[\nINDENT  # of the value\nINDENT  1\nINDENT]'],
  ['an object', '{\nINDENT  # of the value\nINDENT  k: 1\nINDENT}'],
];
const DEFAULTS: [string, string][] = [
  ['an array', '[\nINDENT  # first\nINDENT  1, # one\nINDENT  2\nINDENT  # last\nINDENT]'],
  ['an object', '{\nINDENT  # first\nINDENT  m: 1 # one\n\nINDENT  n: 2\nINDENT  # last\nINDENT}'],
  ['a nested container', '{\nINDENT  m: [\nINDENT    # deep\nINDENT    1\nINDENT  ]\nINDENT}'],
];
const CASES = PRIMARIES.flatMap(([primary, value]) =>
  DEFAULTS.map(([name, fallback]) => [primary, name, `${value} = ${fallback}`] as const)
);

describe('comments in the default of a field', () => {
  it.each(CASES)('stay in place in a block field: %s with %s', (_primary, _default, text) => {
    const source = `@params {\n  a?: ${text.replaceAll('INDENT', '  ')}\n  b: 1 # after\n}\n`;

    expect(format(source)).toBe(source);
  });

  it.each(CASES)('stay in place in a nested field: %s with %s', (_primary, _default, text) => {
    const field = `    a?: ${text.replaceAll('INDENT', '    ')}\n`;
    const source = `@standards {\n  o: {\n${field}    b: 1 # after\n  }\n  c: 2\n}\n`;

    expect(format(source)).toBe(source);
  });

  it('stay in the default of the last field and behind it', () => {
    const source = '@params {\n  a: "x" = [\n    # in\n    1\n  ] # behind\n  # end\n}\n';

    expect(format(source)).toBe(source);
  });

  it('stay in a default of a default', () => {
    const source = '@params {\n  a: "x" = {\n    b?: 1 = [\n      # deep\n      2\n    ]\n  }\n}\n';

    expect(format(source)).toBe(source);
  });

  it('stay in the value when the default is a variable', () => {
    const source =
      '@meta {\n  id: "t"\n  syntax: "1.6.0"\n}\n@params {\n  a: [\n    # in\n    1\n  ] = ${LIST}\n}\n';

    expect(format(source)).toBe(source);
  });

  it('are kept when they sit in an enum before or in the default', () => {
    const printed = format('@params {\n  a: enum("p", # one\n "q") = enum("r", # two\n "s")\n}\n');

    expect(printed).toContain('# one');
    expect(printed).toContain('# two');
  });
});
