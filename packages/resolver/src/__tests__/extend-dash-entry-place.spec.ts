import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { ObjectContent, ValueNode } from '@promptscript/core';
import { parseOrThrow } from '@promptscript/parser';
import { applyExtends } from '../extensions.js';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }\n';
const directories: string[] = [];

afterAll(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** The file and line of each string of the resolved project, by its value. */
async function places(files: Record<string, string>): Promise<Record<string, string>> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-entry-places-'));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(root, name), content);
  }
  const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });
  const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));
  expect(errors).toEqual([]);

  const found: Record<string, string> = {};
  const collect = (node: ValueNode): void => {
    if (node.type === 'ObjectValueNode') node.fields.forEach((field) => collect(field.value));
    else if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
    else if (node.type === 'ScalarValueNode') {
      found[String(node.value)] = `${basename(node.loc.file)}:${node.loc.line}`;
    }
  };
  for (const block of canonicalAst!.blocks) {
    for (const entry of block.body.entries) {
      if (entry.type === 'FieldEntry') collect(entry.value);
    }
  }
  return found;
}

const statement = (path: string): string => `@extend ${path} {
  - "entry"
  items: {
    k: "value"
  }
}
`;

describe('a list entry next to `items` has the line of its statement', () => {
  it.each([
    ['a map', '{ b: "base" }'],
    ['a map with an `items` map', '{\n    items: {\n      m: "base"\n    }\n  }'],
    ['a map with an `items` list', '{ items: ["base"] }'],
    ['a map with an `items` string', '{ items: "base" }'],
    ['a map with an `items` text', '{ items: """base""" }'],
    ['a map without the name', '{ }'],
  ])('when the base is %s', async (_name, base) => {
    const found = await places({
      'project.prs': `${META}@inherit ./b\n${statement('standards.a')}`,
      'b.prs': `${META}@standards {\n  a: ${base}\n}\n`,
    });

    expect(found['entry']).toBe('project.prs:4');
    expect(found['value']).toBe('project.prs:6');
  });

  it('keeps the lines of the base map', async () => {
    const found = await places({
      'project.prs': `${META}@inherit ./b\n${statement('standards.a')}`,
      'b.prs': `${META}@standards {\n  a: {\n    items: {\n      m: "base"\n    }\n  }\n}\n`,
    });

    expect(found['base']).toBe('b.prs:5');
  });

  it.each([
    ['@use', '@use ./b', 'standards.a'],
    ['an alias', '@use ./b as al', 'al.standards.a'],
  ])('through %s', async (_name, head, path) => {
    const found = await places({
      'project.prs': `${META}${head}\n${statement(path)}`,
      'b.prs': `${META}@standards {\n  a: { b: "base" }\n}\n`,
    });

    expect(found['entry']).toBe('project.prs:4');
    expect(found['value']).toBe('project.prs:6');
  });

  it.each([
    ['context', '@context {\n  a: { b: "base" }\n}', 'context.a'],
    ['agents', '@agents {\n  r: { description: "d" content: "c" }\n}', 'agents.r.a'],
    [
      'skill metadata',
      '@skills {\n  y: { description: "d" content: "c" metadata: { a: { b: "base" } } }\n}',
      'skills.y.metadata.a',
    ],
  ])('in %s', async (_name, block, path) => {
    const found = await places({
      'project.prs': `${META}@inherit ./b\n${statement(path)}`,
      'b.prs': `${META}${block}\n`,
    });

    expect(found['entry']).toBe('project.prs:4');
    expect(found['value']).toBe('project.prs:6');
  });

  it('after a second @extend', async () => {
    const second = '@extend standards.a {\n  - "later"\n  items: {\n    j: "more"\n  }\n}\n';

    const found = await places({
      'project.prs': `${META}@inherit ./b\n${statement('standards.a')}${second}`,
      'b.prs': `${META}@standards {\n  a: { b: "base" }\n}\n`,
    });

    expect(found['entry']).toBe('project.prs:4');
    expect(found['value']).toBe('project.prs:6');
    expect(found['later']).toBe('project.prs:10');
    expect(found['more']).toBe('project.prs:12');
  });
});

describe('dash entries next to `items` in a skill value', () => {
  it.each([
    ['a map', '{ z: "0" }', ['entry', { k: 'value' }]],
    ['an `items` map', '{ items: { m: "0" } }', ['entry', { m: '0', k: 'value' }]],
  ])('are kept on %s', async (_name, base, expected) => {
    const skill = `@skills {\n  y: { description: "d" content: "c" metadata: { n: ${base} } }\n}\n`;
    const source = `${META}${skill}${statement('skills.y.metadata.n')}`;

    const { properties } = applyExtends(parseOrThrow(source)).blocks[0]!.content as ObjectContent;

    expect(properties['y']).toMatchObject({ metadata: { n: { items: expected } } });
  });
});

describe('list entries next to fields of a text have the line of their statement', () => {
  const written = (path: string): string => `@extend ${path} {
  - "entry"
  items: { k: "value" }
}
`;
  const base = (fields: string): string =>
    `${META}@standards { c: { n: """T""" } }\n@extend standards.c.n { ${fields} }\n`;

  it.each([
    ['@inherit', '@inherit ./b', 'standards.c.n', {}],
    ['@use', '@use ./b', 'standards.c.n', {}],
    ['an alias', '@use ./b as al', 'al.standards.c.n', {}],
    ['a middle file', '@inherit ./mid', 'standards.c.n', { 'mid.prs': `${META}@inherit ./b\n` }],
  ])('through %s', async (_name, head, path, middle) => {
    for (const fields of ['items: { q: "1" }', 'z: "1"']) {
      const found = await places({
        'project.prs': `${META}${head}\n${written(path)}`,
        'b.prs': base(fields),
        ...middle,
      });

      expect(found['entry']).toBe('project.prs:4');
      expect(found['value']).toBe('project.prs:5');
    }
  });
});

describe('an empty list or map written over an `items` map', () => {
  it.each([
    ['items: []', []],
    ['items: {}', { base: 'B' }],
    ['- "entry"\n  items: []', ['entry']],
    ['- "entry"\n  items: {}', ['entry', { base: 'B' }]],
  ])('resolves %j', async (body, expected) => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-empty-items-'));
    directories.push(root);
    const source = `${META}@standards {\n  a: { items: { base: "B" } }\n}\n@extend standards.a {\n  ${body}\n}\n`;
    writeFileSync(join(root, 'project.prs'), source);
    const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });

    const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));

    expect(errors).toEqual([]);
    const content = canonicalAst!.blocks[0]!.content as ObjectContent;
    expect(content.properties['a']).toEqual({ items: expected });
  });
});
