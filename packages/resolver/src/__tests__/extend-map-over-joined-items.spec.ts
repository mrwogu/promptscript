import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { ObjectContent, ValueNode } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }\n';
const directories: string[] = [];

afterAll(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const STATEMENTS = {
  entry: '  - "e1"\n  items: { k: "K" }',
  second: '  - "e2"\n  items: { m: "M" }',
  map: '  items: { j: "J" }',
  emptyMap: '  items: {}',
  entryEmptyMap: '  - "e4"\n  items: {}',
  text: '  items: """N"""',
  entryText: '  - "e6"\n  items: """O"""',
  list: '  items: ["y"]',
  replace: '  items!: { r: "R" }',
  replaceText: '  items!: """R"""',
  newBase: '  items: { base: "NEW" }',
  pathMap: '  p: "P"',
  pathList: '  - "y"',
  entryAlone: '  - "e3"',
  otherMap: '  items: { m: "M" }',
  newEntry: '  - "e5"\n  items: { q: "NEW" }',
};
type Statement = keyof typeof STATEMENTS;

const BLOCKS = {
  standards: {
    base: (value: string): string => `@standards {\n  n: ${value}\n}\n`,
    path: 'standards.n',
  },
  skills: {
    base: (value: string): string =>
      `@skills {\n  y: { description: "Y" content: "c" metadata: { n: ${value} } }\n}\n`,
    path: 'skills.y.metadata.n',
  },
};
type Block = keyof typeof BLOCKS;
const MODES = ['one file', '@inherit', '@use with an alias', 'a file in the middle'] as const;

function project(
  block: Block,
  mode: (typeof MODES)[number],
  base: string,
  chain: Statement[]
): Record<string, string> {
  const { base: declare, path } = BLOCKS[block];
  const target = mode === '@use with an alias' ? `al.${path}` : path;
  const statements = chain.map((name) => {
    const at = name.startsWith('path') ? `${target}.items` : target;
    return `@extend ${at} {\n${STATEMENTS[name]}\n}\n`;
  });
  if (mode === 'one file') return { 'project.prs': META + declare(base) + statements.join('') };
  if (mode === 'a file in the middle') {
    return {
      'project.prs': `${META}@inherit ./mid\n${statements.slice(1).join('')}`,
      'mid.prs': `${META}@inherit ./b\n${statements[0]}`,
      'b.prs': META + declare(base),
    };
  }
  const link = mode === '@inherit' ? '@inherit ./b' : '@use ./b as al';
  return {
    'project.prs': `${META}${link}\n${statements.join('')}`,
    'b.prs': META + declare(base),
  };
}

/** The value of `n`, and the file of each string in its `items`. */
async function resolve(
  block: Block,
  files: Record<string, string>
): Promise<{ value: unknown; places: Record<string, string> }> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-joined-items-'));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(root, name), content);
  }
  const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });
  const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));
  expect(errors).toEqual([]);

  const resolved = canonicalAst!.blocks.find((candidate) => candidate.name === block)!;
  const { properties } = resolved.content as ObjectContent;
  const value =
    block === 'skills'
      ? (properties['y'] as unknown as { metadata: { n: unknown } }).metadata.n
      : properties['n'];

  const places: Record<string, string> = {};
  const collect = (node: ValueNode): void => {
    if (node.type === 'ObjectValueNode') node.fields.forEach((field) => collect(field.value));
    else if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
    else if (node.type === 'ScalarValueNode') {
      places[String(node.value)] = basename(node.loc.file);
    }
  };
  for (const entry of resolved.body.entries) {
    if (entry.type === 'FieldEntry') collect(entry.value);
  }
  const plain = JSON.parse(
    JSON.stringify(value, (key, field: unknown) => (key === 'loc' ? undefined : field))
  ) as unknown;
  return { value: plain, places };
}

const text = (value: string): object => ({ type: 'TextContent', value });

const CASES: [string, string, Statement[], unknown][] = [
  ['a map', '{ items: { q: "Q" } }', ['entry', 'map'], ['e1', { q: 'Q', k: 'K', j: 'J' }]],
  [
    'a map, map first',
    '{ items: { q: "Q" } }',
    ['map', 'entry'],
    ['e1', { q: 'Q', j: 'J', k: 'K' }],
  ],
  [
    'two entries',
    '{ items: { q: "Q" } }',
    ['entry', 'second', 'map'],
    ['e1', 'e2', { q: 'Q', k: 'K', m: 'M', j: 'J' }],
  ],
  ['an empty map', '{ items: { q: "Q" } }', ['entry', 'emptyMap'], ['e1', { q: 'Q', k: 'K' }]],
  ['a list after it', '{ items: { q: "Q" } }', ['entry', 'list'], ['e1', 'y', { q: 'Q', k: 'K' }]],
  [
    'a map after a text entry',
    '{ items: { q: "Q" } }',
    ['entry', 'entryText', 'map'],
    ['e1', 'e6', text('O'), { q: 'Q', k: 'K', j: 'J' }],
  ],
  ['an entry alone, then a map', '{ items: { q: "Q" } }', ['entryAlone', 'map'], { j: 'J' }],
  [
    'an entry alone, then two maps',
    '{ b: "B" }',
    ['entryAlone', 'map', 'otherMap'],
    { j: 'J', m: 'M' },
  ],
  [
    'an entry alone, then an entry with a map',
    '{ items: { q: "OLD" } }',
    ['entryAlone', 'newEntry'],
    ['e3', 'e5', { q: 'NEW' }],
  ],
  ['a list of the author', '{ items: ["L"] }', ['map'], { j: 'J' }],
  [
    'a list of the author with a map at its end',
    '{ items: ["L", { m: "M" }] }',
    ['map'],
    ['L', { m: 'M', j: 'J' }],
  ],
  [
    'a list of the author with a string at its end',
    '{ items: [{ m: "M" }, "L"] }',
    ['map'],
    { j: 'J' },
  ],
  [
    'a list of the author with two maps',
    '{ items: [{ m: "M" }, { n: "N" }] }',
    ['map'],
    { j: 'J' },
  ],
  [
    'an entry alone over a list which ends with a map',
    '{ items: ["A", { base: "OLD" }] }',
    ['entryAlone', 'newBase'],
    ['A', 'e3', { base: 'NEW' }],
  ],
  [
    'a map by the path of `items`',
    '{ items: { q: "Q" } }',
    ['entry', 'pathMap'],
    ['e1', { q: 'Q', k: 'K', p: 'P' }],
  ],
  ['a list of entries only', '{ b: "B" }', ['entryEmptyMap', 'map'], { j: 'J' }],
];

const TEXT_CASES: [string, Statement[], unknown][] = [
  ['an empty map', ['entryEmptyMap'], ['e4', text('T')]],
  ['a text', ['entryText'], ['e6', text('T\n\nO')]],
  ['a text and a later text', ['entryText', 'text'], ['e6', text('T\n\nO\n\nN')]],
  [
    'an entry alone and a later text',
    ['entryText', 'entryAlone', 'text'],
    ['e6', 'e3', text('T\n\nO\n\nN')],
  ],
];

/** A skill map replaces a text, so only a standards map keeps it next to its fields. */
const afterMap = (block: Block, fields: Record<string, string>): unknown => [
  'e1',
  block === 'standards' ? { type: 'MixedContent', text: text('T'), properties: fields } : fields,
];

describe.each(Object.keys(BLOCKS) as Block[])('a map over a joined `items` list: %s', (block) => {
  describe.each(MODES)('in %s', (mode) => {
    it.each(CASES)('merges or replaces %s', async (_name, base, chain, items) => {
      const { value } = await resolve(block, project(block, mode, base, chain));

      expect((value as { items: unknown }).items).toEqual(items);
    });

    it.each(TEXT_CASES)('keeps an `items` text below %s', async (_name, chain, items) => {
      const { value } = await resolve(block, project(block, mode, '{ items: """T""" }', chain));

      expect((value as { items: unknown }).items).toEqual(items);
    });
  });

  it.each([
    ['a map', ['entry'] as Statement[], { k: 'K' }],
    ['two maps', ['entry', 'map'] as Statement[], { k: 'K', j: 'J' }],
  ])('merges %s written over an `items` text', async (_name, chain, fields) => {
    const files = project(block, '@inherit', '{ items: """T""" }', chain);

    const { value } = await resolve(block, files);

    expect((value as { items: unknown }).items).toEqual(afterMap(block, fields));
  });

  it('gives each value the file of its statement', async () => {
    const files = project(block, 'a file in the middle', '{ items: { q: "Q" } }', ['entry', 'map']);

    const { places } = await resolve(block, files);

    expect(places).toMatchObject({
      Q: 'b.prs',
      K: 'mid.prs',
      e1: 'mid.prs',
      J: 'project.prs',
    });
  });
});

describe('a replacement of a joined `items` list', () => {
  const base = '{ items: { q: "Q" } }';

  it.each(MODES)('takes its place in %s', async (mode) => {
    const files = project('standards', mode, base, ['entry', 'replace']);

    const { value } = await resolve('standards', files);

    expect((value as { items: unknown }).items).toEqual({ r: 'R' });
  });

  it.each([
    ['a text with `!`', '@extend standards.n {\n  items!: """R"""\n}\n', text('R')],
    ['an override of the value', '@override standards.n.items {\n  r: "R"\n}\n', { r: 'R' }],
  ])('takes the place with %s', async (_name, statement, expected) => {
    const files = project('standards', 'one file', base, ['entry']);
    files['project.prs'] += statement;

    const { value } = await resolve('standards', files);

    expect((value as { items: unknown }).items).toEqual(expected);
  });
});

describe('a joined `items` list after other statements', () => {
  it('takes a map after a root @extend with a list', async () => {
    const files = project('standards', '@inherit', '{ items: { q: "Q" } }', ['entry']);
    files['project.prs'] +=
      '@extend standards {\n  n: { items: ["x"] }\n}\n@extend standards {\n  n: { items: { j: "J" } }\n}\n';

    const { value } = await resolve('standards', files);

    expect((value as { items: unknown }).items).toEqual(['e1', 'x', { q: 'Q', k: 'K', j: 'J' }]);
  });

  it('takes a list by the path of `items` of a skill in front of its map', async () => {
    const files = project('skills', '@inherit', '{ items: { q: "Q" } }', [
      'entry',
      'pathList',
      'map',
    ]);

    const { value } = await resolve('skills', files);

    expect((value as { items: unknown }).items).toEqual(['e1', 'y', { q: 'Q', k: 'K', j: 'J' }]);
  });

  it('takes a map over @inherit with params', async () => {
    const files = {
      'project.prs': `${META}@inherit ./b(p: "P")\n@extend standards.n {\n  items: { j: "J" }\n}\n`,
      'b.prs':
        '@meta { id: "b" syntax: "1.6.0" params: { p: string } }\n@standards {\n  n: { items: ["A", { q: {{p}} }] }\n}\n',
    };

    const { value } = await resolve('standards', files);

    expect((value as { items: unknown }).items).toEqual(['A', { q: 'P', j: 'J' }]);
  });
});
