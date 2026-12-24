import { afterAll, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { ObjectContent } from '@promptscript/core';
import { Resolver } from '../resolver.js';

/** One case of a line, shared with the browser compiler spec. */
interface Row {
  name: string;
  block: string;
  path: string[];
  files: Record<string, string>;
  items: unknown;
  places?: Record<string, string>;
}

const directories: string[] = [];
const ROWS = readFileSync(new URL('./fixtures/joined-items.txt', import.meta.url), 'utf8')
  .trimEnd()
  .split('\n')
  .map((line) => JSON.parse(line) as Row);

afterAll(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

it.each(ROWS)('$name', async (row) => {
  const { properties, places } = await resolveOnDisk(row);

  expect(properties).toHaveProperty([...row.path, 'items'], row.items);
  expect(places).toMatchObject(row.places ?? {});
});

/** The plain properties of a block, and the file of each string in it. */
async function resolveOnDisk({
  block,
  files,
}: Row): Promise<{ properties: unknown; places: object }> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-joined-items-'));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(root, name), content);
  }
  const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });
  const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));
  expect(errors).toEqual([]);
  const resolved = canonicalAst!.blocks.find((candidate) => candidate.name === block)!;

  const places: Record<string, string> = {};
  JSON.stringify(resolved.body, (_key, node) => {
    if (node?.type === 'ScalarValueNode') places[node.value] = basename(node.loc.file);
    return node as unknown;
  });
  const { properties } = resolved.content as ObjectContent;
  const plain = JSON.stringify(properties, (key, field: unknown) =>
    key === 'loc' ? undefined : field
  );
  return { properties: JSON.parse(plain) as unknown, places };
}
