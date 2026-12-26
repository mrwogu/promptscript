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
    else if (node.type === 'ScalarValueNode' || node.type === 'TextValueNode') {
      found.push(`${String(node.value)} ${basename(node.loc.file)}:${node.loc.line}`);
    }
  };
  for (const entry of canonicalAst!.blocks[0]!.body.entries) {
    if (entry.type === 'FieldEntry' || entry.type === 'ListEntry') collect(entry.value);
    if (entry.type === 'TextEntry') {
      found.push(`${entry.text} ${basename(entry.loc.file)}:${entry.loc.line}`);
    }
  }
  return found.sort((a, b) => a.localeCompare(b));
}

const FORMS: [string, (entries: string) => string][] = [
  ['dash entries', (entries) => entries],
  ['a field', (entries) => `list: [${entries.replaceAll('- ', '').replaceAll('\n', ', ')}]`],
  [
    'a nested field',
    (entries) => `n: { list: [${entries.replaceAll('- ', '').replaceAll('\n', ', ')}] }`,
  ],
];
const SYNTAXES = ['1.4.0', '1.6.0'];

describe('a value which both files have keeps the line of the local file', () => {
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

  it.each([
    ['a list of texts', 'list: ["""both"""]'],
    ['a nested list of texts', 'n: { list: ["""both"""] }'],
    ['a list of maps with a text', 'list: [{ k: """both""" }]'],
  ])('once in %s', async (_name, field) => {
    const block = `@standards {\n${field}\n}\n`;

    for (const syntax of SYNTAXES) {
      for (const statement of ['@use ./base', '@inherit ./base']) {
        const files = { 'base.prs': block };
        const after = await places({ ...files, 'project.prs': `${block}${statement}\n` }, syntax);
        const before = await places({ ...files, 'project.prs': `${statement}\n${block}` }, syntax);

        expect(after).toEqual(['both project.prs:3']);
        expect(before).toEqual(['both project.prs:4']);
      }
    }
  });

  it.each([
    ['a plain value', 'k: "both"'],
    ['a text', 'k: """both"""'],
    ['a nested value', 'k: { deep: { k: "both" } }'],
    ['a nested text', 'k: { deep: { k: """both""" } }'],
  ])('in %s', async (_name, field) => {
    const local = `@standards {\n${field}\n}\n`;
    const imported = `@standards {\nother: "imported"\n${field}\n}\n`;

    for (const syntax of SYNTAXES) {
      for (const statement of ['@use ./base', '@inherit ./base', '@use ./base\n@use ./more']) {
        const files = { 'base.prs': imported, 'more.prs': imported };
        const after = await places({ ...files, 'project.prs': `${local}${statement}\n` }, syntax);
        const before = await places({ ...files, 'project.prs': `${statement}\n${local}` }, syntax);

        const line = statement.includes('\n') ? 5 : 4;
        expect(after.filter((place) => place.startsWith('both'))).toEqual(['both project.prs:3']);
        expect(before.filter((place) => place.startsWith('both'))).toEqual([
          `both project.prs:${line}`,
        ]);
      }
    }
  });

  it('in a text which the import joined with another one', async () => {
    const files = {
      'project.prs': '@inherit ./a\n@knowledge { """Shared""" }\n',
      'a.prs': '@use ./b\n\n@knowledge { """Shared""" }\n',
      'b.prs': '@knowledge { """Other""" }\n',
    };

    for (const syntax of SYNTAXES) {
      expect(await places(files, syntax)).toEqual(['Other b.prs:2', 'Shared project.prs:3']);
    }
  });

  it('in the fields of a skill', async () => {
    const skill = '@skills {\naudit: {\ndescription: "Audits"\ncontent: "Audit."\n}\n}\n';

    for (const project of [`${skill}@inherit ./base\n`, `@inherit ./base\n${skill}`]) {
      const first = project.startsWith('@skills') ? 4 : 5;
      const found = await places({ 'project.prs': project, 'base.prs': `\n\n${skill}` }, '1.6.0');

      expect(found).toEqual(
        expect.arrayContaining([`Audits project.prs:${first}`, `Audit. project.prs:${first + 1}`])
      );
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

  it.each([
    ['a string', '"written"'],
    ['a list', '["written"]'],
    ['an object', '{ key: "written" }'],
  ])('and `items` of a skill as %s keeps the line of its statement', async (_name, items) => {
    for (const [statement, path] of [
      ['@use ./base', 'skills.audit'],
      ['@use ./base as base', 'base.skills.audit'],
      ['@inherit ./base', 'skills.audit'],
    ] as const) {
      const root = await places(
        {
          'project.prs': `${statement}\n@extend ${path} {\n- "entry"\nitems: ${items}\n}\n`,
          'base.prs':
            '@skills {\naudit: { description: "Audits" content: "Audit." items: "old" }\n}\n',
        },
        '1.6.0'
      );

      expect(root.filter((place) => place.startsWith('written'))).toEqual([
        'written project.prs:5',
      ]);
    }
  });
});
