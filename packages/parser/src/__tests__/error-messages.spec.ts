import { describe, it, expect } from 'vitest';
import { createTokenInstance } from 'chevrotain';
import { describeParseErrors, errorMessages, visible } from '../grammar/error-messages.js';
import { tokenize } from '../lexer/lexer.js';
import { Identifier, Question } from '../lexer/tokens.js';
import { parse } from '../parse.js';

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
  it.each([
    [
      'a block which is not closed',
      '@standards {\n  code: ["a"]\n',
      '6:14 Missing "}" for the "{" on line 5. The file ends inside the block.',
    ],
    [
      'a nested block which is not closed',
      '@standards {\n  code: {\n    a: 1\n',
      '7:9 Missing "}" for the "{" on line 6. The file ends inside the block.',
    ],
    [
      'a list which is not closed',
      '@standards {\n  code: ["a"\n',
      '6:13 Missing "]" for the "[" on line 6. The file ends inside the list.',
    ],
    [
      'parameters which are not closed',
      '@use ./a(x: 1\n',
      '5:14 Missing ")" for the "(" on line 5. The file ends inside the parameters.',
    ],
    [
      'the next block inside an open one',
      '@standards {\n  a: 1\n@restrictions {\n  - "x"\n}\n',
      '7:1 The "{" on line 5 is still open where "@restrictions" starts.',
    ],
    [
      'an extension inside an open block',
      '@standards {\n  a: 1\n@extend standards {\n  b: 2\n}\n',
      '7:1 The "{" on line 5 is still open where "@extend" starts.',
    ],
    [
      'a block inside an open nested one',
      '@standards {\n  code: {\n    a: 1\n@restrictions {\n  - "x"\n}\n',
      '8:1 The "{" on line 6 is still open where "@restrictions" starts.',
    ],
    [
      'a missing comma in a list',
      '@standards {\n  code: ["a" "b"]\n}\n',
      '6:13 Expected "," or "]" but found "b".',
    ],
    [
      'a missing comma between lines',
      '@standards {\n  code: [\n    "a"\n    "b"\n  ]\n}\n',
      '7:8 Expected "," or "]" but found "b".',
    ],
    [
      'a missing comma before a number',
      '@standards {\n  code: [1 2]\n}\n',
      '6:11 Expected "," or "]" but found "2".',
    ],
    [
      'a missing comma between parameters',
      '@use ./a(x: 1 y: 2)\n',
      '5:14 Expected "," or ")" but found "y".',
    ],
    [
      'a missing comma in an enum',
      '@standards {\n  kind: enum("a" "b")\n}\n',
      '6:17 Expected "," or ")" but found "b".',
    ],
    [
      'a field inside an open list',
      '@standards {\n  code: ["a"\n  other: 1\n}\n',
      '7:3 Expected "]" but found "other".',
    ],
    [
      'a list closed by a brace',
      '@standards {\n  code: ["a", "b"\n}\n',
      '7:1 Expected "]" but found "}".',
    ],
    ['a missing colon', '@standards {\n  code ["a"]\n}\n', '6:8 Expected ":" but found "[".'],
    ['a doubled colon', '@standards {\n  code:: 1\n}\n', '6:8 Expected a value but found ":".'],
    ['a missing value', '@standards {\n  code:\n}\n', '7:1 Expected a value but found "}".'],
    [
      'a value at the end of the file',
      '@standards {\n  code:',
      '6:8 Missing "}" for the "{" on line 5. The file ends inside the block.',
    ],
    [
      'a comma too many in front',
      '@standards {\n  code: [, "a"]\n}\n',
      '6:10 Expected "]" but found ",".',
    ],
    [
      'a block without its brace',
      '@standards\n  code: ["a"]\n}\n',
      '5:1 Expected "{" after "@standards" but found "code".',
    ],
    [
      'a block name at the end',
      '@identity',
      '5:1 Expected "{" after "@identity", but the file ends here.',
    ],
    ['a brace too many', '@standards {\n}\n}\n', '7:1 Unexpected "}". No block is open here.'],
    [
      'a bracket outside of a block',
      ']\n',
      '5:1 Unexpected "]". Expected a block such as "@identity { ... }".',
    ],
    [
      'text outside of a block',
      'hello world\n',
      '5:1 Unexpected "hello". Expected a block such as "@identity { ... }".',
    ],
    [
      'an import without a path',
      '@use\n',
      '5:5 Expected a path after "@use" but the file ends here.',
    ],
    ['an import of a string', '@use "a"\n', '5:6 Expected a path after "@use" but found "a".'],
    ['an extension without a name', '@extend {\n}\n', '5:9 Expected a name but found "{".'],
    [
      'a text block which is not closed',
      '@identity {\n  """\n  You are\n}\n',
      '6:5 Missing closing """ for the text block which starts here.',
    ],
    [
      'a string which is not closed',
      '@standards {\n  code: "abc\n}\n',
      '6:9 This string is not closed.',
    ],
    ['a strange character', '@standards {\n  code: ~\n}\n', '6:9 Unexpected character "~".'],
    [
      'a long string where a colon belongs',
      '@standards {\n  code: { "k" "' + 'x'.repeat(60) + '" }\n}\n',
      '6:15 Expected ":" but found "' + 'x'.repeat(40) + '...".',
    ],
    [
      'a dotted number in a list',
      '@context {\n  a: [1.2.3]\n}\n',
      '6:10 Expected "]" but found ".".',
    ],
    [
      'a doubled bracket of parameters',
      '@use ./source((excludes: ["beta"])\n',
      '5:15 Expected ")" but found "(".',
    ],
    [
      'an address without quotes',
      '@context {\n  contact: admin@example.com\n}\n',
      '6:17 A value with "@" needs quotes.',
    ],
    [
      'a handle without quotes',
      '@context {\n  owner: @john\n}\n',
      '6:10 A value with "@" needs quotes.',
    ],
    ['an "@" which starts no block', '@context {\n  owner: "a" @john\n}\n', '6:14 Unexpected "@".'],
    [
      'an empty string where a comma is missing',
      '@context {\n  a: ["a" ""]\n}\n',
      '6:10 Expected "," or "]" but found "".',
    ],
    [
      'quotes inside a string',
      `@context {\n  a: ["a" "'quoted' word"]\n}\n`,
      `6:10 Expected "," or "]" but found "'quoted' word".`,
    ],
    [
      'an emoji where the text is cut',
      '@context {\n  a: ["a" "' + 'x'.repeat(39) + '\u{1F600}yy"]\n}\n',
      '6:10 Expected "," or "]" but found "' + 'x'.repeat(39) + '\u{1F600}...".',
    ],
    [
      'a long name after "@"',
      '@' + 'n'.repeat(60) + ' x\n',
      '5:1 Expected "{" after "@' + 'n'.repeat(40) + '..." but found "x".',
    ],
    [
      'an annotation in a text without quotes',
      '@context {\n  text: Use the\n  @Injectable() decorator\n}\n',
      '7:3 Expected ":" but found "@".',
    ],
    ['an annotation alone on its line', '@context {\n  @Injectable()\n}\n', '6:3 Unexpected "@".'],
    [
      'an "@inherit" without a path inside a block',
      '@context {\n  @inherit me\n}\n',
      '6:3 Unexpected "@".',
    ],
    [
      'an "@inherit" inside an open block',
      '@context {\n  a: 1\n@inherit @core/base\n',
      '7:1 The "{" on line 5 is still open where "@inherit" starts.',
    ],
    [
      'an extension of a dotted name inside an open block',
      '@context {\n  a: 1\n@extend a.b {\n}\n',
      '7:1 The "{" on line 5 is still open where "@extend" starts.',
    ],
    [
      'an override inside an open block',
      '@context {\n  a: 1\n@override a.b {\n}\n',
      '7:1 The "{" on line 5 is still open where "@override" starts.',
    ],
  ])('explains %s', (_, body, expected) => {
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

    const described = describeParseErrors([error], tokens, (fixed) => [
      { ...error, token: fixed.find((token) => !tokens.includes(token))! },
    ]);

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

    expect(describeParseErrors([error], tokens, () => [])).toEqual([
      { line: 1, column: 1, message: 'Unexpected "x".' },
    ]);
  });

  it('still shows a second fault behind a missing comma', () => {
    expect(errorsOf(META + '@standards {\n  a: [1 2]\n  b ["y"]\n}\n')).toEqual([
      '6:8 Expected "," or "]" but found "2".',
      '7:5 Expected ":" but found "[".',
    ]);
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
      errorMessages.buildMismatchTokenMessage({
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
