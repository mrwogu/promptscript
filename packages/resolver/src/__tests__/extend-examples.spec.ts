import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FieldEntry, Logger, ObjectValueNode, Value } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "extend-examples" syntax: "1.2.0" }\n';
const BASE = `${META}@skills {
  s: {
    description: "d"
    content: "c"
    examples: {
      same: { description: "old" input: "a" output: "b" }
      kept: { input: "k" output: "k" }
    }
  }
}
`;
const EXTENSION = '{ same: { input: "x" output: "y" } added: { input: "n" output: "n" } }';
const MERGED = {
  same: { input: 'x', output: 'y' },
  kept: { input: 'k', output: 'k' },
  added: { input: 'n', output: 'n' },
};

function createLogger() {
  return { verbose: vi.fn(), debug: vi.fn(), warn: vi.fn() } satisfies Logger;
}

describe('examples of a skill in @extend', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-extend-examples-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function resolveSkill(project: string, files: Record<string, string> = {}) {
    for (const [name, text] of Object.entries({ ...files, 'project.prs': project })) {
      await writeFile(join(dir, name), text);
    }
    const logger = createLogger();
    const resolver = new Resolver({ registryPath: dir, localPath: dir, cache: false, logger });
    const { canonicalAst, errors } = await resolver.resolve(join(dir, 'project.prs'));
    expect(errors).toEqual([]);
    const block = canonicalAst?.blocks.find(({ name }) => name === 'skills');
    if (block?.content.type !== 'ObjectContent') throw new Error('No @skills block');
    const skill = block.content.properties['s'] as Record<string, Value>;
    return { skill, block, logger };
  }

  it.each([
    ['skills', `@extend skills { s: { examples: ${EXTENSION} } }`],
    ['a skill', `@extend skills.s { examples: ${EXTENSION} }`],
  ])('keeps the examples of both sides when it extends %s', async (_name, extend) => {
    const { skill } = await resolveSkill(BASE + extend);

    expect(skill['examples']).toEqual(MERGED);
    expect(Object.keys(skill['examples'] as object)).toEqual(['same', 'kept', 'added']);
  });

  it.each([
    ['an inherited skill', '@inherit ./base', 'skills.s'],
    ['an imported skill', '@use ./base', 'skills.s'],
    ['an imported skill by its alias', '@use ./base as b', 'b.skills.s'],
  ])('keeps the examples of %s', async (_name, statement, target) => {
    const project = `${META}${statement}\n@extend ${target} { examples: ${EXTENSION} }`;

    const { skill } = await resolveSkill(project, { 'base.prs': BASE });

    expect(skill['examples']).toEqual(MERGED);
  });

  it('keeps the examples of all layers and the newest one of a name', async () => {
    const middle = `${META}@inherit ./base\n@extend skills.s { examples: ${EXTENSION} }`;
    const project = `${META}@inherit ./middle
@extend skills.s { examples: { added: { input: "2" output: "2" } last: { input: "l" output: "l" } } }`;

    const { skill } = await resolveSkill(project, { 'base.prs': BASE, 'middle.prs': middle });

    expect(skill['examples']).toEqual({
      ...MERGED,
      added: { input: '2', output: '2' },
      last: { input: 'l', output: 'l' },
    });
    const trace = skill['__layerTrace'] as unknown as { source: string }[];
    expect(trace).toEqual(
      ['middle.prs', 'project.prs'].map((file) => ({
        property: 'examples',
        source: join(dir, file),
        strategy: 'append',
        action: 'appended',
      }))
    );
  });

  it('keeps the canonical body in step with the merged examples', async () => {
    const { block } = await resolveSkill(`${BASE}@extend skills.s { examples: ${EXTENSION} }`);

    const skill = block.body.entries.find(
      (entry): entry is FieldEntry => entry.type === 'FieldEntry' && entry.name === 's'
    );
    const examples = (skill?.value as ObjectValueNode).fields.find(
      ({ name }) => name === 'examples'
    );
    expect((examples?.value as ObjectValueNode).fields.map(({ name }) => name)).toEqual([
      'same',
      'kept',
      'added',
    ]);
  });

  it('adds examples to a skill that has none', async () => {
    const project = `${META}@skills { s: { description: "d" } }
@extend skills.s { examples: ${EXTENSION} }`;

    const { skill, logger } = await resolveSkill(project);

    expect(skill['examples']).toEqual({ same: MERGED.same, added: MERGED.added });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('adds examples to a sealed skill, like the other appended properties', async () => {
    const project = `${BASE.replace('content: "c"', 'content: "c"\n    sealed: true')}
@extend skills.s { examples: ${EXTENSION} }`;

    const { skill } = await resolveSkill(project);

    expect(skill['examples']).toEqual(MERGED);
  });

  it('appends a list to a list and removes negated items', async () => {
    const project = `${META}@skills { s: { description: "d" examples: ["one", "two"] } }
@extend skills.s { examples: ["!one", "three"] }`;

    const { skill } = await resolveSkill(project);

    expect(skill['examples']).toEqual(['two', 'three']);
  });

  it.each([
    ['a list over an object', '{ e: { input: "a" output: "b" } }', '["one"]', ['one']],
    [
      'an object over a list',
      '["one"]',
      '{ e: { input: "a" output: "b" } }',
      { e: { input: 'a', output: 'b' } },
    ],
  ])('takes %s and warns about the lost examples', async (_name, base, extension, expected) => {
    const project = `${META}@skills { s: { description: "d" examples: ${base} } }
@extend skills.s { examples: ${extension} }`;

    const { skill, logger } = await resolveSkill(project);

    expect(skill['examples']).toEqual(expected);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(/project\.prs:3.*replaces the "examples" of the base skill/)
    );
  });

  it.each([
    ['{ e: { input: "a" output: "b" } }', '- "one"', 1],
    ['["one"]', 'e: { input: "a" output: "b" }', 1],
    ['[]', 'e: { input: "a" output: "b" }', 0],
    ['["one"]', '- "two"', 0],
    ['{ e: { input: "a" output: "b" } }', 'f: { input: "a" output: "b" }', 0],
  ])('warns by path for %s and %s: %d', async (base, body, warnings) => {
    const project = `${META}@skills { s: { description: "d" examples: ${base} } }
@extend skills.s.examples {
  ${body}
}`;

    const { logger } = await resolveSkill(project);

    expect(logger.warn).toHaveBeenCalledTimes(warnings);
  });

  it('does not warn about another field called examples', async () => {
    const project = `${META}@skills { s: { description: "d" metadata: { examples: ["one"] } } }
@extend skills.s.metadata.examples { a: "1" }
@extend skills.s.metadata { examples: ["two"] }`;

    const { logger } = await resolveSkill(project);

    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each([
    ['list', '[]', '{ e: { input: "a" output: "b" } }'],
    ['object', '{}', '["one"]'],
  ])('does not warn when the base has an empty %s', async (_name, base, extension) => {
    const project = `${META}@skills { s: { description: "d" examples: ${base} } }
@extend skills.s { examples: ${extension} }`;

    const { logger } = await resolveSkill(project);

    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('replaces the other appended properties when they are objects', async () => {
    const project = `${META}@skills { s: { description: "d" scripts: { a: "1" } } }
@extend skills.s { scripts: { b: "2" } }`;

    const { skill, logger } = await resolveSkill(project);

    expect(skill['scripts']).toEqual({ b: '2' });
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
