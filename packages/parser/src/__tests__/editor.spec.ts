import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EDITOR_TOKEN_TYPES,
  parseForEditor,
  type EditorParseResult,
  type NodeRanges,
} from '../editor.js';
import { allTokens } from '../lexer/tokens.js';
import { parse, parseCanonical } from '../parse.js';

const FIXTURES = join(__dirname, '__fixtures__');

/** The parts of a node as they stand in the source. */
function partsAt(
  source: string,
  { ranges }: EditorParseResult,
  offset: number | undefined
): Record<string, string> {
  const parts: NodeRanges | undefined = ranges.get(offset ?? -1);
  return Object.fromEntries(
    Object.entries(parts ?? {}).map(([name, { start, end }]) => [name, source.slice(start, end)])
  );
}

function marked(source: string): [string, string][] {
  return parseForEditor(source).errors.map(({ message, range }) => [
    source.slice(range.start, range.end),
    message,
  ]);
}

/** Every `loc` with an offset below a value. */
function offsetsIn(value: unknown): number[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => {
    if (key === 'loc') return [(child as { offset: number }).offset];
    return offsetsIn(child);
  });
}

describe('parseForEditor', () => {
  const SOURCE = `@meta {
  id: "a"
  params: { name?: string = "x" }
}
@inherit @core/base(tone: "calm")
@use ./parts as parts into "out"
@identity {
  """
  Hello.
  """
  "quoted key": { a: [1, {{ name }}] }
  size: range(1..5) = 2
  - "item"
  @header tools "Tools"
  @use ./inner as inner
}
@extend standards.code { b!: true }
@override standards.docs { null }
`;

  it('gives the range of a block, its name and its body', () => {
    const result = parseForEditor(SOURCE);

    const [identity] = result.ast.blocks;
    expect(partsAt(SOURCE, result, identity!.loc.offset)).toEqual({
      full: SOURCE.slice(SOURCE.indexOf('@identity'), SOURCE.indexOf('\n@extend')),
      name: 'identity',
      body: SOURCE.slice(SOURCE.indexOf('{\n  """'), SOURCE.indexOf('\n@extend')),
    });
    const [extension] = result.ast.extends;
    expect(partsAt(SOURCE, result, extension!.loc.offset)).toEqual({
      full: '@extend standards.code { b!: true }',
      name: 'standards.code',
      body: '{ b!: true }',
    });
    const [override] = result.ast.overrides!;
    expect(partsAt(SOURCE, result, override!.loc.offset)).toMatchObject({
      name: 'standards.docs',
      body: '{ null }',
    });
    expect(partsAt(SOURCE, result, result.ast.meta!.loc.offset)).toMatchObject({ name: 'meta' });
  });

  it('gives the range of a path, an alias and an argument', () => {
    const result = parseForEditor(SOURCE);

    const { inherit, uses } = result.ast;
    expect(partsAt(SOURCE, result, inherit!.loc.offset)).toEqual({
      full: '@inherit @core/base(tone: "calm")',
      path: '@core/base',
    });
    expect(partsAt(SOURCE, result, inherit!.path.loc.offset)).toEqual({ full: '@core/base' });
    expect(partsAt(SOURCE, result, inherit!.params![0]!.loc.offset)).toEqual({
      full: 'tone: "calm"',
      name: 'tone',
      value: '"calm"',
    });
    expect(partsAt(SOURCE, result, uses[0]!.loc.offset)).toEqual({
      full: '@use ./parts as parts into "out"',
      path: './parts',
      alias: 'parts',
    });
  });

  it('gives the range of the key and the value of each entry', () => {
    const result = parseForEditor(SOURCE);

    const { entries } = result.ast.blocks[0]!.body;
    expect(entries.map((entry) => partsAt(SOURCE, result, entry.loc.offset))).toEqual([
      { full: '"""\n  Hello.\n  """' },
      {
        full: '"quoted key": { a: [1, {{ name }}] }',
        name: '"quoted key"',
        value: '{ a: [1, {{ name }}] }',
      },
      { full: 'size: range(1..5) = 2', name: 'size', value: 'range(1..5)', defaultValue: '2' },
      { full: '- "item"', value: '"item"' },
      { full: '@header tools "Tools"', name: 'tools', value: '"Tools"' },
      { full: '@use ./inner as inner', path: './inner', alias: 'inner' },
    ]);
    const { fieldLocs, params } = result.ast.meta!;
    expect(partsAt(SOURCE, result, fieldLocs!['id']!.offset)).toEqual({
      full: 'id: "a"',
      name: 'id',
      value: '"a"',
    });
    expect(partsAt(SOURCE, result, params![0]!.loc.offset)).toEqual({
      full: 'name?: string = "x"',
      name: 'name',
      value: 'string',
      defaultValue: '"x"',
    });
  });

  it.each(['comprehensive.prs', 'complete.prs', 'skills-and-local.prs', 'string-escapes.prs'])(
    'has a range for every node of %s and the AST of the strict parse',
    (file) => {
      const source = readFileSync(join(FIXTURES, file), 'utf-8');

      const result = parseForEditor(source, { filename: file });

      expect(result.errors).toEqual([]);
      expect(result.ast).toEqual(parseCanonical(source, { filename: file }).ast);
      const { meta, operations } = result.ast;
      const offsets = offsetsIn([operations, meta?.params]);
      if (meta) offsets.push(meta.loc.offset!);
      for (const { offset } of Object.values(meta?.fieldLocs ?? {})) offsets.push(offset!);
      expect(offsets).not.toEqual([]);
      const missing = offsets.filter((at) => !result.ranges.has(at));
      // The body of a block has its place in the "body" of the block
      const bodies = new Set([...result.ranges.values()].map(({ body }) => body?.start));
      expect(missing.filter((at) => !bodies.has(at))).toEqual([]);
    }
  );

  it.each([
    ['a byte order mark', '\uFEFF@identity {\n  a: "\u{1F600}"\n  b: "x"\n}\n@re'],
    ['CRLF', '@identity {\r\n  a: "\u{1F600}"\r\n  b: "x"\r\n}\r\n@re'],
    ['both', '\uFEFF@identity {\r\n  a: "\u{1F600}"\r\n  b: "x"\r\n}\r\n@re'],
  ])('counts UTF-16 code units of the given source with %s', (_, source) => {
    const result = parseForEditor(source);

    const [identity, re] = result.ast.blocks;
    const [a, b] = identity!.body.entries;
    // Lines and columns are 1-based and do not count the mark
    expect(identity!.loc).toMatchObject({ line: 1, column: 1, offset: source.indexOf('@') });
    expect(a!.loc).toMatchObject({ line: 2, column: 3 });
    expect(b!.loc).toMatchObject({ line: 3, column: 3 });
    expect(partsAt(source, result, a!.loc.offset)).toMatchObject({ value: '"\u{1F600}"' });
    expect(partsAt(source, result, b!.loc.offset)).toMatchObject({ full: 'b: "x"' });
    expect(partsAt(source, result, re!.loc.offset)).toEqual({ full: '@re', name: 're' });
    expect(result.tokens.map(({ start, end }) => source.slice(start, end)).join(' ')).toBe(
      '@ identity { a : "\u{1F600}" b : "x" } @ re'
    );
    expect(result.errors.map(({ range }) => range)).toEqual([
      { start: source.length - 3, end: source.length - 2 },
    ]);
  });

  it('marks an error on the first line behind a byte order mark', () => {
    expect(marked('\uFEFF@identity { a 1 }')).toEqual([['1', 'Expected ":" but found "1".']]);
  });

  it('returns the tokens and the comments', () => {
    const { tokens, comments } = parseForEditor('# note\n@identity { a: "b" }\n');

    expect(tokens[0]).toEqual({ type: 'At', start: 7, end: 8 });
    expect(tokens.map(({ type }) => type)).toEqual([
      'At',
      'Identifier',
      'LBrace',
      'Identifier',
      'Colon',
      'StringLiteral',
      'RBrace',
    ]);
    expect(comments).toMatchObject([{ kind: 'comment', text: '# note', loc: { offset: 0 } }]);
  });

  it.each([
    ['string', '@identity {\n  a: "b\n}\n@standards {\n  c: ["x"]\n}\n', '"b', '"b'],
    [
      'text',
      '@context {\n  """\n  Text\n  more\n}\n@standards {\n  c: ["x"]\n}\n',
      '"""\n  Text\n  more',
      '"""',
    ],
  ])('marks an open %s, and nothing behind it', (_, source, image, mark) => {
    const { tokens } = parseForEditor(source);

    expect(marked(source)).toEqual([[mark, expect.stringMatching(/not closed|Missing closing/)]]);
    const open = tokens.filter(({ isOpen }) => isOpen);
    expect(open.map(({ start, end }) => source.slice(start, end))).toEqual([image]);
  });

  it('reads a closed text whole and gives the errors behind it', () => {
    const text = 'See:\n@a {\n  b: 1\n}\n@c {\n  d: 1\n}\nOutput:';
    const source = `@knowledge {\n  """\n${text}\n  """\n}\n@e {\n  f\n  g h\n}\n`;

    expect(marked(source)).toHaveLength(2);
    const { ast } = parseForEditor(source);
    expect(ast.blocks.map(({ name }) => name)).toEqual(['knowledge', 'e']);
    expect(ast.blocks[0]!.body.entries).toMatchObject([{ text }]);
  });

  it('knows the type of every token of the lexer', () => {
    const skipped = ['WhiteSpace', 'LineComment'];
    const names = allTokens.map(({ name }) => name).filter((name) => !skipped.includes(name));

    expect([...EDITOR_TOKEN_TYPES].sort()).toEqual(names.sort());
  });

  it('has the range of a text below a heading which is the title of its block', () => {
    const source =
      '@meta { id: "a" syntax: "1.5.0" }\n@knowledge {\n  """\n  ## Title\n  Text\n  """\n}\n';

    const result = parseForEditor(source);

    const text = result.ast.blocks[0]!.body.entries.find(({ type }) => type === 'TextEntry');
    expect(partsAt(source, result, text!.loc.offset)).toEqual({
      full: '"""\n  ## Title\n  Text\n  """',
    });
  });

  it('has the range of the text behind a text which is only a heading', () => {
    const source = '@meta { syntax: "1.5.0" }\n@knowledge { """## Title""" """Body""" }';

    const result = parseForEditor(source);

    const text = result.ast.blocks[0]!.body.entries.find(({ type }) => type === 'TextEntry');
    expect(partsAt(source, result, text!.loc.offset)).toEqual({ full: '"""Body"""' });
  });

  it('gives one error for each line', () => {
    const source = '@identity {\n  na\n  a: "b"\n}\n@use ./\n@standards {\n  $\n}\n';

    expect(marked('@use ./\n')).toEqual([['.', 'Expected a path after "@use" but found ".".']]);
    expect(marked(source)).toEqual([
      ['na', 'Expected ":" and a value after "na".'],
      ['.', 'Expected a path after "@use" but found ".".'],
      ['$', 'Unexpected character "$".'],
    ]);
  });

  it('marks only the first line of a token', () => {
    expect(marked('@identity { a """\n  b\n  """ }\n')).toEqual([
      ['"""', 'Expected ":" but found "b".'],
    ]);
  });

  it('marks the last character for an error at the end of the file', () => {
    expect(marked('@identity { a: 1')).toEqual([
      ['1', 'Missing "}" for the "{" on line 1. The file ends inside the block.'],
    ]);
  });

  it('reports what the parser accepts and the visitor refuses', () => {
    expect(marked('@identity { a!: 1 }')).toMatchObject([['!', expect.stringContaining("'!'")]]);
  });

  it('reports what the visitor refuses next to a syntax error of another block', () => {
    const refused = ['!', expect.stringContaining("'!'")];

    expect(marked('@identity { a!: 1 }\n@broken')).toEqual([
      refused,
      [expect.any(String), expect.any(String)],
    ]);
    expect(marked('@broken\n@identity { a!: 1 }')).toContainEqual(refused);
  });

  it('does not report a missing body when its import was left out', () => {
    expect(marked('@bad\n@override a.b {\n  @use ./c\n}\n')).toHaveLength(1);
  });

  it('does not report what is only wrong because the recovery left it out', () => {
    const errors = marked('@meta { id: "a" }\n@override a.b {\n  c:\n}\n');

    expect(errors).toEqual([['}', expect.not.stringContaining('non-empty')]]);
  });

  it.each(['@a {}\n@override b { ${X} }', '@a { b: ${X} }'])(
    'gives a placeholder its own place in %j',
    (source) => {
      const result = parseForEditor(source);

      const entry = result.ast.blocks[0]!.body.entries[0];
      const node = result.ast.overrides?.[0]?.replacement ?? entry;
      const { value } = node as { value: { loc: { offset: number } } };
      expect(partsAt(source, result, value.loc.offset)).toEqual({ full: '${X}' });
    }
  );

  it('gives the range of the mark of a replaced field', () => {
    const source = '@extend a { x!: 1 }';

    const result = parseForEditor(source);

    const [mark] = result.ast.extends[0]!.replacements!;
    expect(partsAt(source, result, mark!.loc.offset)).toEqual({ full: '!' });
  });

  it('has an error whenever the strict parse has one', { timeout: 60_000 }, () => {
    const source = readFileSync(join(FIXTURES, 'agents-and-knowledge.prs'), 'utf-8');
    const wrong: number[] = [];

    for (let cut = 0; cut < source.length; cut += 23) {
      const text = source.slice(0, cut);
      const isBroken = parse(text).errors.length > 0;
      if (parseForEditor(text).errors.length > 0 !== isBroken) wrong.push(cut);
    }

    expect(wrong).toEqual([]);
  });

  it('returns for an empty source', () => {
    expect(parseForEditor('')).toMatchObject({ tokens: [], comments: [], errors: [] });
  });

  it('needs no module of Node', () => {
    const modules = new Set<string>();
    const queue = [join(__dirname, '../editor.ts')];
    const seen = new Set<string>();
    for (const file of queue) {
      if (seen.has(file)) continue;
      seen.add(file);
      for (const [, name] of readFileSync(file, 'utf-8').matchAll(/from '([^']+)'/g)) {
        if (name!.startsWith('.')) queue.push(join(dirname(file), name!.replace(/\.js$/, '.ts')));
        else modules.add(name!);
      }
    }

    expect([...modules].sort()).toEqual(['@promptscript/core', 'chevrotain']);
  });
});
