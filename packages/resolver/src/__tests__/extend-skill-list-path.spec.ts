import { describe, expect, it } from 'vitest';
import type { ObjectValueNode, Value, ValueNode } from '@promptscript/core';
import { blockEntry, useSkillProject } from './skill-project.js';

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
  map: {
    description: "d"
    metadata: {
      references: ["m"] requires: ["m"] scripts: ["m"] examples: ["m"] l: ["m"] plain: "m"
      sub: { references: ["m"] requires: ["m"] scripts: ["m"] examples: ["m"] l: ["m"] }
    }
    inputs: { log: { description: "Log" references: ["m"] requires: ["m"] scripts: ["m"] examples: ["m"] l: ["m"] } }
  }
  named: { description: "d" examples: { one: { input: "i" output: "o" } } }
  locked: { description: "d" allowedTools: ["Read"] sealed: ["allowedTools"] }
}
`;
const REFERENCES = { 'a.md': 'a', 'b.md': 'b', 'c.md': 'c' };
const SKILL_MD =
  '---\nname: y\ndescription: d\ninputs:\n  one:\n    description: File\n---\nBODY\n';

describe('@extend with a path into a skill: lists and contracts', () => {
  const project = useSkillProject();

  const run = (
    statements: string,
    files: Record<string, string> = { 'base.prs': BASE }
  ): ReturnType<typeof project.resolve> =>
    project.resolve({ ...REFERENCES, ...files, 'project.prs': `${META}${statements}\n` });

  async function skill(extend: string, name = 's'): Promise<Record<string, Value>> {
    const { ast, errors } = await run(`@inherit ./base\n${extend}`);
    expect(errors).toEqual([]);
    return blockEntry(ast, 'skills', name);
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

    expect(sources).toEqual({ './c.md': project.path('project.prs') });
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

  describe('in an object body below a property', () => {
    const NAMES = ['references', 'requires', 'scripts', 'examples', 'l'];
    const body = (...items: string[]): string =>
      NAMES.map((name) => `${name}: ${JSON.stringify(items)}`).join(' ');
    const lists = (...items: string[]): Record<string, string[]> =>
      Object.fromEntries(NAMES.map((name) => [name, items]));

    it('appends like the @extend of the skill', async () => {
      const byPath = await skill(
        `@extend skills.map.metadata { ${body('m', 'n')} plain: "n" }`,
        'map'
      );
      const byName = await skill(
        `@extend skills.map { metadata: { ${body('m', 'n')} plain: "n" } }`,
        'map'
      );

      expect(byPath['metadata']).toMatchObject({ ...lists('m', 'n'), plain: 'n' });
      expect(byPath).toEqual(byName);
    });

    it('appends a text block like the @extend of the skill', async () => {
      const text = 'plain: """n"""';
      const base = BASE.replace('plain: "m"', 'plain: """m"""');
      const plain = async (extend: string): Promise<unknown> => {
        const { ast, errors } = await run(`@inherit ./base\n${extend}`, { 'base.prs': base });
        expect(errors).toEqual([]);
        const metadata = blockEntry(ast, 'skills', 'map')['metadata'] as Record<string, Value>;
        return metadata['plain'];
      };

      const merged = { type: 'TextContent', value: 'm\n\nn' };
      expect(await plain(`@extend skills.map.metadata { ${text} }`)).toMatchObject(merged);
      expect(await plain(`@extend skills.map { metadata: { ${text} } }`)).toMatchObject(merged);
    });

    it('appends in a nested object like the @extend of the skill', async () => {
      const byPath = await skill(`@extend skills.map.metadata.sub { ${body('n')} }`, 'map');
      const byName = await skill(
        `@extend skills.map { metadata: { sub: { ${body('n')} } } }`,
        'map'
      );

      expect(byPath['metadata']).toMatchObject({ ...lists('m'), sub: lists('m', 'n') });
      expect(byPath).toEqual(byName);
    });

    it.each(['.log { BODY }', ' { log: { BODY } }'])(
      'appends in a contract: inputs%s',
      async (path) => {
        const { inputs } = await skill(
          `@extend skills.map.inputs${path.replace('BODY', body('n'))}`,
          'map'
        );

        expect(inputs).toEqual({ log: { description: 'Log', ...lists('m', 'n') } });
      }
    );

    it.each([
      ['metadata', (items: string) => `.metadata { ${items} }`],
      ['metadata', (items: string) => ` { metadata: { ${items} } }`],
      ['inputs', (items: string) => `.inputs.log { ${items} }`],
    ])('appends the lists of three layers to %s', async (property, statement) => {
      const { ast, errors } = await run(
        `@inherit ./mid\n@extend skills.map${statement(body('o'))}`,
        {
          'base.prs': BASE,
          'mid.prs': `${META}@inherit ./base\n@extend skills.map${statement(body('n'))}\n`,
        }
      );

      expect(errors).toEqual([]);
      const value = blockEntry(ast, 'skills', 'map')[property] as Record<string, Value>;
      expect(property === 'inputs' ? value['log'] : value).toMatchObject(lists('m', 'n', 'o'));
    });
  });

  it('keeps the place of a text for a field of the author', async () => {
    const base = `${META}@skills { s: { description: "d" note: """old""" more: """old""" } }`;
    const line = '@extend skills.s { note: """new""" more: { a: "1" } }';

    const { ast } = await run(`@inherit ./base\n${line}`, { 'base.prs': base });

    const { note, more } = blockEntry(ast, 'skills', 's');
    const column = line.indexOf('"""') + 4;
    expect(note).toMatchObject({ value: 'new', loc: { line: 3, column } });
    expect(more).toEqual({ a: '1' });
  });

  it('keeps a map of the author with the type of a node', async () => {
    const fields = 'type: "TextContent" owner: "docs"';
    const files = {
      'base.prs': `${META}@skills { s: { description: "d" metadata: { ${fields} } } }`,
    };

    for (const extend of [
      '@extend skills.s { metadata: { team: "core" } }',
      '@extend skills.s.metadata { team: "core" }',
    ]) {
      const { ast, errors } = await run(`@inherit ./base\n${extend}`, files);
      expect(errors).toEqual([]);
      const { metadata } = blockEntry(ast, 'skills', 's');
      expect(metadata).toEqual({ type: 'TextContent', owner: 'docs', team: 'core' });
    }
  });

  it('keeps the other fields of a map with the type and the properties of an object', async () => {
    const own = '{ type: "ObjectContent" properties: { a: "1" } owner: "docs" }';
    const files = { 'base.prs': `${META}@skills { s: { description: "d" own: ${own} } }` };

    for (const extend of [
      '@extend skills.s { own: { b: "2" } }',
      '@extend skills.s.own { b: "2" }',
    ]) {
      const { ast } = await run(`@inherit ./base\n${extend}`, files);
      expect(blockEntry(ast, 'skills', 's')['own']).toEqual({
        type: 'ObjectContent',
        properties: { a: '1' },
        owner: 'docs',
        b: '2',
      });
    }
  });

  it('takes a map with the type and the elements of a list for a map', async () => {
    const files = {
      'base.prs': `${META}@skills { s: { description: "d" own: { owner: "docs" } } }`,
    };
    const list = 'type: "ArrayContent" elements: ["x"]';

    for (const extend of [
      `@extend skills.s { own: { ${list} } }`,
      `@extend skills.s.own { ${list} }`,
    ]) {
      const { ast } = await run(`@inherit ./base\n${extend}`, files);
      expect(blockEntry(ast, 'skills', 's')['own']).toEqual({
        owner: 'docs',
        type: 'ArrayContent',
        elements: ['x'],
      });
    }
  });

  it('adds fields to a value with a text and fields', async () => {
    const files = {
      'base.prs': `${META}@skills { s: { description: "d" custom: { a: "1" l: [1] } } }
@extend skills.s.custom {\n  """T"""\n  b: "2"\n}`,
    };
    const statements = [
      '@extend skills.s { custom: { c: "3" l: ["1"] } }',
      '@extend skills.s.custom { c: "3" l: ["1"] }',
    ];

    for (const statement of statements) {
      const { ast, errors } = await run(`@inherit ./base\n${statement}`, files);
      expect(errors).toEqual([]);
      const custom = blockEntry(ast, 'skills', 's')['custom'] as Record<string, Value>;
      expect(custom).toMatchObject({ type: 'MixedContent', text: { value: 'T' } });
      expect(custom['properties']).toEqual({ a: '1', b: '2', c: '3', l: [1, '1'] });
      expect(custom).not.toHaveProperty('c');
    }
  });

  it('replaces a text in a map with an object', async () => {
    const files = {
      'base.prs': `${META}@skills { s: {
  description: "d"
  inputs: { log: { description: """T""" kept: "1" } }
  metadata: { description: """T""" kept: "1" }
} }`,
    };
    const field = '{ description: { a: "b" } }';

    for (const [property, extend] of [
      ['inputs', `@extend skills.s.inputs.log ${field}`],
      ['metadata', `@extend skills.s.metadata ${field}`],
      ['metadata', `@extend skills.s { metadata: ${field} }`],
    ] as const) {
      const { ast, errors } = await run(`@inherit ./base\n${extend}`, files);
      expect(errors).toEqual([]);
      const map = blockEntry(ast, 'skills', 's')[property] as Record<string, Value>;
      const expected = { description: { a: 'b' }, kept: '1' };
      expect(map).toEqual(property === 'inputs' ? { log: expected } : expected);
    }
  });

  it('writes each item of a new list once', async () => {
    const { requires, scripts } = await skill(
      '@extend skills.named { requires: ["a", "a", "!b"] }\n@extend skills.named.scripts {\n  - "x"\n  - "x"\n}',
      'named'
    );

    expect([requires, scripts]).toEqual([['a'], ['x']]);
  });

  it('does not take a file in a parent folder for one in the folder', async () => {
    const { references } = await skill(
      '@extend skills.s.references {\n  - "!../a.md"\n  - "../b.md"\n  - "!./b.md"\n}'
    );

    expect(references).toEqual(['./a.md', '../b.md']);
  });

  it('keeps a number and a text with the same digits, and each only once', async () => {
    const base = BASE.replace('tags: ["x"]', 'tags: [1, true]');
    const items = '1, "1", "true", "1"';
    const statements = [
      `@extend skills.s { metadata: { tags: [${items}] } }`,
      `@extend skills.s.metadata { tags: [${items}] }`,
      '@extend skills.s.metadata.tags {\n  - "1"\n  - "true"\n  - "1"\n}',
    ];

    for (const statement of statements) {
      const { ast, errors } = await run(`@inherit ./base\n${statement}`, { 'base.prs': base });
      expect(errors).toEqual([]);
      expect(blockEntry(ast, 'skills', 's')['metadata']).toEqual({ tags: [1, true, '1', 'true'] });
    }
  });

  it.each(['["""content"""]', '"content"', '"""content"""'])(
    'seals the property which sealed: %s names',
    async (sealed) => {
      const base = `@skills { s: { description: "d" content: "c" sealed: ${sealed} } }\n`;

      const { errors } = await run('@inherit ./base\n@extend skills.s { content: "n" }', {
        'base.prs': `@meta { id: "base" syntax: "1.7.0" }\n${base}`,
      });

      expect(errors.join()).toContain("Cannot override sealed property 'content'");
    }
  );

  it('does not change a sealed list', async () => {
    const { errors } = await run(
      '@inherit ./base\n@extend skills.locked.allowedTools {\n  - "Bash"\n}'
    );

    expect(errors.join()).toContain("Cannot override sealed property 'allowedTools'");
  });

  it.each([
    '@extend skills.locked { allowedTools: ["Bash"] }',
    '@extend skills { locked: { allowedTools: ["Bash"] } }',
    '@extend skills.locked.allowedTools {\n  - "Bash"\n}',
  ])('names the line of the statement which changes a sealed list: %s', async (statement) => {
    const { errors, places } = await run(`@inherit ./base\n\n${statement}`);

    expect(errors.join()).toContain("Cannot override sealed property 'allowedTools'");
    expect(places).toEqual(['project.prs:4']);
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

  it.each(['constructor', 'prototype'])('keeps a contract field called %s', async (name) => {
    const field = `{ ${name}: { description: "c" } }`;
    const both = {
      log: { description: 'Log', options: ['a'] },
      [name]: { description: 'c' },
      b: { description: 'b' },
    };

    const byPath = await skill(
      `@extend skills.s.inputs ${field}\n@extend skills.s.inputs { b: { description: "b" } }`
    );
    const byName = await skill(
      `@extend skills.s { inputs: ${field} }\n@extend skills.s.inputs { b: { description: "b" } }`
    );

    expect(byPath['inputs']).toEqual(both);
    expect(byName).toMatchObject({ inputs: both });
  });

  it('refuses a contract field called __proto__', async () => {
    const extend = '@extend skills.s.inputs { __proto__: { description: "p" } }';

    const { errors } = await run(`@inherit ./base\n${extend}`);

    expect(errors.join()).toContain('"__proto__" is reserved');
  });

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
      expect(inputs.loc.file).toBe(project.path(isEmpty ? 'imp/y/SKILL.md' : 'project.prs'));
      expect(one.loc.file).toBe(project.path('imp/y/SKILL.md'));
      expect(field(one, 'description').loc.file).toBe(project.path('imp/y/SKILL.md'));
    });
  });
});
