import { BLOCK_TYPES, EDITOR_CATALOGUE, SYNTAX_VERSIONS } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import { getCompletions, type CompletionEntry } from '../editor.js';

interface Asked {
  items: CompletionEntry[];
  labels: string[];
  /** The text after the entry with this label was chosen. */
  apply: (label: string) => string;
}

/** Ask with the cursor at the `|` of the text. */
function ask(marked: string, snippets = true): Asked {
  const mark = marked.indexOf('|');
  const text = marked.slice(0, mark) + marked.slice(mark + 1);
  const items = getCompletions(text, mark, { snippets });
  return {
    items,
    labels: items.map(({ label }) => label),
    apply: (label) => {
      const { start, end, insertText } = items.find((item) => item.label === label)!;
      return `${text.slice(0, start)}${insertText}${text.slice(end)}`;
    },
  };
}

const ALL = EDITOR_CATALOGUE.map(({ name }) => `@${name}`);

describe('completions', () => {
  it('offers each directive with its snippet and a text', () => {
    const { items, labels } = ask('|');

    expect(labels).toEqual(ALL);
    expect(items.every((item) => item.isSnippet)).toBe(true);
    expect(items.every((item) => item.documentation)).toBe(true);
  });

  it('replaces the typed @ and word', () => {
    expect(ask('@me|', false).apply('@meta')).toBe('@meta');
    expect(ask('@iden|').apply('@identity')).toBe(
      EDITOR_CATALOGUE.find(({ name }) => name === 'identity')!.snippet
    );
  });

  it('replaces the whole word and keeps what follows it', () => {
    const { apply, items } = ask('@me|ta {\n}');

    expect(apply('@meta')).toBe('@meta {\n}');
    expect(items[0]!.isSnippet).toBe(false);
  });

  it('names the syntax version of a newer block', () => {
    expect(ask('@|').items.find(({ label }) => label === '@identity')?.detail).toBeUndefined();
    expect(ask('@|').items.find(({ label }) => label === '@hooks')?.detail).toMatch(/^Syntax 1\./);
  });

  it('offers the fields of a block, then the directives which can stand in it', () => {
    const { labels, apply } = ask('@meta {\n  sy|\n}');

    expect(labels).toContain('syntax');
    expect(labels.slice(-2)).toEqual(['@use', '@header']);
    expect(apply('syntax')).toBe('@meta {\n  syntax: \n}');
  });

  it('offers only what can stand in a block behind an indented @', () => {
    expect(ask('@meta {\n  @|\n}').labels).toEqual(['@use', '@header']);
    expect(ask('@skills { a: { b: { @| } } }').labels).toEqual(['@use', '@header']);
    expect(ask('@meta {\n  id: "a"\n@|').labels).toEqual(ALL);
  });

  it('lets the client match a directive by its name without the @', () => {
    const use = ask('@meta {\n  us|\n}').items.find(({ label }) => label === '@use');

    expect(use?.filterText).toBe('use');
  });

  it('writes no second colon, also from the middle of a word', () => {
    expect(ask('@meta {\n  syn|tax: "1.6.0"\n}').apply('syntax')).toBe(
      '@meta {\n  syntax: "1.6.0"\n}'
    );
    expect(ask('@meta { i| : "a" }').apply('id')).toBe('@meta { id : "a" }');
  });

  it('offers the fields of a named entry, with CRLF lines too', () => {
    expect(ask('@hooks {\r\n  a: {\r\n    ev|\r\n  }\r\n}').apply('event')).toBe(
      '@hooks {\r\n  a: {\r\n    event: \r\n  }\r\n}'
    );
  });

  it.each([
    [
      '@meta { syntax: |',
      Object.keys(SYNTAX_VERSIONS)
        .map((version) => `"${version}"`)
        .reverse(),
    ],
    ['@meta { risk?: |', ['"low"', '"medium"', '"high"', '"critical"']],
    ['@mcpServers { a: { transport:|', ['"stdio"', '"http"', '"sse"']],
    ['@hooks { a: { enabled: t|', ['true', 'false']],
  ])('offers the closed list of values in %s', (text, values) => {
    expect(ask(text).labels).toEqual(values);
  });

  it('keeps the order of the list when the editor sorts the values', () => {
    for (const text of ['@meta { syntax: |', '@meta { risk: |']) {
      const { items, labels } = ask(text);
      const sorted = [...items].sort((a, b) => a.sortText!.localeCompare(b.sortText!));

      expect(sorted.map(({ label }) => label)).toEqual(labels);
    }
  });

  it.each(['@hooks { a: { enabled: |', '@mcpServers { a: { transport: |'])(
    'leaves the order to the editor in %s',
    (text) => {
      expect(ask(text).items.every((item) => item.sortText === undefined)).toBe(true);
    }
  );

  it('puts a value in place of the typed part', () => {
    expect(ask('@meta { syntax: 1.|4 }').apply('"1.6.0"')).toBe('@meta { syntax: "1.6.0" }');
    expect(ask('@mcpServers { a: { transport:| } }').apply('"http"')).toBe(
      '@mcpServers { a: { transport: "http" } }'
    );
  });

  it.each([
    '@identity { """mail @|""" }',
    '@meta { description: """\n  syntax: |\n""" }',
    '@meta { id: "a|" }',
    '@meta { id: "syntax: |" }',
    '@meta {\n# syntax: |',
    '@meta { # syntax: |',
    '@meta { syntax: |"1.6.0" }',
    '@meta { id: |',
    '@meta { unknown: |',
    '@meta { constructor: |',
    '@guards { globs: [|',
    '@use ./|',
    '@inherit |',
    '@skills {\n  a: {}\n}\n# @extend skills.|',
    '@skills {\n  a: {}\n}\n@context { """\n@extend skills.|\n""" }',
    '@guards { a: b.|',
  ])('offers nothing in %j', (text) => {
    expect(ask(text).items).toEqual([]);
  });

  it.each(['\n: "1.6.0" }', '\r\n\r\n  # why\r\n  : "1.6.0" }', ' # why\n?: string }'])(
    'writes no second colon when it stands on a later line: %j',
    (rest) => {
      expect(ask(`@meta { syn|tax${rest}`).apply('syntax')).toBe(`@meta { syntax${rest}`);
    }
  );

  it.each([
    '@hooks { a: { enabled:| false } }',
    '@hooks { a: { enabled: | false } }',
    '@hooks { a: { enabled:|\n  false\n} }',
    '@hooks { a: { enabled:| # why\n  false } }',
    '@meta { syntax:| "1.6.0" }',
  ])('offers no second value in %j', (text) => {
    expect(ask(text).items).toEqual([]);
  });

  it.each([
    '@hooks { a: { enabled:| } }',
    '@hooks { a: { enabled:|, matcher: "x" } }',
    '@hooks { a: { enabled:| matcher: "x" } }',
    '@hooks { a: { enabled:|\n  matcher: "x"\n} }',
    '@hooks { a: { enabled:| # why\n  } }',
    '@hooks { a: { enabled:|\n@meta {}',
  ])('offers the values where none stands yet: %j', (text) => {
    expect(ask(text).labels).toEqual(['true', 'false']);
  });

  it('inserts just the name in front of the brace of the next line', () => {
    expect(ask('@iden|\n{\n}').apply('@identity')).toBe('@identity\n{\n}');
  });

  it.each([
    ['@shortcuts', 'commands'],
    ['@commands', 'shortcuts'],
    ['@commands', 'commands'],
  ])('reads %s behind @extend %s. as the resolver does', (block, target) => {
    expect(ask(`${block} {\n  a: "x"\n}\n@extend ${target}.|`).labels).toEqual(['a']);
  });

  it.each(['skills', 'commands'])('offers no local entry behind the alias %s', (alias) => {
    const file = `@use ./base as ${alias}\n@skills {\n  a: {}\n}\n@shortcuts {\n  b: "x"\n}\n`;

    expect(ask(`${file}@extend ${alias}.|`).labels).toEqual([]);
  });

  it('offers the block names and own blocks as targets', () => {
    const { labels, apply } = ask('@mine {\n  a: "b"\n}\n@extend mi|ne {}');

    expect(labels).toEqual([...BLOCK_TYPES, 'mine']);
    expect(apply('skills')).toBe('@mine {\n  a: "b"\n}\n@extend skills {}');
  });

  it('offers the entries of the same file behind the dot of a target', () => {
    const file = '@skills {\n  review: { content: "a" }\n  "my-skill": { content: "b" }\n}\n';

    expect(ask(`${file}@extend skills.|`).labels).toEqual(['review', 'my-skill']);
    expect(ask(`${file}@override skills.re|x`).apply('review')).toBe(
      `${file}@override skills.review`
    );
    expect(ask(`${file}@extend agents.|`).labels).toEqual([]);
  });

  it('offers names when the line of the cursor breaks the file', () => {
    expect(ask('@extend skills.| {\n  k: "v"\n}\n@skills {\n  a: {}\n}\n').labels).toEqual(['a']);
    expect(ask('@extend | {\n  k: "v"\n}\n@mine {\n  a: "b"\n}\n').labels).toContain('mine');
  });

  it.each([
    ['|@meta {}', '@meta', '@meta {}'],
    ['|id: "a"', '@meta', undefined],
    ['@meta { |id: "a" }', '@use', undefined],
  ])('takes the word in front of the cursor in %j', (text, label, expected) => {
    const { labels, apply } = ask(text, false);

    if (expected === undefined) expect(labels).not.toContain(label);
    else expect(apply(label)).toBe(expected);
  });

  it.each([
    '@meta {| id: "a" }',
    '@meta { |\n  id\n  : "a" }',
    '@meta { id: "a" "syntax": "1.6.0" |',
  ])('does not offer a field which the block has: %j', (text) => {
    expect(ask(text).labels).toContain('org');
    expect(ask(text).labels).not.toContain('id');
  });

  it('offers the field under the cursor and the fields of other objects', () => {
    expect(ask('@meta { i|d: "a" }').labels).toContain('id');
    expect(ask('@agents { a: { model: "x" }\n  b: { mo| } }').labels).toContain('model');
    expect(ask('@guards { a: { paths: [] }\n|\n@meta { globs: [] }').labels).toContain('globs');
  });

  it.each(['@extend | skills.review {}', '@extend |\n  # c\n  skills.review {}'])(
    'offers no second target in %j',
    (text) => {
      expect(ask(text).items).toEqual([]);
    }
  );

  it.each([
    ['@us|e\n# c\n\t./base', '@use'],
    ['@inher|it\n@org/parent', '@inherit'],
    ['@exte|nd\n  skills.review {}', '@extend'],
  ])('inserts just the name in front of the argument in %j', (text, label) => {
    expect(ask(text).apply(label)).toBe(text.replaceAll('|', ''));
  });

  it.each([
    '@use ./base as sk|ills',
    '@use ./base as\n  |',
    '@use ./base |as x',
    '@context { @use ./base as | }',
  ])('offers no name behind the path of a @use: %j', (text) => {
    expect(ask(text).items).toEqual([]);
  });

  it('offers only entry names which can stand in a path', () => {
    const file = '@skills { "123": {} "true": {} "1ab": {} "a b": {} "ok": {} my-one: {} }\n';

    expect(ask(`${file}@extend skills.|`).labels).toEqual(['ok', 'my-one']);
  });

  it.each([
    '@use ./base as @|',
    '@use ./base@|',
    '@use ./base @id|',
    '@use ./base as a @id|entity { a: 1 }',
    '@context { @use ./base @hea|der "T" }',
  ])('offers no directive in %j', (text) => {
    expect(ask(text).items).toEqual([]);
  });

  it.each(['@meta { |"id": "a" }', '@meta {\n  |\'id\': "a"\n}'])(
    'counts a quoted name behind the cursor as a field of %j',
    (text) => {
      const { labels } = ask(text);

      expect(labels).toContain('syntax');
      expect(labels).not.toContain('id');
    }
  );

  it('inserts only the name in front of a line which ends with a CR alone', () => {
    expect(ask('@me|\r@identity {}').items[0]?.isSnippet).toBe(false);
  });

  it('answers a file of 2,000 lines fast', () => {
    const skill = '  s: {\n    description: "a"\n    content: """\n    b\n    """\n  }\n';
    const file = `@skills {\n${skill.repeat(333)}}\n`;
    const places = ['@|', '@skills {\n  a: {\n    |', '@extend skills.|', '@meta { syntax: |'];
    const started = performance.now();
    for (const place of places) ask(file + place);

    // Far above the measured time, so that a slow machine does not fail it
    expect(performance.now() - started).toBeLessThan(4000);
  });
});
