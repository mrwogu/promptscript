import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ObjectContent, Program } from '@promptscript/core';
import { parseOrThrow } from '@promptscript/parser';
import { applyExtends } from '../extensions.js';
import { Resolver } from '../resolver.js';

const BASE = `@standards {
  list: ["a"]
  n: { items: ["a"] deep: { list: ["a"] } }
}
`;
const directories: string[] = [];

afterAll(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const fieldsOf = (ast: Program): ObjectContent['properties'] =>
  (ast.blocks[0]!.content as ObjectContent).properties;

describe('dash entries of an @extend whose path names a list', () => {
  it.each([
    ['a field of the block', 'list', '- "z"', { list: ['a', 'z'] }],
    ['a field called `items`', 'n.items', '- "z"', { n: { items: ['a', 'z'] } }],
    ['a deep field', 'n.deep.list', '- "z"\n  - "w"', { n: { deep: { list: ['a', 'z', 'w'] } } }],
    ['an entry which is there', 'list', '- "a"\n  - "z"', { list: ['a', 'z'] }],
    ['no entries', 'list', '', { list: ['a'] }],
  ])('are added to %s', (_name, path, body, expected) => {
    const ast = parseOrThrow(`${BASE}@extend standards.${path} {\n  ${body}\n}`);

    expect(fieldsOf(applyExtends(ast))).toMatchObject(expected);
  });

  it.each([
    ['a field', '- "z"\n  k: "v"', { items: ['z'], k: 'v' }],
    ['a field `items`', '- "z"\n  items: ["w"]', { items: ['z', 'w'] }],
  ])('are an object next to %s, which replaces the list', (_name, body, expected) => {
    const ast = parseOrThrow(`${BASE}@extend standards.list {\n  ${body}\n}`);

    expect(fieldsOf(applyExtends(ast))['list']).toEqual(expected);
  });

  it.each([
    ['guards', 'g: { applyTo: ["*.ts"] }', 'g.applyTo', { g: { applyTo: ['*.ts', 'z'] } }],
    ['agents', 'r: { tools: ["Read"] }', 'r.tools', { r: { tools: ['Read', 'z'] } }],
  ])('are added in @%s', (block, fields, path, expected) => {
    const ast = parseOrThrow(`@${block} { ${fields} }\n@extend ${block}.${path} { - "z" }`);

    expect(fieldsOf(applyExtends(ast))).toMatchObject(expected);
  });

  it.each([
    ['dash entries', '- "a"', 'a base.prs:3'],
    ['dash entries next to a text', '"""Text"""\n  - "a"', 'a base.prs:4'],
    ['dash entries next to a field', '- "a"\n  k: "v"', 'a base.prs:3'],
    ['a field', 'items: ["a"]', 'a base.prs:3'],
    ['an entry which is written again', '- "y"\n  - "a"', 'a base.prs:4'],
  ])('have their own line when the block has %s', async (_name, body, kept) => {
    for (const statement of ['@inherit ./base', '@use ./base']) {
      const root = mkdtempSync(join(tmpdir(), 'promptscript-root-list-'));
      directories.push(root);
      const meta = '@meta { id: "t" syntax: "1.6.0" }\n';
      writeFileSync(join(root, 'base.prs'), `${meta}@restrictions {\n  ${body}\n}\n`);
      const entry = join(root, 'project.prs');
      const extend = '@extend restrictions.items {\n  - "y"\n  - "z"\n}\n';
      writeFileSync(entry, `${meta}${statement}\n${extend}`);
      const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });

      const { canonicalAst, errors } = await resolver.resolve(entry);

      expect(errors).toEqual([]);
      const nodes = canonicalAst!.blocks[0]!.body.entries.flatMap((item) => {
        if (item.type === 'ListEntry') return [item.value];
        const isItems = item.type === 'FieldEntry' && item.name === 'items';
        return isItems && item.value.type === 'ArrayValueNode'
          ? item.value.elements.map((element) => element.value)
          : [];
      });
      const places = nodes.map((node) =>
        node.type === 'ScalarValueNode'
          ? `${String(node.value)} ${node.loc.file.slice(root.length + 1)}:${node.loc.line}`
          : node.type
      );
      expect(places.sort()).toEqual([kept, 'y project.prs:4', 'z project.prs:5']);
    }
  });

  it('are added to an inherited list with the line of the entry', async () => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-list-path-'));
    directories.push(root);
    const meta = '@meta { id: "t" syntax: "1.6.0" }\n';
    writeFileSync(join(root, 'base.prs'), meta + BASE);
    const entry = join(root, 'project.prs');
    writeFileSync(entry, `${meta}@inherit ./base\n@extend standards.list {\n  - "y"\n  - "z"\n}\n`);
    const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });

    const { canonicalAst, errors } = await resolver.resolve(entry);

    expect(errors).toEqual([]);
    const field = canonicalAst!.blocks[0]!.body.entries.find(
      (item) => item.type === 'FieldEntry' && item.name === 'list'
    );
    const list = field?.type === 'FieldEntry' ? field.value : undefined;
    const elements = list?.type === 'ArrayValueNode' ? list.elements : [];
    const places = elements.map(({ value }) => [
      value.type === 'ScalarValueNode' && value.value,
      `${value.loc.file.slice(root.length + 1)}:${value.loc.line}`,
    ]);
    expect(places).toEqual([
      ['a', 'base.prs:3'],
      ['y', 'project.prs:4'],
      ['z', 'project.prs:5'],
    ]);
  });
});
