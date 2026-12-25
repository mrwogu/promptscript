import { describe, expect, it } from 'vitest';
import type { CanonicalProgram } from '@promptscript/core';
import { blockEntry, useSkillProject } from './skill-project.js';

const META = '@meta { id: "extend-path" syntax: "1.6.0" }\n';
const BASE = `${META}@agents { a: { description: "d" content: "C" metadata: { q: "1" } } }
@skills {
  s: {
    description: "d"
    inputs: { log: { description: "Log" } }
    outputs: { file: { description: "File" } }
    params: { language: "go" }
    metadata: { owner: "docs" nested: { k: 1 } }
    examples: { one: { input: "i" output: "o" } }
  }
}
`;
const SKILL_MD =
  '---\nname: s\ndescription: d\ninputs:\n  log:\n    description: File\n---\nBODY\n';

/** The paths of all resolver keys below a value. */
function internalKeys(value: unknown, path: string): string[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key.startsWith('__') ? [`${path}.${key}`] : internalKeys(child, `${path}.${key}`)
  );
}

describe('@extend with a path into a property of a skill', () => {
  const project = useSkillProject();

  async function resolve(
    extend: string,
    files: Record<string, string> = {}
  ): Promise<CanonicalProgram> {
    const { ast, errors } = await project.resolve({
      'base.prs': BASE,
      ...files,
      'project.prs': `${META}@inherit ./base\n${extend}\n`,
    });
    expect(errors).toEqual([]);
    if (!ast) throw new Error('No program');
    return ast;
  }

  const layer = (property: string, strategy: string, action: string): Record<string, string> => ({
    property,
    source: project.path('project.prs'),
    strategy,
    action,
  });

  it.each([
    ['inputs', '{ added: { description: "New" } }', 'inputs', 'merge', 'merged'],
    ['inputs.log', '{ required: true }', 'inputs', 'merge', 'merged'],
    ['outputs', '{ added: { description: "New" } }', 'outputs', 'merge', 'merged'],
    ['params', '{ language: "rust" }', 'params', 'merge', 'merged'],
    ['metadata', '{ team: "core" }', 'metadata', 'unknown', 'merged'],
    ['metadata.nested', '{ j: 2 }', 'metadata', 'unknown', 'merged'],
    ['examples', '{ two: { input: "i" output: "o" } }', 'examples', 'append', 'appended'],
  ])('records %s on the skill only', async (path, body, property, strategy, action) => {
    const skill = blockEntry(await resolve(`@extend skills.s.${path} ${body}`), 'skills', 's');

    expect(skill['__layerTrace']).toEqual([layer(property, strategy, action)]);
    expect(internalKeys(skill[property], property)).toEqual([]);
  });

  it.each([
    ['skills.s.content { """More""" }', 'append', 'appended'],
    ['skills.s { content: "New" }', 'replace', 'replaced'],
  ])('records %s on the content', async (extend, strategy, action) => {
    const skill = blockEntry(await resolve(`@extend ${extend}`), 'skills', 's');

    expect(skill['__layerTrace']).toEqual([layer('content', strategy, action)]);
  });

  it('adds the field to the contract and keeps the ones of the base', async () => {
    const extend = '@extend skills.s.inputs { added: { description: "New" } }';

    const skill = blockEntry(await resolve(extend), 'skills', 's');

    expect(skill['inputs']).toEqual({
      log: { description: 'Log' },
      added: { description: 'New' },
    });
  });

  it('writes the contract into the frontmatter of SKILL.md', async () => {
    const extend = `@extend skills.s.inputs { added: { description: "New" } }
@extend skills.s.inputs.log { required: true }`;

    const ast = await resolve(extend, { '.promptscript/skills/s/SKILL.md': SKILL_MD });

    const raw = blockEntry(ast, 'skills', 's')['__rawFrontmatter'];
    expect(raw).toContain('description: "Log"');
    expect(raw).toContain('required: true');
    expect(raw).toContain('added:');
    expect(raw).not.toContain('__');
  });

  it('keeps the entries of all layers in their order', async () => {
    const extend = `@extend skills.s { description: "New" }
@extend skills.s.inputs { added: { description: "New" } }`;

    const skill = blockEntry(await resolve(extend), 'skills', 's');

    expect(skill['__layerTrace']).toEqual([
      layer('description', 'replace', 'replaced'),
      layer('inputs', 'merge', 'merged'),
    ]);
  });

  it('records nothing on a skill which the path creates', async () => {
    const ast = await resolve('@extend skills.other.inputs { a: { description: "A" } }');

    expect(blockEntry(ast, 'skills', 'other')).toEqual({ inputs: { a: { description: 'A' } } });
  });

  it('records the entry when the block also has a text', async () => {
    const base = BASE.replace('@skills {', '@skills {\n  """Intro"""');
    const extend = '@extend skills.s.inputs { added: { description: "New" } }';

    const ast = await resolve(extend, { 'base.prs': base });

    const content = ast.blocks.find((block) => block.name === 'skills')?.content;
    if (content?.type !== 'MixedContent') throw new Error('No text and skills');
    expect(content.text?.value).toBe('Intro');
    expect(content.properties['s']).toMatchObject({
      inputs: { log: { description: 'Log' }, added: { description: 'New' } },
      __layerTrace: [layer('inputs', 'merge', 'merged')],
    });
  });

  it.each(['{ added: { description: "New" } }', '{\n  - "a"\n}'])(
    'leaves a block which has only a text as it is: %s',
    async (body) => {
      const base = `${META}@skills {\n  """Intro"""\n}\n`;

      const ast = await resolve(`@extend skills.s.inputs ${body}`, { 'base.prs': base });

      expect(ast.blocks.find((block) => block.name === 'skills')?.content).toMatchObject({
        type: 'TextContent',
        value: 'Intro',
      });
    }
  );

  it('does not let a path overwrite the data of the resolver', async () => {
    const ast = await resolve(`@extend skills.s { description: "New" }
@extend skills.s.__layerTrace { a: 1 }`);

    expect(blockEntry(ast, 'skills', 's')['__layerTrace']).toEqual([
      layer('description', 'replace', 'replaced'),
    ]);
  });

  it.each([
    '__rawFrontmatter',
    '__outputDir',
    '__baseSource',
    '__referenceSources',
    '__composedFrom',
    '__other',
    'composedFrom',
  ])('does not let an @extend write %s', async (key) => {
    const files = { '.promptscript/skills/s/SKILL.md': SKILL_MD };
    const contract = '@extend skills.s.inputs { added: { description: "New" } }';
    const plain = blockEntry(await resolve(contract, files), 'skills', 's');

    const byPath = await resolve(`${contract}\n@extend skills.s.${key} { a: "x" }`, files);
    const text = await resolve(`${contract}\n@extend skills.s.${key} { """x""" }`, files);
    const byName = await resolve(`${contract}\n@extend skills.s { ${key}: "x" }`, files);

    // The contract of the @extend is still filled into the frontmatter
    expect(plain['__rawFrontmatter']).toContain('added:');
    for (const ast of [byPath, text, byName]) {
      expect(blockEntry(ast, 'skills', 's')).toEqual(plain);
    }
  });

  it.each([
    '@extend skills.new { description: "N" __layerTrace: { a: "x" } __own: "x" sealed: ["description"] }',
    '@extend skills { new: { description: "N" __layerTrace: { a: "x" } __own: "x" sealed: ["description"] } }',
  ])('takes no key of the resolver into a new skill: %s', async (statement) => {
    const created = await resolve(statement);
    const extended = await resolve(`${statement}\n@extend skills.new { license: "MIT" }`);

    const skill = { description: 'N', sealed: ['description'] };
    expect(blockEntry(created, 'skills', 'new')).toEqual(skill);
    expect(blockEntry(extended, 'skills', 'new')).toEqual({
      ...skill,
      license: 'MIT',
      __layerTrace: [expect.objectContaining({ property: 'license' })],
    });
  });

  it('keeps the names of the author in a contract, by path and by name', async () => {
    const field = '__layerTrace: { description: "F" }';
    for (const property of ['inputs', 'outputs']) {
      const byPath = await resolve(`@extend skills.s.${property} { ${field} }`);
      const byName = await resolve(`@extend skills.s { ${property}: { ${field} } }`);

      const contract = blockEntry(byPath, 'skills', 's')[property];
      expect(contract).toHaveProperty('__layerTrace', { description: 'F' });
      expect(contract).toEqual(blockEntry(byName, 'skills', 's')[property]);
    }
  });

  it('records nothing on an agent', async () => {
    const ast = await resolve(
      '@extend agents.a.metadata { z: "1" }\n@extend agents.a { model: "m" }'
    );

    const agent = blockEntry(ast, 'agents', 'a');
    expect(agent['metadata']).toEqual({ q: '1', z: '1' });
    expect(internalKeys(agent, 'a')).toEqual([]);
  });
});
