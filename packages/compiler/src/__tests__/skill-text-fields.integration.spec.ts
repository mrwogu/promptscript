import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Resolver } from '@promptscript/resolver';
import { createValidator } from '@promptscript/validator';

const META = '@meta { id: "skills" syntax: "1.4.0" }';
const FIELDS =
  '{ description: "A" requires: ["missing"] inputs: { x: { type: "bogus" } } params: { y: { type: "bogus" } } }';

describe('the fields of a skill with a text', () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each([
    ['merged into a text', `@skills { a: """body""" }\n@extend skills.a ${FIELDS}`],
    ['in a block with a text', `@skills {\n  """\n  Text\n  """\n  a: ${FIELDS}\n}`],
  ])('are checked when they are %s', async (_form, source) => {
    const root = mkdtempSync(join(tmpdir(), 'skill-fields-'));
    directories.push(root);
    writeFileSync(join(root, 'project.prs'), `${META}\n${source}\n`);
    const resolver = new Resolver({ registryPath: root, localPath: root });

    const { canonicalAst } = await resolver.resolve(join(root, 'project.prs'));
    const found = createValidator({})
      .validate(canonicalAst!)
      .all.map((message) => message.ruleId);

    expect(found).toEqual(expect.arrayContaining(['PS016', 'PS015', 'PS017']));
  });
});
