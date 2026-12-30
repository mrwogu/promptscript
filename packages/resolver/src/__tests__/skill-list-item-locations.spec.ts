import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { TEXT_PARTS, type ObjectValueNode } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('positions of skill values in a block which also has a list item', () => {
  it('should keep the item and place the frontmatter in the skill file', async () => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-skill-list-'));
    directories.push(root);
    const directory = join(root, '.promptscript', 'skills', 'r');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'SKILL.md'), '---\nname: r\ndescription: d\n---\nbody\n');
    writeFileSync(
      join(root, 'project.prs'),
      '@meta { id: "t" syntax: "1.4.0" }\n@skills {\n  r: {}\n  - "note"\n}\n'
    );
    const resolver = new Resolver({
      registryPath: root,
      projectRoot: root,
      localPath: join(root, '.promptscript'),
    });

    const result = await resolver.resolve(join(root, 'project.prs'));

    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({
      ast: {
        blocks: [
          {
            canonicalBody: {
              entries: [{ type: 'FieldEntry', name: 'r' }, { type: 'ListEntry' }],
            },
          },
        ],
      },
    });
  });
});

describe('raw frontmatter in which the .prs description replaced the one of SKILL.md', () => {
  it('should place the new description in the .prs file and the rest in SKILL.md', async () => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-skill-raw-'));
    directories.push(root);
    const directory = join(root, '.promptscript', 'skills', 'r');
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, 'SKILL.md'),
      '---\nname: r\ndescription: |\n  one\n  two\nlicense: x\n---\nbody\n'
    );
    writeFileSync(
      join(root, 'project.prs'),
      '@meta { id: "t" syntax: "1.4.0" }\n@skills {\n  r: { description: "new" }\n}\n'
    );
    const resolver = new Resolver({
      registryPath: root,
      projectRoot: root,
      localPath: join(root, '.promptscript'),
    });

    const result = await resolver.resolve(join(root, 'project.prs'));

    const entry = result.ast!.blocks[0]!.canonicalBody!.entries[0] as { value: ObjectValueNode };
    const raw = entry.value.fields.find((field) => field.name === '__rawFrontmatter')!;
    expect(
      raw.value.loc[TEXT_PARTS]!.map((part) => [basename(part.loc.file), part.loc.line, part.text])
    ).toEqual([
      ['SKILL.md', 2, 'name: r\ndescription: '],
      ['project.prs', 3, '"new"\n'],
      ['SKILL.md', 6, 'license: x'],
    ]);
  });
});
