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
  /** `project.prs` with one definition less, for equal definitions */
  one?: string;
}

const TABLE = JSON.parse(
  readFileSync(new URL('./fixtures/skill-definitions.json', import.meta.url), 'utf8')
) as Row[];

/** The skills of a resolved program, without places and records of the resolver. */
function writtenSkills(program: unknown): unknown {
  const { blocks = [] } = (program ?? {}) as { blocks?: { name: string; content: unknown }[] };
  const content = blocks.find(({ name }) => name === 'skills')?.content;
  return JSON.parse(
    JSON.stringify(content ?? null, (key, value: unknown) =>
      key === 'loc' || key.startsWith('__') ? undefined : value
    )
  );
}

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

  it.each(TABLE.filter(({ duplicate }) => !duplicate))(
    '$name: the skill of one definition',
    async ({ files, one: project }) => {
      const both = await resolveProject(files);
      const one = await resolveProject({ ...files, 'project.prs': project! });

      expect(writtenSkills(both.ast)).toEqual(writtenSkills(one.ast));
    }
  );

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

  it.each([
    ['@use @core/skills\n@use @core/changed\n'],
    ['@use @core/changed\n@use @core/skills\n'],
  ])('keeps the history of an @extend of equal definitions, from %j', async (uses) => {
    const meta = '@meta { id: "x" syntax: "SYNTAX" }\n';

    const { ast, errors } = await resolveProject({
      '@core/skills.prs': `${meta}@skills {\n  a: { description: "d" content: "c" }\n}\n`,
      '@core/changed.prs': `${meta}@use ./skills\n@extend skills.a { description: "d" }\n`,
      'project.prs': `${meta}${uses}`,
    });

    expect(errors).toEqual([]);
    const content = ast!.blocks.find(({ name }) => name === 'skills')!.content;
    const skill = (content as { properties: Record<string, Record<string, unknown>> }).properties[
      'a'
    ]!;
    expect(skill['__layerTrace']).toEqual([expect.objectContaining({ property: 'description' })]);
  });

  it.each([['@use @project/c\n@use @core/s\n'], ['@use @core/s\n@use @project/c\n']])(
    'keeps each repeated entry of a history, from %j',
    async (uses) => {
      const meta = '@meta { id: "x" syntax: "SYNTAX" }\n';
      const changes = ['description: "e"', 'content: "c"', 'description: "d"']
        .map((change) => `@extend skills.a { ${change} }\n`)
        .join('');

      const { ast, errors } = await resolveProject({
        '@core/s.prs': `${meta}@skills {\n  a: { description: "d" content: "c" }\n}\n`,
        '@project/c.prs': `${meta}@use @core/s\n${changes}`,
        'project.prs': `${meta}${uses}`,
      });

      expect(errors).toEqual([]);
      const content = ast!.blocks.find(({ name }) => name === 'skills')!.content;
      const skill = (content as { properties: Record<string, Record<string, unknown>> }).properties[
        'a'
      ]!;
      const history = skill['__layerTrace'] as { property: string }[];
      expect(history.map(({ property }) => property)).toEqual([
        'description',
        'content',
        'description',
      ]);
    }
  );
});
