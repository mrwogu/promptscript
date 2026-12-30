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
