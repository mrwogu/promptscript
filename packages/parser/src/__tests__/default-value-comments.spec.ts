import { describe, expect, it } from 'vitest';
import type { MetaBlock } from '@promptscript/core';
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

  it.each([
    [
      'the default of the last field and behind it',
      '@params {\n  a: "x" = [\n    # in\n    1\n  ] # behind\n  # end\n}\n',
    ],
    [
      'a default of a default',
      '@params {\n  a: "x" = {\n    b?: 1 = [\n      # deep\n      2\n    ]\n  }\n}\n',
    ],
    [
      'the value when the default is a variable',
      '@meta {\n  id: "t"\n  syntax: "1.6.0"\n}\n@params {\n  a: [\n    # in\n    1\n  ] = ${LIST}\n}\n',
    ],
  ])('stay in %s', (_place, source) => {
    expect(format(source)).toBe(source);
  });

  it('are kept when they sit in an enum before or in the default', () => {
    const printed = format('@params {\n  a: enum("p", # one\n "q") = enum("r", # two\n "s")\n}\n');

    expect(printed).toContain('# one');
    expect(printed).toContain('# two');
  });
});

describe('comments in a list or object which is not in a block field default', () => {
  const META = '@meta {\n  id: "t"\n  syntax: "1.6.0"\n';

  it.each([
    [
      'a list in a list',
      '@standards {\n  a: [\n    [\n      # in\n      1\n    ],\n    2\n  ]\n}\n',
    ],
    [
      'the list which an override writes',
      `${META}}\n@override standards.code {\n  [\n    # in\n    1\n  ]\n}\n`,
    ],
  ])('stay in %s', (_place, source) => {
    expect(format(source)).toBe(source);
  });

  it.each([
    ['a list of a @meta field', '  tags: [\n    # in\n    "a", # behind\n    "b"\n  ]\n'],
    ['an object of a @meta field', '  owner: {\n    # in\n    name: "a" # behind\n  }\n'],
    [
      'a list deep in a @meta field',
      '  owner: {\n    teams: [\n      # in\n      "a",\n\n      "b"\n    ]\n  }\n',
    ],
    [
      'the default of a parameter',
      '  params: {\n    a: string = [\n      # in\n      1\n    ] # behind\n    b?: string\n  }\n',
    ],
    [
      'the object default of a parameter',
      '  params: {\n    a: string = {\n      k: 1\n      # in\n    }\n  }\n',
    ],
  ])('stay in %s', (_place, field) => {
    const source = `${META}${field}}\n`;

    expect(format(source)).toBe(source);
  });

  it.each([
    [
      'a field',
      `${META}  tags: [\n    # in\n    "a"\n  ]\n}\n`,
      `${META}  tags: ["b"]\n  # in\n}\n`,
    ],
    [
      'a parameter default',
      `${META}  params: {\n    a: string = [\n      # in\n      "a"\n    ]\n  }\n}\n`,
      `${META}  params: {\n    a: string = ["b"]\n    # in\n  }\n}\n`,
    ],
  ])('keep a comment when the value of %s was changed', (_place, source, printed) => {
    const parsed = parseCanonical(source);
    const ast = structuredClone(parsed.ast!);
    const meta = ast.meta as unknown as MetaBlock;
    if (meta.params) meta.params[0]!.defaultValue = ['b'];
    else meta.fields['tags'] = ['b'];

    expect(printProgram(ast, parsed.comments)).toBe(printed);
  });
});
