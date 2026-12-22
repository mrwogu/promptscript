import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasWrittenLocField, type ValueNode } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('a loc key written over a text value', () => {
  it.each([
    'standards.a { loc: { file: "other.prs", line: 1, column: 1 } }',
    'standards.a { loc!: { file: "other.prs", line: 1, column: 1 } }',
    'standards.a.loc { file: "other.prs" line: 1 column: 1 }',
  ])('should keep the position of the text with @extend %s', async (extension) => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-text-position-'));
    directories.push(root);
    const entry = join(root, 'project.prs');
    writeFileSync(
      entry,
      `@meta { id: "t" syntax: "1.4.0" }
@standards {
  a: """
plain
  """
}
@extend ${extension}
`
    );
    const resolver = new Resolver({ registryPath: root, projectRoot: root });

    const result = await resolver.resolve(entry);

    expect(result.errors).toEqual([]);
    expect(result.ast?.blocks[0]?.content).toMatchObject({
      properties: { a: { loc: { file: entry, line: 4 } } },
    });
  });
});

describe('an object shaped like a text value', () => {
  const written = 'loc: { file: "other.prs", line: 1, column: 1 }';
  it.each([
    [
      'a new key',
      ['b'],
      `@standards { a: "x" }\n@extend standards.b { type: "TextContent" value: "X" ${written} }`,
    ],
    [
      'a new path',
      ['m', 'k'],
      `@standards { a: "x" }\n@extend standards.m.k { type: "TextContent" value: "X" ${written} }`,
    ],
    [
      'a type added later',
      ['a'],
      `@standards { a: { value: "X", ${written} } }\n@extend standards.a { type: "TextContent" }`,
    ],
    [
      'a type and a loc added later',
      ['a'],
      `@standards { a: { value: "X" } }\n@extend standards.a { type: "TextContent" ${written} }`,
    ],
    [
      'a loc added later',
      ['a'],
      `@standards { a: { type: "TextContent", value: "X" } }\n@extend standards.a { ${written} }`,
    ],
  ])('should keep its written fields with %s', async (_name, path, source) => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-text-position-'));
    directories.push(root);
    const entry = join(root, 'project.prs');
    writeFileSync(entry, `@meta { id: "t" syntax: "1.4.0" }\n${source}\n`);
    const resolver = new Resolver({ registryPath: root, projectRoot: root });

    const result = await resolver.resolve(entry);

    expect(result.errors).toEqual([]);
    const body = result.ast?.blocks[0]?.canonicalBody;
    let node: ValueNode | undefined;
    for (const name of path) {
      const fields = node?.type === 'ObjectValueNode' ? node.fields : (body?.entries ?? []);
      const found = fields.find((field) => 'name' in field && field.name === name);
      node = found && 'value' in found ? found.value : undefined;
    }
    expect(hasWrittenLocField(node)).toBe(true);
  });
});
