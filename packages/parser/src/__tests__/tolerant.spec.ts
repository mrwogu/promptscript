import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CanonicalProgram, ProgramOperation } from '@promptscript/core';
import { parse, parseCanonical, readTokens } from '../parse.js';
import { printProgram } from '../printer.js';

const REPO = join(__dirname, '../../../..');
const FILES_OF_REPO = execFileSync('git', ['ls-files', '*.prs'], { cwd: REPO, encoding: 'utf-8' })
  .split('\n')
  .filter(Boolean);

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

/** The paths of all imports, also of the ones in a block. */
function importsOf(ast: CanonicalProgram): string[] {
  // An import in a block is in the AST twice
  const paths = new Set<string>();
  JSON.stringify(ast.operations, (key, value: unknown) => {
    if (key === 'raw') paths.add(String(value));
    return value;
  });
  return [...paths];
}

/** What is missing, the source which is being typed, and how its AST is printed. */
const UNFINISHED = `
## a key
@identity {
  name: "a"
  na
}
---
@identity {
  name: "a"
}
## a key with a mark
@identity {
  name: "a"
  na?
}
---
@identity {
  name: "a"
}
## a value
@identity {
  role:
  name: "a"
}
---
@identity {
  name: "a"
}
## a value before an import
@identity {
  role:
  @use ./a
}
---
@identity {
}
## a key above a field
@identity {
  na
  name: "a"
}
---
@identity {
  name: "a"
}
## a keyword as a key
@identity {
  as
  name: "a"
}
---
@identity {
  name: "a"
}
## a key below a keyword
@identity {
  as: 1
  na
}
---
@identity {
  "as": 1
}
## a list item
@identity {
  -
  - "a"
}
---
@identity {
  - "a"
}
## an item above a quoted key
@identity {
  -
  "a": 1
}
---
@identity {
  a: 1
}
## a directive
@identity {
  @he
  name: "a"
}
---
@identity {
  name: "a"
}
## a name behind "@"
@identity {
  @true
  name: "a"
}
---
@identity {
  name: "a"
}
## a lone "@" at the end
@identity {
  name: "a"
  @
}
---
@identity {
  name: "a"
}
## a lone "@"
@identity {
  @
  name: "a"
}
---
@identity {
  name: "a"
}
## a @header
@identity {
  @header
  name: "a"
}
---
@identity {
  name: "a"
}
## a @header behind a whole one
@identity {
  @header "T"
  @header a "T"
  @header b
}
---
@identity {
  @header "T"
  @header a "T"
}
## a string
@identity {
  role: "ab
  name: "a"
}
---
@identity {
  role: "ab"
  name: "a"
}
## a ' string
@identity {
  role: 'ab
  name: 'a'
}
---
@identity {
  role: "ab"
  name: "a"
}
## a string item
@identity {
  - "ab
  - "a"
}
---
@identity {
  - "ab"
  - "a"
}
## a list value
@identity {
  a: ["b", 
}
---
@identity {
  a: ["b"]
}
## a nested map
@identity {
  a: {
    b: 1
    c
  }
}
---
@identity {
  a: {
    b: 1
  }
}
## a type
@identity {
  a: range(1..
  b: 1
}
---
@identity {
  b: 1
}
## an enum
@identity {
  b: 1
  a: enum(
}
---
@identity {
  b: 1
}
## a template
@identity {
  b: 1
  a: {{
}
---
@identity {
  b: 1
}
## the closing brace
@identity {
  name: "a"
---
@identity {
  name: "a"
}
## the braces of a map
@identity {
  a: {
    b: 1
---
@identity {
  a: {
    b: 1
  }
}
## a block name
@re
---
@re {
}
## a block name with more
@re foo
---
@re {
}
## a relative path
@use ./
---
@use ./
## a relative path up
@use ..
---
@use ..
## a registry path
@use @core
---
@use @core
## a url path
@inherit github.com
---
@inherit github.com
## the arguments
@use ./a(x: 1, y:
---
@use ./a(x: 1)
## the alias
@use ./a as
---
@use ./a
## an inline path
@skills {
  @use ./
  a: 1
}
---
@skills {
  @use ./
  a: 1
}
## the target of @extend
@extend standards.
---
@extend standards {
}
## the body of @override
@override standards.code
---
@override standards.code {
}
## the value of @override
@override standards.code { 1
---
@override standards.code {
  1
}
`
  .split(/^## /m)
  .slice(1)
  .map((example) => {
    const [name, ...source] = example.split('\n');
    const [broken, known] = source.join('\n').split('---\n');
    return [name!, broken!, known!.trimEnd()];
  });

describe('tolerant parse of a source which is being typed', () => {
  it.each(UNFINISHED)('keeps the declarations around one without %s', (_, broken, known) => {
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
    ['a text with a comment below', '@identity {\n  """\n  You\n}\n\n# next\n', 'You'],
    ['a text with a comment behind the brace', '@identity {\n  """\n  You\n} # end\n', 'You'],
    ['a text which ends with a heading', '@identity {\n  """\n  You\n  # End\n}\n', 'You\n# End'],
    ['a long fence', '@identity {\n  """"\n  You "are"\n}\n', 'You "are"'],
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

  it('reads an open text to the end of the file', () => {
    const { ast } = parseCanonical('@identity {\n  """\n  # You\n  are', { tolerant: true });

    expect(ast!.blocks[0]!.body.entries).toMatchObject([{ text: '# You\nare' }]);
  });

  it.each([
    ['a comment below it', '"""\n## Example\nTEXT\n  """\n  # note'],
    ['a half typed name below it', '"""\n## Example\nTEXT\n  """\n  na'],
    ['more words below it', '"""\n## Example\nTEXT\n  """\n  na nb nc'],
    ['a last line like a field name', '"""\n## Example\nTEXT\n  Output:"""'],
    ['a last line like a block', '"""\n## Example\nTEXT\n@b {"""'],
    ['its place in a field', 't: """\n  Run:\nTEXT\n  """\n  u: 1'],
    ['its quotes of a string', 't: "Run:\nTEXT\n"'],
    ['a string which ends with a comma', "t: 'Run:\nTEXT,'\n  u: 1"],
    ['a letter behind the closing quote', 't: "Run:\nTEXT\n"x'],
  ])('makes no imports of the words of a closed text with %s', (_, entry) => {
    const code = entry.startsWith('t: "R') ? "'evil'" : '"evil"';
    const block = `@standards {\n  code: [${code}]\n}`;
    const text = `@use ./evil\n${block}\n@use ./evil\n${block} # end\n@use ./evil`;
    const known = `@knowledge {\n  ${entry.replace('TEXT', () => text)}\n}\n`;
    const mistakes = [
      'k',
      'k:',
      'k: "a',
      '"',
      "k: 'a",
      '"""',
      '"""\n  Two words.',
      '""""',
      'k: {',
      '}',
      '$',
    ];

    for (const mistake of mistakes) {
      const broken = `@b {\n  ${mistake}\n}\n`;
      for (const source of [known + broken, broken + known, broken + known + broken]) {
        const { ast } = parseCanonical(source, { tolerant: true });

        expect(importsOf(ast!), source).toEqual([]);
      }
    }
  });

  it.each(['@use #a\n', '@b {\n  @use #a\n}\n'])('makes no path of the comment in %j', (source) => {
    const { ast, comments } = parseCanonical(source, { tolerant: true });

    expect(importsOf(ast!)).toEqual(['']);
    expect(comments!.map(({ text }) => text)).toEqual(['#a']);
  });

  it.each([
    [
      'a text and quotes in a comment',
      '@a { """\n}\n@use ./x\n# end\n"""\nx: true y : 1 } # """\n@bad',
    ],
    ['a string in front of a text', '@a { x: "one\n}\n@use ./x\nend""""hello""" }\n@bad'],
    ['two open texts', '@a { """\nA\n}\n@b {\n  """\n@use ./x\n  """\n}\n@c {\n  """\nB\n}\n'],
    ['two open strings', '@a {\n  k: "a\n}\n@b {\n  """\n@use ./x\n  """\n}\n@c {\n  k: "b\n}\n'],
    ['quotes in front of a text', '@a {\n"  """\ndont\n  @use ./x\n"""\n@bad\n}\n'],
  ])('makes no import of the words of a text with %s', (_, source) => {
    for (const read of [source, `\uFEFF${source}`, source.replaceAll('\n', '\r\n')]) {
      const { ast } = parseCanonical(`@inherit ./base\n@use ./a\n${read}`, { tolerant: true });

      expect(importsOf(ast!)).toEqual(['./base', './a']);
    }
  });

  it.each(['@use', '@inherit'])('gives no %s behind a string of several lines', (directive) => {
    const source = `@a { x: "a\nb" }\n${directive} ./x\n`;

    expect(importsOf(parseCanonical(`${source}@bad`, { tolerant: true }).ast!)).toEqual([]);
    // Here only the visitor has an error, so the quotes are right
    const refused = parseCanonical(`${source}@override a {}`, { tolerant: true });
    expect(refused.errors).toHaveLength(1);
    expect(importsOf(refused.ast!)).toEqual(['./x']);
  });

  it('stops to look for errors after many of them', () => {
    const source = `@a {\n${'a\n'.repeat(3000)}}\n@b {\n}\n`;

    const { ast, errors } = parseCanonical(source, { tolerant: true });

    expect(errors).toHaveLength(1000);
    expect(errors.at(-1)!.location!.line).toBe(2001);
    expect(ast!.blocks.map(({ name }) => name)).toEqual(['a', 'b']);
    expect(parseCanonical(source).errors).toHaveLength(3000);
  });

  it('gives at most 1000 errors when the missing colons are more', () => {
    const source = `@a {\n${'  na\n'.repeat(1500)}}\n`;

    expect(parseCanonical(source, { tolerant: true }).errors).toHaveLength(1000);
  });

  it('gives no import on the top level behind an open block', () => {
    const { ast } = parseCanonical('@a {\n@use ./x', { tolerant: true });

    expect(ast!.uses).toEqual([]);
    expect(importsOf(ast!)).toEqual(['./x']);
  });

  it('keeps only the imports in front of the first error', () => {
    const { ast } = parseCanonical('@use ./a\n@b {\n  @use ./c\n  na\n}\n@use ./d\n', {
      tolerant: true,
    });

    expect(importsOf(ast!)).toEqual(['./a', './c']);
  });

  it('reads a source which starts with a line break', () => {
    expect(readTolerant('\n@a {\n  """\n  hi\n  """\n}\n@bad\n')).toHaveLength(2);
  });

  it('keeps the spaces at the end of an open string', () => {
    const { ast } = parseCanonical('@a {\n  x: "b \r\n  y: 1\n}\n', { tolerant: true });

    expect(ast!.blocks[0]!.body.entries).toMatchObject([
      { name: 'x', value: { value: 'b ' } },
      { name: 'y' },
    ]);
  });

  it('keeps the entry behind a closed string of several lines', () => {
    const source = '@a {\n  t: "call foo(\n  bar,"\n  u: 1\n}\n@b {\n  k\n}\n';

    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.blocks[0]!.body.entries).toMatchObject([
      { name: 't', value: { value: 'call foo(\n  bar,' } },
      { name: 'u', value: { value: 1 } },
    ]);
  });

  it('keeps the next field when a second value stands behind the first one', () => {
    const { ast } = parseCanonical('@a {\n  x: "a" "b"\n  y: 1\n}\n', { tolerant: true });

    expect(ast!.blocks[0]!.body.entries).toMatchObject([{ name: 'x' }, { name: 'y' }]);
  });

  it('gives an @override without a body the place of its "@"', () => {
    const { ast } = parseCanonical('\n@override x:\n@a {\n}\n', { tolerant: true });

    const { loc, replacement } = ast!.overrides![0]!;
    expect(loc.offset).toBe(1);
    expect(replacement).toMatchObject({ loc, body: { loc } });
  });

  it.each([
    ['in a list', `# """"\n@a {\n  x: ${'['.repeat(3000)}${']'.repeat(3000)}\n}\n`],
    ['in @meta', `@meta {\n  a: ${'['.repeat(3000)}${']'.repeat(3000)}\n}\n# """"\n`],
  ])('does not throw for deep brackets %s and a long fence', (_, source) => {
    expect(parse(source, { tolerant: true }).ast).not.toBeNull();
    const read = { tolerant: true, interpolateEnv: true };
    expect(parse(source, read).ast).not.toBeNull();
  });

  it.each([
    ['strings of several lines', 'k: "a\nb"\n', 1],
    ['texts', '"""\na\n"""\n', 1],
    ['inline imports', '@use ./a\n', 1],
    ['quotes in an open text', '""""', 0, '""""\n  x'],
    ['open brackets', '[', 0, 'k: '],
  ])('reads many %s in linear time', { timeout: 60_000 }, (_, entry, entries, start = '') => {
    const timeOf = (count: number): number => {
      const closers = entry === '[' ? ')'.repeat(count) : '';
      const source = `@first {\n${start}${entry.repeat(count)}${closers}na\n}\n`;
      const times = [1, 2, 3].map(() => {
        const before = performance.now();
        const { ast } = parseCanonical(`@known { a: 1 }\n${source}`, { tolerant: true });
        const time = performance.now() - before;
        expect(ast!.blocks[0]!.body.entries).toHaveLength(1);
        if (entries) expect(ast!.blocks[1]!.body.entries).toHaveLength(count);
        return time;
      });
      return Math.min(...times);
    };

    // Eight times the source is 64 times the work when it is quadratic
    // The sources without entries are cheap, and need more of them to show it
    const count = entries ? 1000 : 5000;
    const short = Math.max(timeOf(count), 2);
    expect(timeOf(8 * count) / short).toBeLessThan(30);
  });

  it('ends an open text where the next text of the same block starts', () => {
    const { ast } = parseCanonical(
      '@skills {\n  a: { content: """\n  One\n  }\n  b: """\n  Two words.\n  """\n}\n',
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
      '@identity {\n  """\n  One\n}\n@knowledge {\n  # Note\n  a: 1\n  """\n  # Two\n  Two words.\n  """\n}\n';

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
      '@identity {\n  a: \'one\n}\n@knowledge {\n  """\n  the users\' long names\n  """\n}\n';

    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.blocks.map(({ name }) => name)).toEqual(['identity', 'knowledge']);
  });

  it('starts a block again behind an @inherit in an open @meta', () => {
    const source = '@meta {\n  id: "a"\n@inherit ./base\n@use ./a\n@b {\n}\n';

    const { ast } = parseCanonical(source, { tolerant: true });

    expect(ast!.meta?.fields).toEqual({ id: 'a' });
    expect(ast!.blocks.map(({ name }) => name)).toEqual(['b']);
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
    ['@identity {\n  a: 1\n@use ./b\n@re\n', ['BlockOperation']],
    ['@identity {\n@use ./b(x: {})\n', ['BlockOperation']],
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
    const source = '@identity { a: "${B}" }';
    const options = {
      interpolateEnv: true,
      envProvider: () => {
        throw new Error('no env');
      },
    };

    const { ast, errors } = parse(source, { ...options, tolerant: true });

    expect(ast!.blocks).toEqual([]);
    expect(errors[0]!.message).toBe('AST transformation: no env');
    expect(parse(source, options).ast).toBeNull();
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

describe('tolerant parse of files with texts and one mistake in another block', () => {
  const MISTAKES = [
    'na',
    'na:',
    'na: "a b',
    "na: 'a b",
    '"""',
    '"""\n  a b c',
    '""""',
    'na: {',
    'na: [',
    '}',
    '- ',
    '@',
    '$',
    'na "a"',
  ];
  const SAMPLE = '\n@use ./evil\n@evil {\n  a: 1\n}\n@evil {\n  b: 1\n}\n';

  const files = FILES_OF_REPO.map((file): [string, string] => [
    file,
    readFileSync(join(REPO, file), 'utf-8'),
  ]).filter(([, source]) => source.includes('"""') && parse(source).errors.length === 0);

  /** The same source with declarations in each of its texts. */
  const withSamples = (source: string): string =>
    readTokens(source)
      .filter((token) => token.tokenType.name === 'TextBlock')
      .reverse()
      .reduce((text, { endOffset }) => {
        const closer = endOffset! - 2;
        return `${text.slice(0, closer)}${SAMPLE}  ${text.slice(closer)}`;
      }, source);

  it.each(files)(
    'makes no import of a text of %s',
    (_, plain) => {
      const invented: string[] = [];
      const source = withSamples(plain);
      const whole = parseCanonical(source).ast!;
      const known = new Set(importsOf(whole));
      const tokens = readTokens(source);
      for (const { block } of whole.operations.filter((o) => o.type === 'BlockOperation')) {
        const brace = tokens.find((t) => t.startOffset > block.loc.offset! && t.image === '{')!;
        const at = brace.endOffset! + 1;
        for (const mistake of MISTAKES) {
          const broken = `${source.slice(0, at)}\n  ${mistake}\n${source.slice(at)}`;
          const { ast } = parseCanonical(broken, { tolerant: true });
          const made = importsOf(ast!).filter((path) => !known.has(path));
          if (made.length > 0) invented.push(`${mistake} in ${block.name}: ${made.join()}`);
        }
      }

      expect(invented).toEqual([]);
    },
    60_000
  );
});

describe('tolerant parse of the files of the repository, cut while typing', () => {
  it.each(FILES_OF_REPO)(
    '%s',
    (file) => {
      const source = readFileSync(join(REPO, file), 'utf-8');
      const whole = parseCanonical(source, { tolerant: true }).ast!;
      const starts = whole.operations.map(({ loc }) => loc.offset!);
      const expected = whole.operations.map((operation) => JSON.stringify(operation));
      const places = readTokens(source).flatMap(({ startOffset, endOffset }) => [
        startOffset,
        Math.floor((startOffset + endOffset!) / 2),
      ]);
      // A long file gets no more cuts than a short one, because each of them reads the file again
      const step = Math.ceil(places.length / 100);
      const cuts = new Set(places.filter((_, at) => at % step === 0));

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
