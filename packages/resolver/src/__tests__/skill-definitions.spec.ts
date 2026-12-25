import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Resolver } from '../resolver.js';

/** Projects with two skills of one name, shared with the browser resolver spec. */
interface Row {
  name: string;
  duplicate: boolean;
  files: Record<string, string>;
}

const TABLE = JSON.parse(
  readFileSync(new URL('./fixtures/skill-definitions.json', import.meta.url), 'utf8')
) as Row[];

describe.each(['1.4.0', '1.7.0'])('two definitions of a skill, syntax %s', (syntax) => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-definitions-'));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  async function resolveProject(files: Record<string, string>) {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), text.replace('SYNTAX', syntax));
    }
    const resolver = new Resolver({ registryPath: root, localPath: root });
    return resolver.resolve(join(root, 'project.prs'));
  }

  it.each(TABLE)('$name: duplicate $duplicate', async ({ files, duplicate }) => {
    const { errors } = await resolveProject(files);

    expect(errors.map(({ message }) => message)).toEqual(
      duplicate ? [expect.stringContaining('Duplicate skill name(s) detected')] : []
    );
  });

  it('keeps the seal of two equal definitions', async () => {
    const sealed = TABLE.find(({ name }) => name === 'equal sealed definitions')!.files;

    const messages = await resolveProject({
      ...sealed,
      'project.prs': `${sealed['project.prs']}@extend skills.a { content: "other" }\n`,
    }).then(
      ({ errors }) => errors.map(({ message }) => message),
      (error: Error) => [error.message]
    );

    expect(messages).toEqual([expect.stringContaining("sealed property 'content'")]);
  });

  it('reports two definitions of which one has the history of an @extend', async () => {
    const meta = '@meta { id: "x" syntax: "SYNTAX" }\n';

    const { errors } = await resolveProject({
      '@core/skills.prs': `${meta}@skills {\n  a: { description: "d" content: "c" }\n}\n`,
      '@core/changed.prs': `${meta}@use ./skills\n@extend skills.a { description: "d" }\n`,
      'project.prs': `${meta}@use @core/skills\n@use @core/changed\n`,
    });

    expect(errors.map(({ message }) => message)).toEqual([
      expect.stringContaining('Duplicate skill name(s) detected'),
    ]);
  });
});
