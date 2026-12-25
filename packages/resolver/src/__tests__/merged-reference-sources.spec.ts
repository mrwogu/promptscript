import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.7.0" }\n';
const LOCAL = '@skills { s: { description: "l" references: ["own.md"] } }\n';

describe('the files of the reference paths of a skill', () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-ref-sources-')));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  it.each([
    ['@inherit above the skill', `@inherit ./base\n${LOCAL}`, { 'own.md': ['project'] }],
    ['@inherit below the skill', `${LOCAL}@inherit ./base\n`, { 'own.md': ['project'] }],
    ['@use', `@use ./base\n${LOCAL}`, { 'own.md': ['project'] }],
    [
      '@override',
      '@use ./base\n@override skills.s.references { ["base.md", "own.md"] }\n',
      { 'own.md': ['project'] },
    ],
  ])('should be kept with %s', async (_name, body, own) => {
    await writeFile(
      join(root, 'base.prs'),
      `${META}@skills { s: { description: "b" references: ["base.md"] } }\n`
    );
    await writeFile(join(root, 'project.prs'), `${META}${body}`);
    for (const name of ['base.md', 'own.md']) await writeFile(join(root, name), name);
    const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });

    const { ast, errors } = await resolver.resolve(join(root, 'project.prs'));

    expect(errors).toEqual([]);
    const expected = Object.fromEntries(
      Object.entries({ 'base.md': ['base'], ...own }).map(([path, files]) => [
        path,
        files.map((file) => join(root, `${file}.prs`)),
      ])
    );
    expect(ast?.blocks.find(({ name }) => name === 'skills')?.content).toMatchObject({
      properties: { s: { __referenceSources: expected } },
    });
  });
});
