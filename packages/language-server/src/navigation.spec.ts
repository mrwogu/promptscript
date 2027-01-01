import { describe, expect, it } from 'vitest';
import { definitionsAt, readNavigation, referencesAt, type Navigation } from './navigation.js';

const FILE = `@inherit ./parent
@use ./base as b
@standards {
  code: {
    style: "clean"
  }
}
@skills {
  @use ./phases/one
  review: {
    description: "Review"
  }
}
@extend standards.code {
  style: "strict"
}
@extend skills.review {
  description: "Look"
}
@extend b.identity {
  role: "x"
}
@override standards.code.style {
  "new"
}
`;

/** The places as "line:word". */
const cut = ({ text }: Navigation, places: readonly { start: number; end: number }[]): string[] =>
  places.map(
    ({ start, end }) => `${text.slice(0, start).split('\n').length}:${text.slice(start, end)}`
  );

/** The offset inside of `word` in the first line which holds `line`. */
const at = (text: string, line: string, word: string): number =>
  text.indexOf(word, text.indexOf(line)) + 1;

describe('readNavigation', () => {
  it('finds the paths of all imports in source order', () => {
    const read = readNavigation(FILE);

    expect(cut(read, read.imports)).toEqual(['1:./parent', '2:./base', '9:./phases/one']);
    expect(read.complete).toBe(true);
  });

  it('finds an import in the body of @extend and @override', () => {
    const read = readNavigation('@extend a {\n  @use ./x\n}\n@override b {\n  @use ./y\n}\n');

    expect(cut(read, read.imports)).toEqual(['2:./x', '5:./y']);
  });

  it.each([
    ['a block', '@extend standards.code', 'standards', ['3:standards']],
    ['a field', '@extend standards.code', 'code', ['4:code']],
    ['a nested field', '@override standards', 'style', ['5:style']],
    ['a skill', '@extend skills.review', 'review', ['10:review']],
    ['an alias', '@extend b.identity', 'b.', ['2:b']],
    ['a block of an imported file', '@extend b.identity', 'identity', []],
    ['a name which is the definition', '@standards {', 'standards', ['3:standards']],
    ['a value', '  description: "Review"', 'Review', []],
  ])('leads to %s', (_, line, word, places) => {
    const read = readNavigation(FILE);

    expect(cut(read, definitionsAt(read, at(FILE, line, word)))).toEqual(places);
  });

  it('leads to every block with the name, also under its other name', () => {
    const text =
      '@shortcuts {\n  a: "x"\n}\n@commands {\n  b: "y"\n}\n@extend commands.a {\n  c: 1\n}\n';
    const read = readNavigation(text);

    expect(cut(read, definitionsAt(read, at(text, '@extend', 'commands')))).toEqual([
      '1:shortcuts',
      '4:commands',
    ]);
    expect(cut(read, definitionsAt(read, at(text, '@extend', 'a {')))).toEqual(['2:a']);
  });

  it('reads one name alone as a block, also when an alias has this name', () => {
    const text = '@use ./x as notes\n@notes {\n  a: 1\n}\n@extend notes {\n  a: 2\n}\n';
    const read = readNavigation(text);

    expect(cut(read, definitionsAt(read, at(text, '@extend', 'notes')))).toEqual(['2:notes']);
  });

  it.each([
    ['agents.dev.tools', 'dev', '2:dev'],
    ['dev.tools', 'dev', '2:dev'],
    ['dev.tools', 'tools', '3:tools'],
    ['agents.team.lead.tools', 'lead', '5:"team.lead"'],
    ['agents.team.lead.tools', 'tools', '6:tools'],
  ])('finds the agent of @extend %s at %s', (target, word, place) => {
    const text = `@agents {
  dev: {
    tools: ["Read"]
  }
  "team.lead": {
    tools: ["Read"]
  }
}
@extend ${target} {
  a: 1
}
`;
    const read = readNavigation(text);

    expect(cut(read, definitionsAt(read, at(text, '@extend', word)))).toEqual([place]);
  });

  it('reads the other name of a block before the name of an agent', () => {
    const text = '@commands { a: "x" }\n@agents { commands: {} }\n@extend commands { b: "y" }\n';
    const read = readNavigation(text);

    expect(cut(read, definitionsAt(read, at(text, '@extend', 'commands')))).toEqual(['1:commands']);
  });

  it.each(['constructor', '__proto__'])('reads an own block with the name %s', (name) => {
    const text = `@${name} { x: 1 }\n@extend ${name}.x {}\n`;
    const read = readNavigation(text);

    expect(cut(read, definitionsAt(read, at(text, '@extend', '.x')))).toEqual(['1:x']);
  });

  it('leaves out a target which is broken in the middle', () => {
    const read = readNavigation('@extend agents."x" code : {');

    expect(read.names).toEqual([]);
  });

  it('finds all references of a name', () => {
    const read = readNavigation(FILE);
    const offset = at(FILE, '  code: {', 'code');

    expect(cut(read, referencesAt(read, offset, true))).toEqual(['4:code', '14:code', '23:code']);
    expect(cut(read, referencesAt(read, offset, false))).toEqual(['14:code', '23:code']);
    expect(referencesAt(read, FILE.length, true)).toEqual([]);
  });

  it('does not mix fields with the same name of two blocks', () => {
    const text = '@a {\n  x: 1\n}\n@b {\n  x: 1\n}\n@extend b.x {\n  y: 1\n}\n';
    const read = readNavigation(text);

    expect(cut(read, referencesAt(read, at(text, '@a', 'x'), true))).toEqual(['2:x']);
  });

  it('reads the known part of a target which is not finished', () => {
    const read = readNavigation('@standards {\n  a: 1\n}\n@extend standards.\n@extend\n');

    expect(cut(read, read.names)).toEqual(['1:standards', '2:a', '4:standards']);
  });
});

describe('readNavigation of a broken text', () => {
  // The block has no "{", so the parser does not see its fields
  const broken = FILE.replaceAll('@standards {', '# new\n@standards');

  it('keeps the names behind the mistake at their new place', () => {
    const good = readNavigation(FILE);

    const alone = readNavigation(broken);
    const read = readNavigation(broken, good);

    expect(alone.complete).toBe(false);
    expect(definitionsAt(alone, at(broken, '@extend standards', 'code'))).toEqual([]);
    const found = definitionsAt(read, at(broken, '@extend standards', 'code'));
    expect(cut(read, found)).toEqual(['5:code']);
    expect(cut(alone, alone.imports)).toEqual(['1:./parent', '2:./base']);
    expect(cut(read, read.imports)).toEqual(['1:./parent', '2:./base', '10:./phases/one']);
  });

  it('keeps an import in the first line below new lines', () => {
    const good = readNavigation('@use ./base\n');

    const read = readNavigation('@bad { na }\n@use ./base\n', good);

    expect(cut(read, read.imports)).toEqual(['2:./base']);
  });

  it('drops an old name whose text has changed', () => {
    const good = readNavigation('@a {\n  one: 1\n}\n@extend a.one {\n  b: 1\n}\n');

    const read = readNavigation('@a {\n  onetwo\n}\n@extend a.one {\n  b: 1\n}\n', good);

    expect(cut(read, read.names)).toEqual(['1:a', '4:a', '4:one']);
  });

  it.each([
    ['a comment', '@bad { na }\n# '],
    ['a text', '@bad { na }\n@b {\n  """"\n'],
  ])('forgets the names and imports which are in %s now', (_, before) => {
    // The quotes in the comment close the text
    const text = '@skills { review: {} } @use ./base\n@extend skills.review {}\n# """"\n';
    const good = readNavigation(text);

    const changed = before + text;
    const read = readNavigation(changed, good);

    expect(good.imports).toHaveLength(1);
    expect(definitionsAt(read, at(changed, '@extend', 'review'))).toEqual([]);
    expect(read.imports).toEqual([]);
  });

  it('forgets a field when the block around it is gone', () => {
    const text = '@skills {\n  review: {}\n}\n@extend skills.review {\n}\n';
    const good = readNavigation(text);

    const changed = `na\n# ${text}`;
    const read = readNavigation(changed, good);

    expect(definitionsAt(read, at(changed, '@extend', 'review'))).toEqual([]);
  });

  it('reads a target behind an alias which the parser left out', () => {
    const rest = '@use ./base as b\n@extend b.identity {}\n';
    const good = readNavigation(`@a {}\n${rest}`);

    const text = `@a\n${rest}`;
    const read = readNavigation(text, good);

    expect(cut(read, definitionsAt(read, at(text, '@extend', 'b.')))).toEqual(['2:b']);
  });

  it('reads the target of an agent which the parser left out', () => {
    const rest = '\n  dev: { tools: [] }\n}\n@extend dev.tools {}\n';
    const good = readNavigation(`@agents {${rest}`);

    const text = `@agents${rest}`;
    const read = readNavigation(text, good);

    expect(cut(read, definitionsAt(read, at(text, '@extend', 'dev')))).toEqual(['2:dev']);
  });

  it('reads a target as a block when its alias is gone', () => {
    const good = readNavigation('@a {}\n@use ./base as b\n@b { x: 1 }\n@extend b.x {}\n');

    const text = '@a {}\n@b { x: 1 }\n@extend b.x {}\n@c\n';
    const read = readNavigation(text, good);

    expect(cut(read, definitionsAt(read, at(text, '@extend', 'b.')))).toEqual(['2:b']);
  });

  it('forgets a field which is below another block now', () => {
    const good = readNavigation('@a {\n  x: 1\n}\n@extend a.x {}\n');

    const text = '@a {\n}\n@b\n  x: 1\n}\n@extend a.x {}\n';
    const read = readNavigation(text, good);

    expect(definitionsAt(read, at(text, '@extend', '.x'))).toEqual([]);
  });

  it.each(['@use ./one', '@ use ./one', '@ header "T"'])('keeps a field below %s', (inside) => {
    const good = readNavigation(`@a {\n  ${inside}\n  x: 1\n}\n@extend a.x {}\n`);

    const text = `@a\n  ${inside}\n  x: 1\n}\n@extend a.x {}\n`;
    const read = readNavigation(text, good);

    expect(cut(read, definitionsAt(read, at(text, '@extend', '.x')))).toEqual(['3:x']);
  });

  it('forgets an import whose line has another start', () => {
    const good = readNavigation('@a {\n}\n@use ./base\n');

    expect(readNavigation('@a {\n}\n@us ./base\n', good).imports).toEqual([]);
  });

  it('keeps no name more than once for the fields below it', () => {
    const name = 'n'.repeat(5000);
    const fields = Array.from({ length: 500 }, (_, i) => `f${i}: 1`).join('\n');
    const text = `@a {\n${name}: {\n${fields}\n}\n}\n`;

    const { keys, names } = readNavigation(text);

    expect(names).toHaveLength(502);
    expect([...keys.keys()].join('').length).toBeLessThan(2 * text.length);
  });

  it('leaves out a target with very many names', () => {
    const targetOf = (count: number): string =>
      `@extend ${new Array(count).fill('a').join('.')} {\n}\n`;

    expect(readNavigation(targetOf(100)).names).toHaveLength(100);
    expect(readNavigation(targetOf(101)).names).toEqual([]);
    expect(readNavigation(targetOf(30_000)).names).toEqual([]);
  });

  it('has each name once', () => {
    const good = readNavigation(FILE);

    const read = readNavigation(`${FILE}@re {\n  na\n}\n`, good);

    expect(read.names.slice(0, -1)).toEqual(good.names);
  });
});
