import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { ValueNode } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const directories: string[] = [];

afterAll(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** The place of each string in the first block of the resolved project. */
async function places(files: Record<string, string>, syntax: string): Promise<string[]> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-equal-entry-'));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(root, name), `@meta { id: "t" syntax: "${syntax}" }\n${content}`);
  }
  const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });
  const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));
  expect(errors).toEqual([]);

  const found: string[] = [];
  const collect = (node: ValueNode): void => {
    if (node.type === 'ObjectValueNode') node.fields.forEach((field) => collect(field.value));
    else if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
    else if (node.type === 'ScalarValueNode') {
      found.push(`${String(node.value)} ${basename(node.loc.file)}:${node.loc.line}`);
    }
  };
  for (const entry of canonicalAst!.blocks[0]!.body.entries) {
    if (entry.type === 'FieldEntry' || entry.type === 'ListEntry') collect(entry.value);
  }
  return found.sort();
}

const FORMS: [string, (entries: string) => string][] = [
  ['dash entries', (entries) => entries],
  ['a field', (entries) => `list: [${entries.replaceAll('- ', '').replace('\n', ', ')}]`],
  [
    'a nested field',
    (entries) => `n: { list: [${entries.replaceAll('- ', '').replace('\n', ', ')}] }`,
  ],
];
const SYNTAXES = ['1.4.0', '1.6.0'];

describe('a joined entry keeps the line of the local file', () => {
  it.each(FORMS)('in %s', async (_name, form) => {
    const local = `@standards {\n${form('- "both"\n- "local"')}\n}\n`;
    const imported = `@standards {\n${form('- "imported"\n- "both"')}\n}\n`;

    for (const syntax of SYNTAXES) {
      for (const statement of ['@use ./base', '@inherit ./base']) {
        const after = await places(
          { 'project.prs': `${local}${statement}\n`, 'base.prs': imported },
          syntax
        );
        const before = await places(
          { 'project.prs': `${statement}\n${local}`, 'base.prs': imported },
          syntax
        );

        expect(after.find((place) => place.startsWith('both'))).toBe('both project.prs:3');
        expect(before.find((place) => place.startsWith('both'))).toBe('both project.prs:4');
        expect(after.filter((place) => place.startsWith('imported base.prs'))).toHaveLength(1);
      }
    }
  });

  it('through two imports', async () => {
    const found = await places(
      {
        'project.prs': '@restrictions {\n- "both"\n}\n@use ./one\n@use ./two\n',
        'one.prs': '@restrictions {\n- "both"\n- "imports"\n}\n',
        'two.prs': '@restrictions {\n- "imports"\n- "both"\n}\n',
      },
      '1.6.0'
    );

    expect(found).toEqual(['both project.prs:3', 'imports two.prs:3']);
  });

  it('when an @extend writes the entry', async () => {
    for (const statement of ['@use ./base', '@inherit ./base']) {
      const found = await places(
        {
          'project.prs': `${statement}\n@extend restrictions {\n- "both"\n}\n`,
          'base.prs': '@restrictions {\n- "imported"\n- "both"\n}\n',
        },
        '1.6.0'
      );

      expect(found).toEqual(['both project.prs:4', 'imported base.prs:3']);
    }
  });
});
