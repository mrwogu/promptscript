import { describe, expect, it } from 'vitest';
import { parse } from '../parse.js';

const messagesOf = (line: string, recovery = false): string =>
  parse(`@meta { id: "a" syntax: "1.0.0" }\n${line}\n`, { recovery })
    .errors.map((error) => error.message)
    .join('\n');

const HIDDEN = 'text which is not shown, because it can contain a login or a token';

describe('the text which a parser error quotes', () => {
  it.each([
    '@use tok77@host/org/repo',
    '@use tok77@host.io',
    '@inherit tok77@host.io/org/repo',
    '@use tok-77_x@host.io/org/repo',
    '@use 77tok@host.io/org/repo',
    '@use tok77:a@host.io/org/repo',
    '@use tok77@a@host.io/org/repo',
    '@use @team/a tok77@host.io/org/repo',
    '@use "tok77 @host.io/org/repo"',
    '@use "tok77?a@host.io/org/repo"',
    '@use "https://host.io/org/repo?token=a@tok77"',
    '@use "https://joe:tok77"',
    `@use ${'a.'.repeat(600)}tok77@host.io/org/repo`,
    '@use """\nsee https://host.io/org/repo?token=tok77 here\n"""',
  ])('is not shown in %s', (line) => {
    for (const recovery of [false, true]) {
      const messages = messagesOf(line, recovery);
      expect(messages).toContain(HIDDEN);
      expect(messages).not.toMatch(/\btok\b|77/);
    }
  });

  it.each([
    '"tok77@host.io/org/repo"',
    "'joe:tok77@host.io/org/repo'",
    '"https://joe:a/tok77@host.io/org/repo"',
    '"https://joe:tok77@a@host.io/org/repo"',
    '"https://host.io/org/repo?token=tok77"',
    '"https://host.io/org/repo#token=tok77"',
    '"host.io/org/repo?tok77"',
  ])('has only the host and path of %s', (address) => {
    for (const recovery of [false, true]) {
      const messages = messagesOf(`@use ${address}`, recovery);
      expect(messages).toContain('but found "host.io/org/repo"');
      expect(messages).not.toContain('77');
    }
  });

  it.each([
    ['@use foo', 'but found "foo"'],
    ['@use foo bar', 'but found "foo"'],
    ['@use foo @scope/name', 'but found "foo"'],
    ['@use foo # why', 'but found "foo"'],
    ['@use @scope/name extra', 'Unexpected "extra".'],
    ['@use "two words"', 'but found "two words"'],
    ['@identity foo', 'Expected "{" after "@identity" but found "foo"'],
  ])('is what was found in %s', (line, found) => {
    expect(messagesOf(line)).toContain(found);
  });

  it.each(['@use tok77/a@host.io/org/repo', "@use tok77'a@host.io/org/repo"])(
    'is not shown after a character which the lexer refuses in %s',
    (line) => {
      expect(messagesOf(line)).not.toContain('77');
      expect(messagesOf(line, true)).toContain(HIDDEN);
      expect(messagesOf(line, true)).not.toContain('77');
    }
  );

  it.each([
    ['@tok77@host.io/org', 'Expected "{" after a name which is not shown but found "@".'],
    ['@joe:tok77@host.io/org', 'Expected "{" after a name which is not shown but found ":".'],
    ['@standards { a: ["x" "https://joe:tok77@host.io/org" ] }', 'but found "host.io/org".'],
    ['@standards { a: ["x" "https://host.io/o?t=a@tok77"] }', `"," or "]" but found ${HIDDEN}.`],
    ['@standards { a: ["x" "https://joe:tok77@host.io/org"] }', `"," or "]" but found ${HIDDEN}.`],
    ['@context { a: enum("x" "https://tok77@host.io") }', `"," or ")" but found ${HIDDEN}.`],
    ['@context { a: enum("x" "https://a?@tok77") }', `"," or ")" but found ${HIDDEN}.`],
    ['@standards { a: [x joe:tok77@host.io/org] }', `Expected "]" but found ${HIDDEN}.`],
    ['@context { a: tok77@host.io }', 'A value with "@" needs quotes.'],
    [`@use "${'a'.repeat(50)}tok77 @host.io/org"`, `but found ${HIDDEN}.`],
  ])('is left out at the other places of a message for %s', (line, expected) => {
    for (const recovery of [false, true]) {
      expect(messagesOf(line, recovery)).toContain(expected);
      expect(messagesOf(line, recovery)).not.toMatch(/\btok\b|77/);
    }
  });

  it('is left out for the name of a field in @meta', () => {
    const messagesFor = (name: string): string[] =>
      parse(`@meta { id: "a" syntax: "1.0.0" ${name}?: 1 }`).errors.map((error) => error.message);

    expect(messagesFor('"tok77@host.io"')[0]).toMatch(/^A field of @meta takes no "\?"/);
    expect(messagesFor('"team"')[0]).toMatch(/^The "team" field of @meta takes no "\?"/);
  });

  it('is not shown for a sentence with a question mark, but its place is', () => {
    const source =
      '@meta { id: "a" syntax: "1.0.0" }\n@standards {\n  code: ["One" "Is it ok?"]\n}\n';
    const [error] = parse(source, { filename: 'a.prs' }).errors;

    expect(error?.message).toBe(`Expected "," or "]" but found ${HIDDEN}.`);
    expect(error?.location).toMatchObject({ file: 'a.prs', line: 3, column: 15 });
  });

  it('keeps the position', () => {
    const [error] = parse('@meta { id: "a" syntax: "1.0.0" }\n@use tok77@host/org/repo\n').errors;

    expect(error?.location).toMatchObject({ line: 2, column: 6 });
  });

  it('keeps the message at the end of the file', () => {
    expect(messagesOf('@use')).toBe('Expected a path after "@use" but the file ends here.');
  });
});
