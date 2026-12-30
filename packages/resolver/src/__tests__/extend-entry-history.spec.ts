import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resolver } from '../resolver.js';

const BASE = `@standards {
  testing: ["a"]
  n: { list: ["a"] }
  t: """
    text
  """
}
@extend standards.t { list: ["a"] }
@skills {
  s: { description: "d" references: ["a.md"] }
}
`;
const directory = mkdtempSync(join(tmpdir(), 'prs-history-'));

afterAll(() => rmSync(directory, { recursive: true, force: true }));

/** The lines of the `extend` steps of each list entry of a project. */
async function extendSteps(syntax: string, project: string): Promise<Record<string, number[]>> {
  const meta = `@meta { id: "p" syntax: "${syntax}" }\n`;
  writeFileSync(join(directory, 'base.prs'), meta + BASE);
  writeFileSync(join(directory, 'project.prs'), meta + project);
  for (const name of ['a', 'b', 'c', 'd']) writeFileSync(join(directory, `${name}.md`), name);
  const resolver = new Resolver({ registryPath: directory, localPath: directory });
  const { errors, provenance } = await resolver.resolve(join(directory, 'project.prs'));

  expect(errors).toEqual([]);
  return Object.fromEntries(
    provenance.entries
      .filter((entry) => entry.path.endsWith(']'))
      .map((entry) => [
        entry.path,
        entry.history.filter((step) => step.operation === 'extend').map((step) => step.source.line),
      ])
  );
}

describe.each(['1.0.0', '1.6.0'])('the history of appended list entries, syntax %s', (syntax) => {
  it.each(['@use ./base', '@inherit ./base'])(
    'has each step on its own entry after %s',
    async (composition) => {
      const steps = await extendSteps(
        syntax,
        `${composition}
@extend standards.testing {
  - "b"
  - "c"
}
@extend standards {
  testing: ["b", "d"]
}
@extend standards.n.list {
  - "b"
}
@extend skills.s {
  references: ["b.md"]
}
`
      );

      expect(steps).toMatchObject({
        'standards.testing[0]': [],
        'standards.testing[1]': [4, 8],
        'standards.testing[2]': [5],
        'standards.testing[3]': [8],
        'standards.n.list[0]': [],
        'standards.n.list[1]': [11],
        'skills.s.references[0]': [],
        'skills.s.references[1]': [14],
      });
    }
  );

  it('keeps the step on the replaced entry of a `!` property', async () => {
    const steps = await extendSteps(
      syntax,
      '@use ./base\n@extend standards {\n  testing!: ["z"]\n}\n'
    );

    expect(steps['standards.testing[0]']).toEqual([4]);
  });

  it.each<[string, string, Record<string, number[]>]>([
    [
      'a list below a text',
      't.list {\n  - "b"\n  - "c"\n}',
      {
        'standards.t.properties.list[0]': [9],
        'standards.t.properties.list[1]': [4],
        'standards.t.properties.list[2]': [5],
      },
    ],
    ['an object with a list', 'n {\n  - "o"\n}', { 'standards.n.items[0]': [4] }],
    [
      'an object, next to a field',
      'n {\n  y: "2"\n  - "o"\n  - "p"\n}',
      { 'standards.n.items[0]': [5], 'standards.n.items[1]': [6] },
    ],
    [
      'a text with fields, next to its `items`',
      't {\n  items: ["i"]\n  - "o"\n  - "p"\n}',
      {
        'standards.t.properties.items[0]': [4],
        'standards.t.listItems[0]': [5],
        'standards.t.listItems[1]': [6],
      },
    ],
  ])('has a step on each entry added over %s', async (_name, extension, expected) => {
    const steps = await extendSteps(syntax, `@use ./base\n@extend standards.${extension}\n`);

    expect(steps).toMatchObject(expected);
  });
});
