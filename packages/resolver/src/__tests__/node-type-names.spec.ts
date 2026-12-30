import { describe, expect, it } from 'vitest';
import type { Value } from '@promptscript/core';
import { blockEntry, useSkillProject } from './skill-project.js';

const META = '@meta { id: "node-type" syntax: "1.6.0" }\n';

/** The types of the parser nodes, which an author can use as a value too, and any other. */
const NODE_TYPES = [
  'anything',
  'TextContent',
  'ObjectContent',
  'ArrayContent',
  'MixedContent',
  'TypeExpression',
  'TemplateExpression',
];

describe.each(NODE_TYPES)('a map with the field type: "%s"', (type) => {
  const project = useSkillProject();

  async function entry(block: string, name: string, base: string, extend: string): Promise<Value> {
    const { ast, errors } = await project.resolve({
      'base.prs': `${META}${base}\n`,
      'project.prs': `${META}@inherit ./base\n${extend}\n`,
    });
    expect(errors).toEqual([]);
    return blockEntry(ast, block, name);
  }

  const SKILL = `@skills {
  r: {
    description: "O"
    type: "${type}"
    inputs: { a: { description: "A" } }
    metadata: { type: "${type}" k: "1" }
  }
}`;
  const base = {
    description: 'O',
    type,
    inputs: { a: { description: 'A' } },
    metadata: { type, k: '1' },
  };

  it.each([
    ['@extend skills.r { description: "N" }', { description: 'N' }],
    ['@extend skills { r: { description: "N" } }', { description: 'N' }],
    [
      '@extend skills.r.inputs { b: { description: "B" } }',
      { inputs: { a: { description: 'A' }, b: { description: 'B' } } },
    ],
    ['@extend skills.r.metadata { j: "2" }', { metadata: { type, k: '1', j: '2' } }],
    ['@extend skills.r { metadata: { j: "2" } }', { metadata: { type, k: '1', j: '2' } }],
  ])('keeps all fields of a skill: %s', async (extend, changed) => {
    const skill = await entry('skills', 'r', SKILL, extend);

    expect(skill).toMatchObject({ ...base, ...changed });
  });

  it('keeps the fields when the @extend writes the type', async () => {
    const skill = await entry(
      'skills',
      'r',
      SKILL.replace(`    type: "${type}"\n`, ''),
      `@extend skills { r: { type: "${type}" license: "MIT" } }`
    );

    expect(skill).toMatchObject({ ...base, license: 'MIT' });
  });

  it('merges a contract which has a field called type', async () => {
    const skill = await entry(
      'skills',
      'r',
      '@skills { r: { description: "O" params: { type: "' + type + '" a: "1" } } }',
      '@extend skills.r { params: { b: "2" } }'
    );

    expect(skill).toMatchObject({ params: { type, a: '1', b: '2' } });
  });

  it('merges a map of another block', async () => {
    const context = `@context { service: { type: "${type}" tags: ["a"] } }`;

    const byPath = await entry('context', 'service', context, '@extend context.service { b: "2" }');
    const byName = await entry(
      'context',
      'service',
      context,
      '@extend context { service: { tags: ["b"] } }'
    );
    const inherited = await entry(
      'context',
      'service',
      context,
      '@context { service: { b: "2" } }'
    );

    expect(byPath).toEqual({ type, tags: ['a'], b: '2' });
    expect(byName).toEqual({ type, tags: ['a', 'b'] });
    expect(inherited).toEqual({ type, tags: ['a'], b: '2' });
  });

  it.each([
    '@extend context.service { """Text""" b: "2" }',
    '@extend context.service { """Text""" }\n@extend context.service { b: "2" }',
    '@extend context { service: { b: "2" } }',
    '@extend skills.r.metadata { """Text""" b: "2" }\n@extend skills.r.metadata { c: "3" }',
    '@override context.service.b { """Text""" }',
  ])('gives the program of any other type, with its positions: %s', async (extend) => {
    const program = async (word: string): Promise<string> => {
      const { ast, errors } = await project.resolve({
        'base.prs':
          `${META}${SKILL}\n@context { service: { type: "${type}" b: "1" } }\n`.replaceAll(
            type,
            word
          ),
        'project.prs': `${META}@inherit ./base\n${extend}\n`,
      });
      expect(errors).toEqual([]);
      return JSON.stringify(ast).replaceAll(`"${word}"`, '"WORD"');
    };
    // The nodes of the program have the type too, so compare them without it
    const withoutNodes = (text: string): string => text.replaceAll(`"${type}"`, '"WORD"');

    const other = 'x'.repeat(type.length);

    expect(await program(type)).toEqual(withoutNodes(await program(other)));
  });

  it('fills the parameters of the map', async () => {
    const { ast, errors } = await project.resolve({
      'base.prs': `@meta { id: "base" syntax: "1.6.0" params: { name: string } }
@context { service: { type: "${type}" owner: "{{name}} team" } }\n`,
      'project.prs': `${META}@inherit ./base(name: "Docs")\n`,
    });

    expect(errors).toEqual([]);
    expect(blockEntry(ast, 'context', 'service')).toEqual({ type, owner: 'Docs team' });
  });

  it('reads the requires of a guard', async () => {
    const guards = await entry(
      'guards',
      'top',
      `@guards {
  low: { applyTo: ["*.ts"] content: "Low" }
  top: { type: "${type}" applyTo: ["*.ts"] requires: ["low"] content: "Top" }
}`,
      ''
    );

    expect(guards).toMatchObject({ type, __resolvedRequires: [{ name: 'low' }] });
  });
});

describe('a type expression of the parser', () => {
  const project = useSkillProject();

  it('is no map, so it replaces the contract', async () => {
    const { ast, errors } = await project.resolve({
      'project.prs': `${META}@skills { r: { description: "O" inputs: { a: { description: "A" } } } }
@extend skills.r { inputs: string }\n`,
    });

    expect(errors).toEqual([]);
    expect(blockEntry(ast, 'skills', 'r')['inputs']).toMatchObject({
      type: 'TypeExpression',
      kind: 'string',
    });
  });

  it.each(['string', '{{name}}'])('is no skill: %s', async (value) => {
    const { errors } = await project.resolve({
      'project.prs': `${META}@skills { r: { description: "O" } }
@extend skills { r: ${value} }\n`,
    });

    expect(errors[0]).toContain("Skill 'r' extension must use named object fields");
  });
});
