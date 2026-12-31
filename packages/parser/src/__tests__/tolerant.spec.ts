import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CanonicalProgram, ProgramOperation } from '@promptscript/core';
import { parse, parseCanonical, readTokens } from '../parse.js';
import { printProgram } from '../printer.js';

const REPO = join(__dirname, '../../../..');

const NEXT = `@standards {
  code: ["x"]
}
`;

/** The declarations of a source as they were read, printed. */
function readTolerant(source: string): string[] {
  const { ast } = parseCanonical(source, { tolerant: true });
  return ast!.operations.map((operation) => print(ast!, operation));
}

function print(ast: CanonicalProgram, operation: ProgramOperation): string {
  const only = { ...ast, meta: undefined, operations: [operation] } as CanonicalProgram;
  return printProgram(only).trim();
}

const STANDARDS = NEXT.trim();

describe('tolerant parse of a source which is being typed', () => {
  it.each([
    ['a key', '@identity {\n  name: "a"\n  na\n}\n', '@identity {\n  name: "a"\n}'],
    ['a key with a mark', '@identity {\n  name: "a"\n  na?\n}\n', '@identity {\n  name: "a"\n}'],
    ['a value', '@identity {\n  role:\n  name: "a"\n}\n', '@identity {\n  name: "a"\n}'],
    [
      'a value before a list',
      '@identity {\n  role:\n  @use ./a\n}\n',
      '@identity {\n  @use ./a\n}',
    ],
    ['a key above a field', '@identity {\n  na\n  name: "a"\n}\n', '@identity {\n  name: "a"\n}'],
    ['a keyword as a key', '@identity {\n  as\n  name: "a"\n}\n', '@identity {\n  name: "a"\n}'],
    ['a list item', '@identity {\n  -\n  - "a"\n}\n', '@identity {\n  - "a"\n}'],
    ['an item above a quoted key', '@identity {\n  -\n  "a": 1\n}\n', '@identity {\n  a: 1\n}'],
    ['a directive', '@identity {\n  @he\n  name: "a"\n}\n', '@identity {\n  name: "a"\n}'],
    ['a name behind "@"', '@identity {\n  @true\n  name: "a"\n}\n', '@identity {\n  name: "a"\n}'],
    ['a lone "@" at the end', '@identity {\n  name: "a"\n  @\n}\n', '@identity {\n  name: "a"\n}'],
    ['a lone "@"', '@identity {\n  @\n  name: "a"\n}\n', '@identity {\n  name: "a"\n}'],
    ['a @header', '@identity {\n  @header\n  name: "a"\n}\n', '@identity {\n  name: "a"\n}'],
    [
      'a @header behind a whole one',
      '@identity {\n  @header "T"\n  @header a "T"\n  @header b\n}\n',
      '@identity {\n  @header "T"\n  @header a "T"\n}',
    ],
    [
      'a string',
      '@identity {\n  role: "ab\n  name: "a"\n}\n',
      '@identity {\n  role: "ab"\n  name: "a"\n}',
    ],
    [
      "a ' string",
      "@identity {\n  role: 'ab\n  name: 'a'\n}\n",
      '@identity {\n  role: "ab"\n  name: "a"\n}',
    ],
    ['a string item', '@identity {\n  - "ab\n  - "a"\n}\n', '@identity {\n  - "ab"\n  - "a"\n}'],
    ['a list value', '@identity {\n  a: ["b", \n}\n', '@identity {\n  a: ["b"]\n}'],
    [
      'a nested map',
      '@identity {\n  a: {\n    b: 1\n    c\n  }\n}\n',
      '@identity {\n  a: {\n    b: 1\n  }\n}',
    ],
    ['a type', '@identity {\n  a: range(1..\n  b: 1\n}\n', '@identity {\n  b: 1\n}'],
    ['an enum', '@identity {\n  b: 1\n  a: enum(\n}\n', '@identity {\n  b: 1\n}'],
    ['a template', '@identity {\n  b: 1\n  a: {{\n}\n', '@identity {\n  b: 1\n}'],
    ['the closing brace', '@identity {\n  name: "a"\n', '@identity {\n  name: "a"\n}'],
    [
      'the braces of a map',
      '@identity {\n  a: {\n    b: 1\n',
      '@identity {\n  a: {\n    b: 1\n  }\n}',
    ],
    ['a block name', '@re\n', '@re {\n}'],
    ['a block name with more', '@re foo\n', '@re {\n}'],
    ['a relative path', '@use ./\n', '@use ./'],
    ['a relative path up', '@use ..\n', '@use ..'],
    ['a registry path', '@use @core\n', '@use @core'],
    ['a url path', '@inherit github.com\n', '@inherit github.com'],
    ['the arguments', '@use ./a(x: 1, y:\n', '@use ./a(x: 1)'],
    ['the alias', '@use ./a as\n', '@use ./a'],
    ['an inline path', '@skills {\n  @use ./\n  a: 1\n}\n', '@skills {\n  @use ./\n  a: 1\n}'],
    ['the target of @extend', '@extend standards.\n', '@extend standards {\n}'],
    ['the body of @override', '@override standards.code\n', '@override standards.code {\n}'],
    [
      'the value of @override',
      '@override standards.code { 1\n',
      '@override standards.code {\n  1\n}',
    ],
  ])('keeps the declarations around one without %s', (_, broken, known) => {
    const before = '@context {\n  a: "b"\n}\n';

    const read = readTolerant(before + broken + NEXT);

    expect(read).toEqual([before.trim(), known, STANDARDS]);
  });

  it.each([
    ['@\n', 'a lone "@"'],
    ['@extend\n', 'an @extend without a target'],
    ['@override\n', 'an @override without a target'],
    ['}\n', 'a stray brace'],
    ['foo: 1\n', 'a field outside of a block'],
  ])('leaves out %j, %s', (broken) => {
    expect(readTolerant(broken + NEXT)).toEqual([STANDARDS]);
  });

  it.each([
    ['a text', '@identity {\n  """\n  # You\n  are\n}\n', '# You\nare'],
    ['a text at the end of the file', '@identity {\n  """\n  # You\n  are', '# You\nare'],
    ['a text with a comment below', '@identity {\n  """\n  You\n}\n\n# next\n', 'You'],
    ['a text which ends with a heading', '@identity {\n  """\n  You\n  # End\n}\n', 'You\n# End'],
    ['a long fence', '@identity {\n  """"\n  You """ are\n}\n', 'You """ are'],
    ['an empty text', '@identity {\n  """\n}\n', ''],
  ])('ends %s which is not closed before the next block', (_, broken, text) => {
    const source = `${broken}\n${NEXT}@knowledge {\n  """\n  Known.\n  """\n}\n`;

    const { ast } = parseCanonical(source, { tolerant: true });

    const texts = ast!.blocks.flatMap(({ body }) =>
      body.entries.flatMap((entry) => (entry.type === 'TextEntry' ? [entry.text] : []))
    );
    expect(texts).toEqual([text, 'Known.']);
    expect(ast!.blocks.map(({ name }) => name)).toEqual(['identity', 'standards', 'knowledge']);
  });

  it('ends an open text where the next text of the same block starts', () => {
    const { ast } = parseCanonical(
      '@skills {\n  a: { content: """\n  One\n  }\n  b: """\n  Two\n  """\n}\n',
      { tolerant: true }
    );

    const [entry] = ast!.blocks[0]!.body.entries;
    expect(entry).toMatchObject({ name: 'a', value: { fields: [{ value: { value: 'One' } }] } });
  });

  it('does not end a closed text at a block which it shows', () => {
    const text = 'Write:\n@identity {\n  a: 1\n}\nDone.';
    const source = `@knowledge {\n  """\n${text}\n  """\n}\n@re\n`;

    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.blocks.map(({ name }) => name)).toEqual(['knowledge', 're']);
    expect(ast!.blocks[0]!.body.entries).toMatchObject([{ text }]);
  });

  it('keeps a text which shows a block and is closed behind its last word', () => {
    const source = '@knowledge {\n  """\n@identity {\n}\nDone."""\n}\n@re\n';

    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.blocks.map(({ name }) => name)).toEqual(['knowledge', 're']);
  });

  it('keeps the next block when a comment or a field stands above its text', () => {
    const source =
      '@identity {\n  """\n  One\n}\n@knowledge {\n  # Note\n  a: 1\n  """\n  # Two\n  """\n}\n';

    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.blocks.map(({ body }) => body.entries.length)).toEqual([1, 2]);
  });

  it('keeps a closed string of several lines', () => {
    const source = '@identity {\n  a: "one\n  two"\n  """Three"""\n}\n@re\n';

    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.blocks[0]!.body.entries).toMatchObject([
      { value: { value: 'one\n  two' } },
      { text: 'Three' },
    ]);
  });

  it('does not take a string of the next block for the end of an open one', () => {
    const source =
      '@identity {\n  a: \'one\n}\n@knowledge {\n  """\n  the users\' names\n  """\n}\n';

    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.blocks.map(({ name }) => name)).toEqual(['identity', 'knowledge']);
  });

  it('starts @use and @inherit again behind an open @meta', () => {
    const source = '@meta {\n  id: "a"\n@inherit ./base\n@use ./a\n@use ./b\n';

    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.meta?.fields).toEqual({ id: 'a' });
    expect(ast!.uses.map(({ path }) => path.raw)).toEqual(['./a', './b']);
    const open = parseCanonical('@meta {\n  id: "a"\n@use ./a\n', { tolerant: true });
    expect(open.ast!.uses).toHaveLength(1);
  });

  it('finds the @meta behind an open block', () => {
    const source = '@identity {\n  a: 1\n@meta {\n  id: "a"\n}\n';

    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.meta?.fields).toEqual({ id: 'a' });
    expect(ast!.blocks).toHaveLength(1);
  });

  it.each([
    ['@identity {\n  a: 1\n@extend b {\n  c: 1\n}\n', ['BlockOperation', 'ExtendOperation']],
    ['@identity {\n  a: 1\n@override b {\n  c: 1\n}\n', ['BlockOperation', 'OverrideOperation']],
    ['@identity {\n  a: 1\n@use ./b\n}\n@re\n', ['BlockOperation', 'BlockOperation']],
    ['@identity {\n  a: 1\n@use ./b\n@re\n', ['BlockOperation', 'UseOperation', 'BlockOperation']],
    ['@identity {\n@use ./b(x: {})\n', ['BlockOperation', 'UseOperation']],
  ])('finds the declaration behind an open block in %j', (source, types) => {
    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.operations.map(({ type }) => type)).toEqual(types);
  });

  it('returns an AST for a source which is nested deeper than the stack', () => {
    const source = `@identity {\n  a: ${'['.repeat(5000)}\n}\n${NEXT}`;

    const { ast, errors } = parse(source, { tolerant: true });

    expect(errors[0]!.message).toBe('The source is nested too deep to read it.');
    expect(ast!.blocks.map(({ name }) => name)).toEqual(['standards']);
  });

  it('returns an empty AST when the values can not be read', () => {
    const { ast, errors } = parse('@identity { a: "${B}" }', {
      tolerant: true,
      interpolateEnv: true,
      envProvider: () => {
        throw new Error('no env');
      },
    });

    expect(ast!.blocks).toEqual([]);
    expect(errors[0]!.message).toBe('AST transformation: no env');
  });

  it('changes nothing for the strict parse', () => {
    const sources = ['@re\n', '@use ./\n', '@identity {\n  a: "b\n}\n', '@identity {\n  na\n}\n'];
    for (const source of sources) {
      const strict = parse(source);
      const tolerant = parse(source, { tolerant: true });

      expect(strict.ast).toBeNull();
      expect(tolerant.ast).not.toBeNull();
      expect(tolerant.errors.slice(0, strict.errors.length)).toEqual(strict.errors);
    }
  });
});

describe('tolerant parse of a file which is broken in the middle', () => {
  const FILES = ['complete.prs', 'skills-and-local.prs', 'agents-and-knowledge.prs'];
  const BROKEN = [
    '  na\n',
    '  na:\n',
    '  na: "a\n',
    '  na: {\n',
    '  """\n',
    '  @use ./\n',
    '}\n',
    '  @\n',
  ];

  /** A declaration without its places, which a line above it moves. */
  const contentOf = (operation: ProgramOperation): string =>
    JSON.stringify(operation, (key, value: unknown) => (/loc$/i.test(key) ? undefined : value));

  it.each(FILES.flatMap((file) => BROKEN.map((line) => [line, file])))(
    'keeps the other blocks with the line %j in %s',
    (line, file) => {
      const source = readFileSync(join(__dirname, '__fixtures__', file), 'utf-8');
      const { ast } = parseCanonical(source);
      const starts = ast!.operations.map(({ loc }) => loc.offset!);
      const tokens = readTokens(source);
      const expected = ast!.operations.map(contentOf);

      const lost: string[] = [];
      starts.forEach((start, index) => {
        const isBlock = 'block' in ast!.operations[index]!;
        const brace = tokens.find((t) => t.startOffset > start && t.image === '{');
        if (!isBlock || !brace) return;
        const at = source.indexOf('\n', brace.startOffset) + 1;
        const broken = source.slice(0, at) + line + source.slice(at);

        const read = parseCanonical(broken, { tolerant: true }).ast!.operations.map(contentOf);

        const others = expected.filter((_, i) => i !== index);
        lost.push(...others.filter((content) => !read.includes(content)));
      });

      expect(lost).toEqual([]);
    }
  );
});

describe('tolerant parse of the files of the repository, cut while typing', () => {
  const files = execFileSync('git', ['ls-files', '*.prs'], { cwd: REPO, encoding: 'utf-8' })
    .split('\n')
    .filter(Boolean);

  it.each(files)(
    '%s',
    (file) => {
      const source = readFileSync(join(REPO, file), 'utf-8');
      const whole = parseCanonical(source, { tolerant: true }).ast!;
      const starts = whole.operations.map(({ loc }) => loc.offset!);
      const expected = whole.operations.map((operation) => JSON.stringify(operation));
      const cuts = new Set(readTokens(source).map((token) => token.startOffset));
      for (let at = 0; at < source.length; at += 23) cuts.add(at);

      const wrong: { cut: number; block: string | undefined }[] = [];
      for (const cut of cuts) {
        const { ast } = parseCanonical(source.slice(0, cut), { tolerant: true });
        // The last declaration which starts before the cut can be broken
        const complete = starts.filter((start) => start < cut).length - 1;
        for (let i = 0; i < complete; i++) {
          const block = ast && JSON.stringify(ast.operations[i]);
          if (block !== expected[i]) wrong.push({ cut, block: block ?? undefined });
        }
        if (!ast) wrong.push({ cut, block: undefined });
      }

      expect(wrong).toEqual([]);
    },
    60_000
  );
});
