import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ObjectContent } from '@promptscript/core';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

/** One case of a line, shared with the Node resolver spec. */
interface Row {
  name: string;
  block: string;
  path: string[];
  files: Record<string, string>;
  items: unknown;
  places?: Record<string, string>;
  /** The file and line of each element of `items`. */
  elements?: string[];
}

const TABLE = '../../../resolver/src/__tests__/fixtures/joined-items.txt';
const ROWS = readFileSync(new URL(TABLE, import.meta.url), 'utf8')
  .trimEnd()
  .split('\n')
  .map((line) => JSON.parse(line) as Row);

it.each(ROWS)('$name', async (row) => {
  const { properties, places, elements } = await resolveInBrowser(row);

  expect(properties).toHaveProperty([...row.path, 'items'], row.items);
  expect(places).toMatchObject(row.places ?? {});
  if (row.elements) expect(elements).toEqual(row.elements);
});

/** The plain properties of a block, the file of each string and the place of each element. */
async function resolveInBrowser({
  block,
  files,
}: Row): Promise<{ properties: unknown; places: object; elements: string[] }> {
  const resolver = new BrowserResolver({ fs: new VirtualFileSystem(files) });
  const { canonicalAst, errors, provenance } = await resolver.resolve('project.prs');
  expect(errors).toEqual([]);
  const resolved = canonicalAst!.blocks.find((candidate) => candidate.name === block)!;

  const places: Record<string, string> = {};
  JSON.stringify(resolved.body, (_key, node) => {
    if (node?.type === 'ScalarValueNode') places[node.value] = node.loc.file;
    return node as unknown;
  });
  const elements = Object.values(provenance?.entries ?? {})
    .filter(({ path }) => /\bitems\[\d+\]$/.test(path))
    .map(({ source }) => `${source.file}:${source.line}`);
  const { properties } = resolved.content as ObjectContent;
  const plain = JSON.stringify(properties, (key, field: unknown) =>
    key === 'loc' ? undefined : field
  );
  return { properties: JSON.parse(plain) as unknown, places, elements };
}
