import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ExtendBlock, ObjectContent, Program, Value } from '@promptscript/core';
import { applyExtends } from '../extensions.js';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "extend-skill-fields" syntax: "1.6.0" }\n';
const PROPERTIES = ['params', 'inputs', 'outputs'];
const field = (text: string): string => `{ description: "${text}" type: "string" }`;
const skill = (body: string): string => `${META}@skills { s: { description: "d" ${body} } }\n`;

describe('params, inputs and outputs of a skill in @extend', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-extend-fields-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function resolveSkill(
    project: string,
    files: Record<string, string> = {}
  ): Promise<Record<string, unknown>> {
    for (const [name, text] of Object.entries({ ...files, 'project.prs': project })) {
      await mkdir(dirname(join(dir, name)), { recursive: true });
      await writeFile(join(dir, name), text);
    }
    const resolver = new Resolver({ registryPath: dir, localPath: dir, cache: false });
    const { canonicalAst, errors } = await resolver.resolve(join(dir, 'project.prs'));
    expect(errors).toEqual([]);
    const content = canonicalAst?.blocks.find(({ name }) => name === 'skills')?.content;
    if (content?.type !== 'ObjectContent') throw new Error('No @skills block');
    return content.properties['s'] as unknown as Record<string, unknown>;
  }

  describe.each(PROPERTIES)('%s', (property) => {
    const base = skill(`${property}: { log: ${field('Log')} level: ${field('Level')} }`);
    const extension = `{ ${property}: { log: { description: "New" } added: ${field('Added')} } }`;
    const merged = {
      log: { description: 'New' },
      level: { description: 'Level', type: 'string' },
      added: { description: 'Added', type: 'string' },
    };

    it.each([
      ['skills', `@extend skills { s: ${extension} }`],
      ['a skill', `@extend skills.s ${extension}`],
    ])('keeps the fields of the base when it extends %s', async (_name, extend) => {
      expect((await resolveSkill(base + extend))[property]).toEqual(merged);
    });

    it('keeps the fields of an imported skill by its alias', async () => {
      const project = `${META}@use ./base as b\n@extend b.skills.s ${extension}`;

      expect((await resolveSkill(project, { 'base.prs': base }))[property]).toEqual(merged);
    });

    it('keeps the fields of all layers', async () => {
      const middle = `${META}@inherit ./base\n@extend skills.s ${extension}`;
      const project = `${META}@inherit ./middle
@extend skills.s { ${property}: { added: { description: "Last" } last: ${field('Z')} } }`;

      const result = await resolveSkill(project, { 'base.prs': base, 'middle.prs': middle });

      expect(result[property]).toEqual({
        ...merged,
        added: { description: 'Last' },
        last: { description: 'Z', type: 'string' },
      });
      expect(result['__layerTrace']).toEqual(
        ['middle.prs', 'project.prs'].map((file) => ({
          property,
          source: join(dir, file),
          strategy: 'merge',
          action: 'merged',
        }))
      );
    });

    it('merges the fields of a sealed skill', async () => {
      const sealed = base.replace('description: "d"', 'description: "d" sealed: true');

      expect((await resolveSkill(`${sealed}@extend skills.s ${extension}`))[property]).toEqual(
        merged
      );
    });

    it.each([
      ['a node over a record', false, true],
      ['a record over a node', true, false],
      ['a node over a node', true, true],
    ])('merges %s', (_name, isBaseNode, isExtNode) => {
      const loc = { file: 'a.prs', line: 1, column: 1 };
      const objectOf = (properties: Record<string, Value>): ObjectContent => ({
        type: 'ObjectContent',
        properties,
        loc,
      });
      const value = (properties: Record<string, Value>, isNode: boolean): Value =>
        isNode ? (objectOf(properties) as unknown as Value) : properties;
      const extend: ExtendBlock = {
        type: 'ExtendBlock',
        targetPath: 'skills.s',
        content: objectOf({ [property]: value({ b: '2', c: '3' }, isExtNode) }),
        loc,
      };
      const skills = objectOf({ s: { [property]: value({ a: '1', b: '1' }, isBaseNode) } });
      const program: Program = {
        type: 'Program',
        uses: [],
        blocks: [{ type: 'Block', name: 'skills', content: skills, loc }],
        extends: [extend],
        loc,
      };

      const [block] = applyExtends(program).blocks;

      const result = (block?.content as ObjectContent).properties['s'] as Record<string, Value>;
      expect(result[property]).toEqual({ a: '1', b: '2', c: '3' });
    });

    it('replaces a value that is not an object', async () => {
      const list = skill(`${property}: ["a"]`);

      expect((await resolveSkill(`${list}@extend skills.s ${extension}`))[property]).toEqual({
        log: merged.log,
        added: merged.added,
      });
    });
  });

  it('merges a param that is called type', async () => {
    const project = `${skill('params: { type: "a" kept: "k" }')}
@extend skills.s { params: { type: "b" } }`;

    expect((await resolveSkill(project))['params']).toEqual({ type: 'b', kept: 'k' });
  });

  it('keeps a base param with the value of a file parameter', async () => {
    const base = `@meta {
  id: "base"
  syntax: "1.6.0"
  params: { team: string = "core" }
}
@skills { s: { description: "d" params: { owner: {{team}} mode: "a" } } }`;
    const extend = '@extend b.skills.s { params: { mode: "b" } }';

    const byDefault = await resolveSkill(`${META}@use ./base as b\n${extend}`, {
      'base.prs': base,
    });
    const byArgument = await resolveSkill(`${META}@use ./base(team: "web") as b\n${extend}`);

    expect(byDefault['params']).toEqual({ owner: 'core', mode: 'b' });
    expect(byArgument['params']).toEqual({ owner: 'web', mode: 'b' });
  });

  it('fills a SKILL.md with the arguments of both sides', async () => {
    const skillFile = `---
name: s
description: d
params:
  first:
    type: string
  second:
    type: string
    default: "none"
---
First {{first}}, second {{second}}.
`;
    const project = `${META}@inherit ./base\n@extend skills.s { params: { second: "2" } }`;

    const result = await resolveSkill(project, {
      'skills/s/SKILL.md': skillFile,
      'base.prs': skill('params: { first: "1" }'),
    });

    expect(result['content']).toMatchObject({ value: 'First 1, second 2.' });
  });
});
