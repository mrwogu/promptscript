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
  /** The file and line of each element of `items`. */
  elements?: string[];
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
  const { properties, places, elements } = await resolveOnDisk(row);

  expect(properties).toHaveProperty([...row.path, 'items'], row.items);
  expect(places).toMatchObject(row.places ?? {});
  if (row.elements) expect(elements).toEqual(row.elements);
});

it.each([
  ['a map', '{ items: { q: "Q" } }', 'n'],
  ['a map below a list', '{ items: ["x", { m: { items: { q: "Q" } } }] }', 'n.items.m'],
])('gives an entry next to a text its own place over %s', async (_name, base, path) => {
  const meta = '@meta { id: "t" syntax: "1.6.0" }';
  const { places } = await resolveOnDisk({
    block: 'standards',
    files: {
      'b.prs': `${meta}\n@standards {\n  n: ${base}\n}\n`,
      'project.prs': `${meta}\n@inherit ./b\n@extend standards.${path} {\n  - "e1"\n  """T"""\n}\n`,
    },
  });

  expect(places).toMatchObject({ e1: 'project.prs', Q: 'b.prs' });
});

/** The plain properties of a block, the file of each string and the place of each element. */
async function resolveOnDisk({ block, files }: Pick<Row, 'block' | 'files'>): Promise<{
  properties: unknown;
  places: object;
  elements: string[];
}> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-joined-items-'));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(root, name), content);
  }
  const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });
  const { canonicalAst, errors, provenance } = await resolver.resolve(join(root, 'project.prs'));
  expect(errors).toEqual([]);
  const resolved = canonicalAst!.blocks.find((candidate) => candidate.name === block)!;

  const places: Record<string, string> = {};
  JSON.stringify(resolved.body, (_key, node) => {
    if (node?.type === 'ScalarValueNode') places[node.value] = basename(node.loc.file);
    return node as unknown;
  });
  const elements = Object.values(provenance?.entries ?? {})
    .filter(({ path }) => /\bitems\[\d+\]$/.test(path))
    .map(({ source }) => `${basename(source.file)}:${source.line}`);
  const { properties } = resolved.content as ObjectContent;
  const plain = JSON.stringify(properties, (key, field: unknown) =>
    key === 'loc' ? undefined : field
  );
  return { properties: JSON.parse(plain) as unknown, places, elements };
}
