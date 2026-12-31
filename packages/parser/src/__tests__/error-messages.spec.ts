import { describe, it, expect } from 'vitest';
import { createTokenInstance, type IRecognitionException, type IToken } from 'chevrotain';
import { createErrorMessages, describeParseErrors, visible } from '../grammar/error-messages.js';
import { tokenize } from '../lexer/lexer.js';
import { Identifier, Question } from '../lexer/tokens.js';
import { parse } from '../parse.js';
import MESSAGES from './__fixtures__/parse-error-messages.json' with { type: 'json' };

const META = '@meta {\n  id: "a"\n  syntax: "1.5.0"\n}\n';

const VALID = `@meta {
  id: "valid"
  syntax: "1.5.0"
}

@inherit @core/base
@use ./parts(tone: "calm", retries: 2) as parts

@identity {
  """
  You review code.
  """
}

@standards {
  code: ["a", "b",]
  nested: { depth: 1 flag: true, none: null }
  level: range(1..5)
  kind: enum("a", "b")
}

@restrictions {
  - "No secrets"
}

@skills {
  ship: {
    description: "Ship it"
    content: """
    Run the tests.
    """
  }
  @use ./phase
}

@extend standards.code {
  - "c"
}
`;

const errorsOf = (source: string): string[] =>
  parse(source, { filename: 'p.prs' }).errors.map(
    (e) => `${e.location?.line}:${e.location?.column} ${e.message}`
  );

describe('messages of parse errors', () => {
  it.each(MESSAGES as [string, string, string][])('explains %s', (_, body, expected) => {
    expect(errorsOf(META + body)[0]).toBe(expected);
    expect(parse(META + body).errors[0]?.code).toBe('PS1000');
  });

  it('has a place for an unclosed @meta at the end of the file', () => {
    expect(errorsOf('@meta {\n  id: "a"\n')).toEqual([
      '2:10 Missing "}" for the "{" on line 1. The file ends inside the block.',
    ]);
  });

  it('reports each missing comma once, and nothing which follows from it', () => {
    expect(errorsOf(META + '@standards {\n  code: ["a" "b" "c"]\n}\n')).toEqual([
      '6:13 Expected "," or "]" but found "b".',
      '6:17 Expected "," or "]" but found "c".',
    ]);
  });

  it('finds the commas of every list and every kind of item with one more parse', () => {
    const source =
      '@standards {\n  a: ["x" {k: 1} [2 3] {{y}} "w",]\n  b: ["p" "q"]\n' +
      '  c: range(1..5)\n  d: [c {e: 1}, "f" range(1..2)]\n}\n';

    expect(errorsOf(META + source)).toEqual([
      '6:10 Expected "," or "]" but found "{".',
      '6:17 Expected "," or "]" but found "[".',
      '6:20 Expected "," or "]" but found "3".',
      '6:23 Expected "," or "]" but found "{{".',
      '6:29 Expected "," or "]" but found "w".',
      '7:10 Expected "," or "]" but found "q".',
      '9:8 Expected "," or "]" but found "{".',
      '9:20 Expected "," or "]" but found "range".',
    ]);
  });

  it('reports what the parser said when it does not accept an added comma', () => {
    const tokens = tokenize('a: [1 2]').tokens;
    const error = {
      name: 'MismatchedTokenException',
      message: 'Expected "]" but found "2".',
      token: tokens[4]!,
      resyncedTokens: [],
      context: { ruleStack: [], ruleOccurrenceStack: [] },
    };

    const parseAgain = (fixed: IToken[]): IRecognitionException[] => [
      { ...error, token: fixed.find((token) => !tokens.includes(token))! },
    ];
    const described = describeParseErrors([error], tokens, parseAgain, 'a: [1 2]');

    expect(described).toEqual([
      { line: 1, column: 6, message: 'Expected "," or "]" but found "2".' },
    ]);
  });

  it.each([
    ['a list which ends with the file', '@context {\n  a: ["a" "b"', 'Missing "]"'],
    ['an "@" as the first token', '@}', 'Unexpected'],
  ])('stops at the end of %s', (_, source, expected) => {
    expect(errorsOf(source).join('\n')).toContain(expected);
  });

  it('says nothing of an open brace when the file ends after the name', () => {
    expect(errorsOf(META + '@context {\n  a: 1\n@extend')[0]).toBe('7:1 Unexpected "@".');
  });

  it('keeps the text of an error at a token which the source does not have', () => {
    const tokens = tokenize('a: 1').tokens;
    const error = {
      name: 'NotAllInputParsedException',
      message: 'Unexpected "x".',
      token: tokenize('x').tokens[0]!,
      resyncedTokens: [],
      context: { ruleStack: [], ruleOccurrenceStack: [] },
    };

    expect(describeParseErrors([error], tokens, () => [], 'a: 1')).toEqual([
      { line: 1, column: 1, message: 'Unexpected "x".' },
    ]);
  });

  it('still shows a second fault behind a missing comma', () => {
    expect(errorsOf(META + '@standards {\n  a: [1 2]\n  b ["y"]\n}\n')).toEqual([
      '6:8 Expected "," or "]" but found "2".',
      '7:5 Expected ":" but found "[".',
    ]);
  });

  it.each([
    ['a field in an object', '@guards {\n  api: {\n    only\n  }\n}', ['3:5 only']],
    ['names below each other', '@a {\n  one\n  two\n}', ['2:3 one', '3:3 two']],
    ['names in one line', '@a {\n  x: { one, two }\n}', ['2:8 one', '2:13 two']],
    ['the last field of a block', '@a {\n  b: 1\n  na\n}', ['3:3 na']],
    ['a field above another one', '@a {\n  na\n  b: 1\n}', ['2:3 na']],
    ['an object in a list', '@a {\n  x: [{ na }]\n}', ['2:9 na']],
  ])('points to the name when a colon and a value are missing: %s', (_, source, expected) => {
    expect(errorsOf(source)).toEqual(
      expected.map((text) => {
        const [place, name] = text.split(' ');
        return `${place} Expected ":" and a value after "${name}".`;
      })
    );
  });

  it.each([
    ['a value without a colon', 'x: { na "v" }', '2:11 Expected ":" but found "v".'],
    ['an object without a colon', 'x: { na { b: 1 } }', '2:11 Expected ":" but found "{".'],
    ['an equals sign', 'x: { na = 1 }', '2:11 Expected ":" but found "=".'],
    ['an optional field', 'x: { na? }', '2:8 Expected ":" and a value after this name.'],
    ['a string', 'x: { "one two" }', '2:8 Expected ":" and a value after this name.'],
    [
      'a name with a space',
      'x: { my name: "v" }',
      '2:8 A name with a space needs quotes, but found "my name".',
    ],
    [
      'a name with many spaces',
      'x: { my very long name: "v" }',
      '2:8 A name with a space needs quotes, but found "my very long name".',
    ],
    [
      'a name with spaces and a number in a word',
      'x: { my 2nd name: "v" }',
      '2:8 A name with a space needs quotes, but found "my 2nd name".',
    ],
    [
      'a number before the next field',
      'x: { depth 1 flag: true }',
      '2:14 Expected ":" but found "1".',
    ],
    ['true before the next field', 'on true off: false', '2:6 Expected ":" but found "true".'],
    [
      'a word before the next field',
      'mode fast strict: true',
      '2:8 Expected ":" but found "fast".',
    ],
    [
      'a type before the next field',
      'kind string flag: true',
      '2:8 Expected ":" but found "string".',
    ],
    ['two equals signs', 'x: { na == 1 }', '2:11 Expected ":" but found "=".'],
    ['two equals signs with a space', 'x: { na = = 1 }', '2:11 Expected ":" but found "=".'],
    ['an object in the next line', 'na\n  { b: 1 }', '3:3 Expected ":" but found "{".'],
    ['a list in the next line', 'na\n  ["b"]', '3:3 Expected ":" but found "[".'],
    ['a placeholder in the next line', 'na\n  {{ v }}', '3:3 Expected ":" but found "{{".'],
    ['a range in the next line', 'na\n  range(1..2)', '3:3 Expected ":" but found "range".'],
    ['a text in the next line', 'na\n  """\n  Text\n  """', '3:3 Expected ":" but found "Text".'],
  ])('gives one error for %s', (_, line, expected) => {
    expect(errorsOf(`@a {\n  ${line}\n}`)).toEqual([expected]);
  });

  it.each([
    ['x: { na = user:my word one@two }'],
    ['x: { na = user:my word more one@two }'],
    ['na\n  my word one@two'],
  ])('repeats no word before one with "@": %s', (line) => {
    const errors = errorsOf(`@a {\n  ${line}\n}`);

    expect(errors[0]).toBeDefined();
    expect(errors.join()).not.toContain('word');
    expect(errors.join()).not.toMatch(/"my/);
  });

  it('repeats no name with a space in front of a word with "@"', () => {
    expect(errorsOf('@a {\n  x: { my name:one@two }\n}')[0]).toMatch(
      /^2:8 A name with a space needs quotes, but found text which is not shown/
    );
  });

  it('still names a word before a path with a version', () => {
    expect(errorsOf('@a {}\nusee @acme/parts@1.0.0')[0]).toContain('"usee"');
  });

  it('gives the errors of both kinds in the order of the source', () => {
    expect(errorsOf('@a {\n  one\n  two: ["b" "c"]\n  three\n}')).toEqual([
      '2:3 Expected ":" and a value after "one".',
      '3:12 Expected "," or "]" but found "c".',
      '4:3 Expected ":" and a value after "three".',
    ]);
  });

  it.each([
    ['a word which goes on in the next line', '@a {\n  @use ./c into\n    "x"\n  na\n}', '4:3'],
    [
      'a header with its title in the next line',
      '@a {\n  @header overview\n    "T"\n  na\n}',
      '4:3',
    ],
  ])('finds the missing colon behind %s', (_, source, place) => {
    expect(errorsOf(source)).toEqual([`${place} Expected ":" and a value after "na".`]);
  });

  it('finds no missing colon in valid parts of a broken file', () => {
    const source = `@use ./a
  as
  b
@a {
  @header overview
    "Title"
  @header
    "Title"
  @use ./c into
    "x"
  text:
    "value"
  -
    "item"
  kind: enum("a",
    "b")
  type: string =
    "x"
  shown: {{
    name
  }}
}
@override a.b {
  "new"
}
@override a.c {
  name
}
`;

    expect(errorsOf(source)).toEqual([]);
    expect(errorsOf(`${source}@re`)).toEqual([expect.stringContaining('after "@re"')]);
  });

  it('keeps two separate faults', () => {
    expect(errorsOf(META + '@standards {\n  a ["x"]\n}\n@restrictions {\n  b ["y"]\n}\n')).toEqual([
      '6:5 Expected ":" but found "[".',
      '9:5 Expected ":" but found "[".',
    ]);
  });

  it('cuts a long text and shows only its first line', () => {
    const long = 'Validate every request body before you use it, and every header too';

    expect(errorsOf(META + `@standards {\n  code: ["a" "${long}"]\n}\n`)[0]).toContain(
      'but found "Validate every request body before you u...".'
    );
    expect(
      errorsOf(META + '@standards {\n  code: ["a" """\nfirst\nsecond\n"""]\n}\n')[0]
    ).toContain('but found "first...".');
  });

  it('writes control characters as escapes', () => {
    expect(errorsOf(META + 'hello\u0007 world\n')[0]).toBe('5:6 Unexpected character "\\u0007".');
  });

  it('names a token without a symbol by its type', () => {
    const actual = createTokenInstance(Identifier, 'x', 0, 0, 1, 1, 1, 1);
    const previous = actual;

    expect(
      createErrorMessages(() => 'x').buildMismatchTokenMessage({
        expected: { ...Question, name: 'Other' },
        actual,
        previous,
        ruleName: 'field',
      })
    ).toBe('Expected Other but found "x".');
  });

  it('reads a valid file without errors, into the same program', () => {
    const result = parse(VALID, { filename: 'valid.prs' });

    expect(result.errors).toEqual([]);
    expect(result.ast).toMatchSnapshot();
  });

  it('writes control and format characters as escapes', () => {
    expect(visible('a\u0007b\u202Ec')).toBe('a\\u0007b\\u202ec');
  });
});
