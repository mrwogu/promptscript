import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { CanonicalProgram, ObjectValueNode, Value, ValueNode } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "extend-list" syntax: "1.6.0" }\n';
const BASE = `${META}@skills {
  s: {
    description: "d"
    references: ["./a.md", "./b.md"]
    examples: ["one"]
    requires: ["lint"]
    scripts: ["a.sh"]
    allowedTools: ["Read"]
    inputs: { log: { description: "Log" options: ["a"] } }
    metadata: { tags: ["x"] }
  }
  named: { description: "d" examples: { one: { input: "i" output: "o" } } }
  locked: { description: "d" allowedTools: ["Read"] sealed: ["allowedTools"] }
}
`;
const SKILL_MD =
  '---\nname: y\ndescription: d\ninputs:\n  one:\n    description: File\n---\nBODY\n';

describe('@extend with a path into a skill: lists and contracts', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-extend-list-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function run(
    statements: string,
    files: Record<string, string> = { 'base.prs': BASE }
  ): Promise<{ ast: CanonicalProgram | null | undefined; errors: string[] }> {
    const all = { ...files, 'project.prs': `${META}${statements}\n` };
    for (const [name, text] of Object.entries(all)) {
      await mkdir(dirname(join(dir, name)), { recursive: true });
      await writeFile(join(dir, name), text);
    }
    const resolver = new Resolver({
      registryPath: dir,
      projectRoot: dir,
      localPath: join(dir, '.promptscript'),
      cache: false,
    });
    const { canonicalAst, errors } = await resolver.resolve(join(dir, 'project.prs'));
    return { ast: canonicalAst, errors: errors.map((error) => error.message) };
  }

  async function skill(extend: string, name = 's'): Promise<Record<string, Value>> {
    const { ast, errors } = await run(`@inherit ./base\n${extend}`);
    expect(errors).toEqual([]);
    const content = ast?.blocks.find((block) => block.name === 'skills')?.content;
    if (content?.type !== 'ObjectContent') throw new Error('No @skills block');
    return content.properties[name] as Record<string, Value>;
  }

  it.each([
    ['references', '"./c.md"', ['./a.md', './b.md', './c.md']],
    ['references', '"!./a.md"\n  - "./c.md"', ['./b.md', './c.md']],
    ['examples', '"two"', ['one', 'two']],
    ['requires', '"test"', ['lint', 'test']],
    ['scripts', '"b.sh"', ['a.sh', 'b.sh']],
    ['allowedTools', '"Bash"', ['Bash']],
  ])('merges a list into %s: %s', async (property, items, expected) => {
    const byPath = await skill(`@extend skills.s.${property} {\n  - ${items}\n}`);
    const list = items.replace('\n  - ', ', ');
    const byName = await skill(`@extend skills.s { ${property}: [${list}] }`);

    expect(byPath[property]).toEqual(expected);
    expect(byPath).toEqual(byName);
  });

  it('keeps which file added a reference', async () => {
    const { __referenceSources: sources } = await skill(
      '@extend skills.s.references {\n  - "./c.md"\n}'
    );

    expect(sources).toEqual({ './c.md': join(dir, 'project.prs') });
  });

  it('creates a list which the base does not have', async () => {
    const { references } = await skill(
      '@extend skills.named.references {\n  - "./c.md"\n}',
      'named'
    );

    expect(references).toEqual(['./c.md']);
  });

  it('replaces named examples with a list, as without a path', async () => {
    const { examples } = await skill('@extend skills.named.examples {\n  - "two"\n}', 'named');

    expect(examples).toEqual(['two']);
  });

  it('keeps a list when the body is empty', async () => {
    const { references } = await skill('@extend skills.s.references { }');

    expect(references).toEqual(['./a.md', './b.md']);
  });

  it('adds to a list below a property', async () => {
    const { inputs, metadata } = await skill(
      '@extend skills.s.inputs.log.options {\n  - "b"\n}\n@extend skills.s.metadata.tags {\n  - "y"\n}'
    );

    expect(inputs).toEqual({ log: { description: 'Log', options: ['a', 'b'] } });
    expect(metadata).toEqual({ tags: ['x', 'y'] });
  });

  it('does not change a sealed list', async () => {
    const { errors } = await run(
      '@inherit ./base\n@extend skills.locked.allowedTools {\n  - "Bash"\n}'
    );

    expect(errors.join()).toContain("Cannot override sealed property 'allowedTools'");
  });

  it.each(['sealed', 'composedFrom', 'references', 'content', 'inputs'])(
    'keeps a contract field with the name %s',
    async (name) => {
      const { inputs } = await skill(
        `@extend skills.s.inputs { ${name}: { description: "first" type: string } }
@extend skills.s.inputs { ${name}: { description: "second" } other: { description: "o" } }`
      );

      expect(inputs).toMatchObject({
        log: { description: 'Log' },
        [name]: { description: 'second', type: expect.anything() },
        other: { description: 'o' },
      });
    }
  );

  it('does not read a contract field called sealed as the seal of a skill', async () => {
    const { inputs } = await skill(
      `@extend skills.s.inputs { sealed: ["content"] }
@extend skills.s.inputs { content: { description: "c" } }`
    );

    expect(inputs).toMatchObject({ sealed: ['content'], content: { description: 'c' } });
  });

  describe('with an empty contract', () => {
    const field = (node: ValueNode, name: string): ValueNode => {
      const found = (node as ObjectValueNode).fields.find((candidate) => candidate.name === name);
      if (!found) throw new Error(`No field ${name}`);
      return found.value;
    };

    it.each([
      '@extend skills.y { inputs: { } }',
      '@extend skills { y: { inputs: { } } }',
      '@extend skills.y.inputs { }',
      '@extend skills.y { }',
      '@extend skills { y: { } }',
      '@extend skills.y { inputs: { more: { description: "m" } } }',
    ])('keeps the positions of the import: %s', async (extend) => {
      const { ast, errors } = await run(`@use ./imp/y/SKILL.md\n${extend}`, {
        'imp/y/SKILL.md': SKILL_MD,
      });

      expect(errors).toEqual([]);
      const entry = ast?.blocks
        .find((block) => block.name === 'skills')
        ?.body.entries.find(
          (candidate) => candidate.type === 'FieldEntry' && candidate.name === 'y'
        );
      if (entry?.type !== 'FieldEntry') throw new Error('No skill y');
      const inputs = field(entry.value, 'inputs');
      const one = field(inputs, 'one');
      const isEmpty = !extend.includes('more');
      expect(inputs.loc.file).toBe(join(dir, isEmpty ? 'imp/y/SKILL.md' : 'project.prs'));
      expect(one.loc.file).toBe(join(dir, 'imp/y/SKILL.md'));
      expect(field(one, 'description').loc.file).toBe(join(dir, 'imp/y/SKILL.md'));
    });
  });
});
