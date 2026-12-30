import { PSError } from '@promptscript/core';
import { describe, it, expect } from 'vitest';
import type { CanonicalProgram, TextContent } from '@promptscript/core';
import { tokenize } from '../lexer/index.js';
import { maskLongFences, parse, parseCanonical, readTokens } from '../parse.js';
import { printProgram } from '../printer.js';

const Q3 = '"""';
const Q4 = '""""';

/** Source of one @identity block with the given raw body. */
function identity(body: string): string {
  return `@identity {\n${body}\n}\n`;
}

/** The text of the first block, asserting that the source parses. */
function textOf(source: string): string {
  const result = parse(source);
  expect(result.errors).toEqual([]);
  return (result.ast!.blocks[0]!.content as TextContent).value;
}

/** Deterministic linear congruential generator. */
function random(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
}

interface TextOperation {
  block: { body: { entries: { text: string }[] } };
}

function entryOf(program: CanonicalProgram): { text: string } {
  return (program.operations[0] as unknown as TextOperation).block.body.entries[0]!;
}

/** Program with one text entry that holds `text`, built from a parsed template. */
function programWith(text: string): CanonicalProgram {
  const program = structuredClone(parseCanonical(identity(`  ${Q3}x${Q3}`)).ast!);
  entryOf(program).text = text;
  return program;
}

describe('long text fence', () => {
  it('keeps triple quotes and shorter runs as text', () => {
    const source = identity(`  ${Q4}\n  Use \`${Q3}\` for docstrings.\n  ""\n  ${Q4}`);

    expect(textOf(source)).toBe(`Use \`${Q3}\` for docstrings.\n""`);
  });

  it('locates the text at its first character like a triple quoted block', () => {
    const at = (fence: string): string[] => {
      const { ast } = parse(
        `@meta { note: ${fence}\n\n   First\n${fence} }\n${identity(`${fence}\n  Text\n${fence}`)}`
      );
      return [
        ...JSON.stringify({ ...ast, syntaxFeatures: [] }).matchAll(/"line":\d+,"column":\d+/g),
      ].map(String);
    };

    expect(at(Q4)).toEqual(at(Q3));
  });

  it('dedents like a triple quoted block', () => {
    const body = '    a\n      b\n\n    c';

    expect(textOf(identity(`  ${Q4}\n${body}\n  ${Q4}`))).toBe(
      textOf(identity(`  ${Q3}\n${body}\n  ${Q3}`))
    );
  });

  it('accepts spaces after the opener and before the closer', () => {
    expect(textOf(identity(`${Q4} \t\n  a\n \t ${Q4}  `))).toBe('a');
  });

  it('accepts CRLF line breaks', () => {
    expect(textOf(identity(`${Q4}\r\n  a ${Q3}\r\n  ${Q4}`).replaceAll('\n}', '\r\n}'))).toBe(
      `a ${Q3}`
    );
  });

  it('accepts an empty block', () => {
    expect(textOf(identity(`  ${Q4}\n  ${Q4}`))).toBe('');
  });

  it('needs the same number of quotes to close', () => {
    const fence = '"'.repeat(5);
    const source = identity(`${fence}\n${Q4}\n${fence}`);

    expect(textOf(source)).toBe(Q4);
  });

  it('closes only at the start of a line', () => {
    expect(textOf(identity(`${Q4}\na ${Q4}\n${Q4}`))).toBe(`a ${Q4}`);
  });

  it('allows punctuation after the closer, as with triple quotes', () => {
    const source = `@standards {\n  a: [${Q4}\n  x\n  ${Q4}, "y"]\n  b: { c: ${Q4}\n  z\n  ${Q4} }\n}\n`;
    const result = parse(source);

    expect(result.errors).toEqual([]);
    expect(result.ast!.blocks[0]!.content).toMatchObject({
      properties: { a: [{ value: 'x' }, 'y'], b: { c: { value: 'z' } } },
    });
  });

  it('records the syntax feature only for the long form', () => {
    const long = parse(identity(`${Q4}\na\n${Q4}`)).ast!;
    const short = parse(identity(`${Q3}\na\n${Q3}`)).ast!;

    expect(long.syntaxFeatures?.map((usage) => usage.feature)).toEqual(['long-text-fence']);
    expect(short.syntaxFeatures ?? []).toEqual([]);
  });

  it.each([
    ['text on the opener line', `${Q4}hi" she said${Q3}`, '"hi" she said'],
    ['quotes on one line', `${Q4}text${Q4.slice(1)}`, '"text'],
    ['no closer line', `${Q4}\nquoted" text\n${Q3}`, '"\nquoted" text'],
    ['five quotes with no closer line', `${Q4}"\nx\n${Q3}`, '""\nx'],
  ])('keeps the triple quote meaning for %s', (_name, body, expected) => {
    expect(textOf(identity(body))).toBe(expected);
  });

  it('keeps adjacent empty blocks on their own lines as two empty blocks', () => {
    const source = `@identity {\n  ${Q3}${Q3}\n}\n@context {\n  ${Q3}${Q3}\n}\n`;
    const result = parse(source);

    expect(result.errors).toEqual([]);
    expect(result.ast!.blocks.map((block) => block.name)).toEqual(['identity', 'context']);
    expect(result.ast!.syntaxFeatures ?? []).toEqual([]);
  });

  it('puts the hint first when nothing can have closed the quotes', () => {
    const result = parse(`@identity {\n  ${Q4}\n  abc\n}\n`, { filename: 'a.prs' });

    expect(result.errors[0]!.message).toContain(`Unclosed text block fence ${Q4}`);
    expect(result.errors[0]!.location).toMatchObject({ file: 'a.prs', line: 2, column: 3 });
  });

  it.each([
    ['a longer run', `${Q4}\nabc\n${Q4}"`],
    ['a closer after text', `${Q4}\nabc ${Q4}`],
    ['a content line that closes early', `${Q4}\na\n${Q4}python\nb\n${Q4}`],
    ['an unrelated error beside an old block', `${Q4}\nHello\n${Q3}\na: `],
  ])('puts the hint after the real errors for %s', (_name, body) => {
    const result = parse(`@identity {\n${body}\n}\n`);
    const messages = result.errors.map((error) => error.message);

    expect(messages.length).toBeGreaterThan(1);
    expect(messages[0]).not.toContain('Unclosed');
    expect(messages.at(-1)).toContain('Unclosed text block fence');
  });

  it('points at the first fence when it runs into the next block', () => {
    const source = `@identity {\n  ${Q4}\n  a\n}\n@context {\n  ${Q4}\n  b ${Q3}d${Q3}\n  ${Q4}\n}\n`;

    const hint = parse(source).errors.find((error) => error.message.includes('Unclosed'));

    expect(hint!.location).toMatchObject({ line: 2, column: 3 });
  });

  it.each([6, 9])('explains a run of %i quotes used as a fence', (length) => {
    const fence = '"'.repeat(length);

    const result = parse(identity(`  ${fence}\n  Use ${Q3} here\n  ${fence}`));

    const hint = result.errors.at(-1)!;
    expect(hint.message).toContain(`${fence} is read as empty ${Q3} blocks`);
    expect(hint.message).toContain('4, 5 or 7');
    expect(hint.location).toMatchObject({ line: 2, column: 3 });
  });

  it('does not report a fence when the file fails for another reason', () => {
    const result = parse(`@identity {\n  ${Q4}\n  a\n  ${Q4}\n  : \n}\n`);

    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]!.message).not.toContain('Unclosed');
  });

  it('lexes many unclosed fences in linear time', () => {
    const source = `a: ${Q4}\n${Q3}\n`.repeat(20000) + `b: ${'"'.repeat(20000)}x\n`;
    const started = performance.now();

    tokenize(source);

    expect(performance.now() - started).toBeLessThan(5000);
  });

  it('masks long fences without moving anything', () => {
    const source = `a: ${Q4}\r\n${Q3} { @use\r\n${Q4}\nb: ${Q3}{${Q3}\n`;

    const masked = maskLongFences(source);

    expect(masked).toBe(`a: ${Q3} \r\n${' '.repeat(10)}\r\n ${Q3}\nb: ${Q3}{${Q3}\n`);
    expect(masked).toHaveLength(source.length);
  });
});

describe('files that only parse with triple quote blocks', () => {
  const twoBlocks = (opener: string): string =>
    `@identity {\n  ${opener}\nHello\n  ${Q3}\n}\n@context {\n  ${opener}\nWorld\n  ${Q3}\n}\n`;

  it.each([4, 5])('keep their meaning with two openers of %i quotes', (length) => {
    const source = twoBlocks('"'.repeat(length));
    const extra = '"'.repeat(length - 3);

    const result = parse(source);

    expect(result.errors).toEqual([]);
    expect(result.ast!.blocks.map((block) => (block.content as TextContent).value)).toEqual([
      `${extra}\nHello`,
      `${extra}\nWorld`,
    ]);
    expect(result.ast!.syntaxFeatures ?? []).toEqual([]);
    expect(maskLongFences(source)).toBe(source);
    const printed = printProgram(parseCanonical(source).ast!);
    expect(parse(printed).ast!.blocks.map((block) => (block.content as TextContent).value)).toEqual(
      [`${extra}\nHello`, `${extra}\nWorld`]
    );
  });
});

describe('sources that parse both ways', () => {
  it.each([
    ['text after a closer', `@identity {\n${Q4}\nt\n${Q3}\n}\n@context {\n${Q4}xa: \n${Q3}\n}\n`],
    [
      'a comment after a closer',
      `@identity {\n${Q4}\nt\n${Q3}\n}\n@context {\n${Q4}#c: \n${Q3}\n}\n`,
    ],
  ])('keep the triple quote meaning with %s', (_name, source) => {
    const result = parse(source);

    expect(result.errors).toEqual([]);
    expect(result.ast!.syntaxFeatures ?? []).toEqual([]);
    expect((result.ast!.blocks[0]!.content as TextContent).value).toBe('"\nt');
  });

  describe('with a failing long fence reading', () => {
    const body = `@identity {\n${Q4}\nt\n${Q3}\n}\n@context {\n${Q4}xa: \n${Q3}\n}\n`;

    it.each(['1.7.0', '1.8.0'])('reports the error when syntax %s is declared', (version) => {
      const source = `@meta {\n  id: "a"\n  syntax: "${version}"\n}\n${body}`;

      const result = parse(source);

      expect(result.ast).toBeNull();
      expect(result.errors.length).toBeGreaterThan(0);
      expect(maskLongFences(source)).not.toBe(source);
    });

    it.each([
      ['no @meta', ''],
      ['an older syntax', '@meta { id: "a" syntax: "1.6.0" }\n'],
      ['syntax only in a comment', '# @meta { syntax: "1.7.0" }\n'],
      ['syntax only in a string', '@meta { id: "syntax: 1.7.0" }\n'],
      ['syntax only in another block', '@standards { syntax: "1.7.0" }\n'],
      ['syntax only in a nested object', '@meta { id: "a" x: { syntax: "1.7.0" } }\n'],
      ['a syntax that is not a version', '@meta { id: "a" syntax: "new" }\n'],
      ['a syntax that is not a string', '@meta { id: "a" syntax: 2 }\n'],
    ])('keeps the triple quote meaning with %s', (_name, head) => {
      const result = parse(head + body);

      expect(result.errors).toEqual([]);
      expect(maskLongFences(head + body)).toBe(head + body);
    });
  });

  it('explains long fences that close where the next block opens one', () => {
    const block = (name: string, text: string): string =>
      `@${name} {\n  ${Q4}\n${text}\n  ${Q3}\n}\n`;
    const source = `@meta { id: "a" syntax: "1.7.0" }\n${block('identity', 'Hello')}${block('context', 'World')}`;

    const result = parse(source);

    const hint = result.errors.at(-1)!;
    expect(hint.message).toContain(`text block fence ${Q4}`);
    expect(hint.message).toContain(`starts with exactly ${Q4}`);
    expect(hint.location).toMatchObject({ line: 3, column: 3 });
  });

  it.each([
    ['a comment follows the header', '@identity {', '@context { # c'],
    ['the quotes follow a field', '@skills {\n a: {\n  content:', ' }\n b: {\n  content:'],
  ])('explains misplaced closing quotes when %s', (_name, first, second) => {
    const text = `  ${Q4}\nHello\n  ${Q3}\n`;
    const source = `@meta { id: "a" syntax: "1.7.0" }\n${first}\n${text}}\n${second}\n${text}}\n`;

    const messages = parse(source).errors.map((error) => error.message);

    expect(messages.at(-1)).toContain(`text block fence ${Q4}`);
  });

  it.each(['@identity {', '  content:', `${Q4}"\n@identity {`])(
    'does not blame a correct fence whose text ends with %j',
    (ending) => {
      const source = `@meta { id: "a" syntax: "1.7.0" }\n@context {\n  ${Q4}\nExample:\n${ending}\n  ${Q4}\n}\n@broken {{{\n`;

      const messages = parse(source).errors.map((error) => error.message);

      expect(messages.length).toBeGreaterThan(0);
      expect(messages.join()).not.toContain('text block fence');
    }
  );

  it('only guesses about a fence whose text holds a shorter run and a block', () => {
    const source = `@meta { id: "a" syntax: "1.7.0" }\n@context {\n  ${Q4}\nExample:\n${Q3}\n@identity {\n  ${Q4}\n}\n@broken {{{\n`;

    const messages = parse(source).errors.map((error) => error.message);

    expect(messages.join()).toContain(`${Q4} may only close where the next text opens one.`);
  });

  it('reports the errors of a @meta block that never closes', () => {
    const result = parse(`@meta {\n  syntax: "1.7.0"\n  x: ${Q4}\n  a\n  ${Q4}\n`);

    expect(result.ast).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it.each([
    ['the triple quote reading', `# ${Q4}\n@context { token: "\${TOKEN}" }\n`, 'first'],
    [
      'the long fence reading',
      `@context {\n  token: "\${TOKEN}"\n  ${Q4}\n  a ${Q3}\n  ${Q4}\n}\n`,
      'first',
    ],
  ])('asks the env provider once for %s', (_name, source, expected) => {
    const values = ['first', 'second'];
    let calls = 0;

    const result = parseCanonical(source, {
      interpolateEnv: true,
      envProvider: () => values[calls++],
    });

    expect(result.errors).toEqual([]);
    expect(calls).toBe(1);
    expect(JSON.stringify(result.ast)).toContain(expected);
  });

  it('uses the long fence when the triple quote reading fails', () => {
    const source = identity(`${Q4}\n@context {\n  ${Q3}x${Q3}\n}\n${Q4}`);

    expect(textOf(source)).toBe(`@context {\n  ${Q3}x${Q3}\n}`);
  });
});

describe('printing text that needs a long fence', () => {
  it.each([
    [`a ${Q3} b`, Q4],
    [`a ${Q4} b`, '"'.repeat(5)],
    [`a ${'"'.repeat(5)} b`, '"'.repeat(7)],
    [`a ${'"'.repeat(7)} b`, '"'.repeat(8)],
  ])('uses a fence longer than the runs in %j', (text, fence) => {
    const printed = printProgram(programWith(text));

    expect(printed).toContain(`  ${fence}\n    ${text}\n  ${fence}\n`);
    expect(entryOf(parseCanonical(printed).ast!).text).toBe(text);
  });

  it.each(['ends with a quote"', '"starts with a quote', 'ends with a backslash \\', '""'])(
    'keeps triple quotes for %j',
    (text) => {
      const printed = printProgram(programWith(text));

      expect(printed).toContain(`  ${Q3}\n    ${text}\n  ${Q3}\n`);
      expect(entryOf(parseCanonical(printed).ast!).text).toBe(text);
    }
  );

  it('places a long fence inside arrays, objects and arguments', () => {
    const fence = `${Q4}\n  ${Q3}\n  ${Q4}`;
    const source = `@use ./a(x: ${fence}, y: ${fence}) as z\n@standards {\n  a: [${fence}, ${fence}]\n  b: { c: ${fence} }\n}\n`;

    const first = parseCanonical(source);
    expect(first.errors).toEqual([]);
    const printed = printProgram(first.ast!);
    const second = parseCanonical(printed);

    expect(second.errors).toEqual([]);
    expect(printProgram(second.ast!)).toBe(printed);
  });

  it('keeps any text of quotes, backslashes and line breaks', () => {
    const pieces = ['"', '""', Q3, Q4, '\\', '\n', '\r\n', ' ', '  ', 'a', '{', '}', '`', '#'];
    const next = random(865);

    for (let run = 0; run < 2000; run++) {
      const raw = Array.from({ length: 1 + next(12) }, () => pieces[next(pieces.length)]).join('');
      const fence = '"'.repeat(19);
      const parsed = parseCanonical(identity(`${fence}\n${raw}\n${fence}`));
      expect(parsed.errors).toEqual([]);
      const value = entryOf(parsed.ast!).text;

      const printed = printProgram(parsed.ast!);
      const again = parseCanonical(printed);

      expect(again.errors, JSON.stringify(raw)).toEqual([]);
      expect(entryOf(again.ast!).text, JSON.stringify(raw)).toBe(value);
      expect(printProgram(again.ast!)).toBe(printed);
    }
  }, 30_000);
});

describe('a source that both readings accept', () => {
  const body = `@identity {\n  ${Q4}\na ${Q3}\nk: 'b\n  ${Q4}\n  # c'\n}\n`;
  const declared = (version: string): string => `@meta { id: "a" syntax: "${version}" }\n\n${body}`;
  const identityText = (source: string): string => entryOf(parseCanonical(source).ast!).text;

  it.each([
    ['no declared syntax', body],
    ['syntax 1.6.0', declared('1.6.0')],
    ['an unreadable syntax', declared('next')],
  ])('keeps the triple quote meaning with %s', (_name, source) => {
    expect(identityText(source)).toBe('"\na');
    expect(maskLongFences(source)).toBe(source);
  });

  it.each(['1.7.0', '1.8.0'])('uses the long fence with syntax %s', (version) => {
    const source = declared(version);

    expect(identityText(source)).toBe(`a ${Q3}\nk: 'b`);
    expect(maskLongFences(source)).not.toBe(source);
  });
});

describe('reading printed long fences back', () => {
  it.each([
    ['a quote in the text and in a comment', `Hi ${Q3}\nk: 'b`, "# c'", 7],
    ['triple quotes before a hash', `${Q3} ${Q3} #`, '# x": 1', undefined],
  ])('takes a longer fence for %s', (_name, text, comment, length) => {
    const { comments } = parseCanonical(identity(`  ${Q3}x${Q3}\n  ${comment}`));
    const program = programWith(text);

    const printed = printProgram(program, comments);

    const reread = parseCanonical(printed);
    expect(reread.errors).toEqual([]);
    expect(entryOf(reread.ast!).text).toBe(text);
    expect(reread.ast!.operations).toHaveLength(1);
    if (length) expect(printed).toContain(`  ${'"'.repeat(length)}\n`);
  });

  it('ignores where the @meta fields stood', () => {
    const block = identity(`  ${Q4}\n  ${Q3}\n  ${Q4}`);
    const source = `@meta{id:"a" syntax:"1.7.0"}\n${block}`;

    const printed = printProgram(parseCanonical(source, { filename: 'a.prs' }).ast!);

    expect(entryOf(parseCanonical(printed).ast!).text).toBe(Q3);
  });

  it.each([`a ${Q3} b\n`, `\n\na ${Q3} b  `])(
    'writes text with outer white space %j as the parser trims it',
    (text) => {
      const printed = printProgram(programWith(text));

      expect(entryOf(parseCanonical(printed).ast!).text).toBe(`a ${Q3} b`);
    }
  );

  it('refuses text that no fence can write', () => {
    const program = programWith(`  a ${Q3}\n  b`);

    expect(() => printProgram(program)).toThrow(PSError);
    expect(() => printProgram(program)).toThrow('does not read back');
  });
});

describe('readTokens', () => {
  it.each([
    ['1.6.0', 2],
    ['1.7.0', 1],
  ])('reads a source of syntax %s as parse does', (syntax, blocks) => {
    const source = [
      `@meta { id: "a" syntax: "${syntax}" }`,
      '@identity {',
      `  ${Q4}`,
      `  text ${Q3}`,
      '}',
      '@context {',
      `  ${Q4}`,
      `  text ${Q3}`,
      '}',
    ].join('\n');

    const tokens = readTokens(source);

    expect(tokens.filter((token) => token.tokenType.name === 'TextBlock')).toHaveLength(blocks);
  });
});
