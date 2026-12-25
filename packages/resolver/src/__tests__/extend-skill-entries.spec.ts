import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ObjectContent } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const ROWS = readFileSync(new URL('./fixtures/skill-entries.txt', import.meta.url), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((row) => row.replaceAll('¶', '\n').split(' | '));
const directories: string[] = [];

afterAll(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe.each(['1.4.0', '1.6.0'])('dash entries of an @extend of a skill in %s', (syntax) => {
  it.each(ROWS)('adds them to `items` over %s with %s', async (base, body, items) => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-skill-entries-'));
    directories.push(root);
    writeFileSync(
      join(root, 'project.prs'),
      `@meta { id: "t" syntax: "${syntax}" }\n@skills {\n  y: { description: "Y" content: "c" ${base} }\n}\n@extend skills.y {\n${body}\n}\n`
    );
    const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });

    const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));

    expect(errors).toEqual([]);
    const { properties } = canonicalAst!.blocks.find((block) => block.name === 'skills')!
      .content as ObjectContent;
    const plain = JSON.stringify(properties['y'], (key, field: unknown) =>
      key === 'loc' ? undefined : field
    );
    expect(JSON.parse(plain)).toHaveProperty('items', JSON.parse(String(items)));
  });
});
