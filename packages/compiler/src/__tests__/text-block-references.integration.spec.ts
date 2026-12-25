import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const META = '@meta { id: "t" syntax: "1.7.0" }\n';
const SOURCE = 'https://github.com/o/r';

afterEach(removeTempProjects);

describe('a reference of an imported skill without a hash in the lockfile', () => {
  it.each([
    ['a string', '@skills { s: { description: "d" content: "c" references: ["./g.md"] } }'],
    ['a text block', '@skills { s: { description: "d" content: "c" references: ["""./g.md"""] } }'],
    [
      'a string in a block with a text',
      '@skills { """T""" s: { description: "d" content: "c" references: ["./g.md"] } }',
    ],
  ])('should be an error for %s', async (_name, skills) => {
    const root = createTempProject({
      'imp/base.prs': `${META}${skills}\n`,
      'imp/g.md': 'G',
      'project.prs': `${META}@use ./imp/base\n`,
    });
    const dependency = { version: 'v1', commit: 'a'.repeat(40), integrity: 'sha256-x' };
    const compiler = createProjectCompiler(root, ['claude'], {
      resolver: {
        registryPath: root,
        cacheDir: join(root, 'cache'),
        referenceRoots: { [SOURCE]: [join(root, 'imp')] },
        lockfile: { version: 1, dependencies: { [SOURCE]: dependency } },
      },
    });

    const { errors } = await compiler.compile(join(root, 'project.prs'));

    expect(errors.map(({ code, message }) => `${code} ${message}`)).toEqual([
      expect.stringContaining('PS2023 Reference file "g.md" has no integrity hash'),
    ]);
  });
});
