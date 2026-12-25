import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TEXT_PARTS } from '@promptscript/core';
import type { FieldEntry, ObjectValueNode, TextPart } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const SKILL = '---\nname: s\ndescription: d\nparams:\n  p:\n    type: string\n---\n\n{{p}}\n';

describe('the place of a skill argument', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-argument-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function write(path: string, content: string): Promise<void> {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }

  /** The parts of the body of the skill, as the project fills it. */
  async function bodyParts(project: string): Promise<readonly TextPart[]> {
    await write('skills/s/SKILL.md', SKILL);
    await write('project.prs', `${META}\n\n${project}\n`);
    const resolver = new Resolver({ registryPath: join(root, 'registry'), localPath: root });
    const result = await resolver.resolve(join(root, 'project.prs'));
    expect(result.errors).toEqual([]);
    const block = result.canonicalAst!.blocks.find((candidate) => candidate.name === 'skills')!;
    const skill = block.body.entries.find(
      (entry): entry is FieldEntry => entry.type === 'FieldEntry' && entry.name === 's'
    )!;
    const { fields } = skill.value as ObjectValueNode;
    const content = fields.find((field) => field.name === 'content')!;
    return content.value.loc[TEXT_PARTS]!;
  }

  it('is the place where an argument written in one file is', async () => {
    const [part] = await bodyParts('@skills {\n  s: {\n    p: "one"\n  }\n}');

    expect(part!.from!.edits[0]!.loc?.line).toBe(5);
  });

  it.each(['params.p', 'p'])(
    'is none for an argument joined from two files, in %s',
    async (path) => {
      const given = path === 'p' ? 'p: """one"""' : 'params: { p: """one""" }';
      await write(
        'base.prs',
        `@meta { id: "b" syntax: "1.6.0" }\n@skills {\n  s: { ${given} }\n}\n`
      );

      const [part] = await bodyParts(`@inherit ./base\n@extend skills.s.${path} {\n  """two"""\n}`);

      expect(part!.from!.edits[0]).not.toHaveProperty('loc');
      expect(part!.from!.edits[0]).not.toHaveProperty('value');
    }
  );
});
