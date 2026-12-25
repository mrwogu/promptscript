import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TEXT_PARTS } from '@promptscript/core';
import type { FieldEntry, ObjectValueNode, TextPart } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const SKILL = '---\nname: s\ndescription: d\nparams:\n  p:\n    type: string\n---\n\n{{p}}\n';

const roots: string[] = [];

/** The first part of the body of the skill `s`, as the project fills it. */
async function filledPart(project: string, base = ''): Promise<TextPart> {
  const localPath = mkdtempSync(join(tmpdir(), 'prs-argument-'));
  roots.push(localPath);
  mkdirSync(join(localPath, 'skills/s'), { recursive: true });
  writeFileSync(join(localPath, 'skills/s/SKILL.md'), SKILL);
  writeFileSync(join(localPath, 'base.prs'), `@meta { id: "b" syntax: "1.6.0" }\n${base}\n`);
  const entry = join(localPath, 'project.prs');
  writeFileSync(entry, `@meta { id: "t" syntax: "1.6.0" }\n\n${project}\n`);

  const resolver = new Resolver({ registryPath: join(localPath, 'registry'), localPath });
  const { canonicalAst, errors } = await resolver.resolve(entry);

  expect(errors).toEqual([]);
  const block = canonicalAst!.blocks.find((candidate) => candidate.name === 'skills')!;
  // A skill written again keeps the earlier entry too, and the last one is used
  const skill = [...block.body.entries]
    .reverse()
    .find((candidate): candidate is FieldEntry => candidate.type === 'FieldEntry')!;
  const { fields } = skill.value as ObjectValueNode;
  return fields.find((field) => field.name === 'content')!.value.loc[TEXT_PARTS]![0]!;
}

describe('the place of a skill argument', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('is the place where an argument written in one file is', async () => {
    const part = await filledPart('@skills {\n  s: {\n    p: "one"\n  }\n}');

    expect(part.from!.edits[0]!.loc?.line).toBe(5);
  });

  it('is not the place of a type name in `params`, which is no argument', async () => {
    const part = await filledPart(
      '@skills {\n  s: {\n    params: { p: string }\n    p: "one"\n  }\n}'
    );

    expect(part.text).toBe('one');
    expect(part.from!.edits[0]!.loc?.line).toBe(6);
  });

  it.each([
    ['key', 's: {\n    p: "one"\n    p: "two"\n  }', 6],
    ['key of params', 's: {\n    params: {\n      p: "one"\n      p: "two"\n    }\n  }', 7],
    ['params field', 's: {\n    params: { p: "one" }\n    params: { p: "two" }\n  }', 6],
    ['skill', 's: { p: "one" }\n  s: { p: "two" }', 5],
  ])('is that of the last one when a %s is written twice', async (_name, skills, line) => {
    const part = await filledPart(`@skills {\n  ${skills}\n}`);

    expect(part.from!.edits[0]!.loc?.line).toBe(line);
  });

  it.each([
    ['params.p', 'params: { p: """one""" }'],
    ['p', 'p: """one"""'],
  ])('is none for an argument joined from two files, in %s', async (path, given) => {
    const project = `@inherit ./base\n@extend skills.s.${path} {\n  """two"""\n}`;

    const part = await filledPart(project, `@skills {\n  s: { ${given} }\n}`);

    expect(part.from!.edits[0]).not.toHaveProperty('loc');
    expect(part.from!.edits[0]).not.toHaveProperty('value');
  });
});
