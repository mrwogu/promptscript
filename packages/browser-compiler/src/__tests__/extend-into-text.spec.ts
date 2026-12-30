import { describe, expect, it } from 'vitest';
import { isNodeOfType, type Value } from '@promptscript/core';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const SOURCE = `@meta { id: "t" syntax: "1.6.0" }
@agents { r: { description: "d" content: """BODY""" } }
@standards { a: { x: """OLD""" y: { } } }
@extend standards.a.y { """TEXT""" z: { q: "1" } }
@skills { s: { description: "d" note: """N""" metadata: { nest: { deep: """D""" } } custom: { a: "1" } } }
@extend skills.s.custom { """T""" b: "2" }
`;

async function resolve(statement: string): Promise<Record<string, Value>> {
  const fs = new VirtualFileSystem({ 'project.prs': `${SOURCE}${statement}\n` });
  const { ast, errors } = await new BrowserResolver({ fs }).resolve('project.prs');
  if (errors.length > 0) throw errors[0];
  const [a, s] = ['standards', 'skills'].map((name) => {
    const content = ast?.blocks.find((block) => block.name === name)?.content;
    return Object.values((content as unknown as { properties: Record<string, Value> }).properties);
  });
  return { ...(a![0] as Record<string, Value>), ...(s![0] as Record<string, Value>) };
}

/** The text and the fields of a value with both. */
function parts(value: Value | undefined): [string | undefined, unknown] {
  if (!isNodeOfType(value, 'MixedContent')) throw new Error('expected a text with fields');
  return [value.text?.value, value.properties];
}

describe('BrowserResolver: @extend into a text', () => {
  it('should add fields next to a text', async () => {
    const add = async (statement: string): Promise<unknown> =>
      parts((await resolve(`@extend ${statement}`))['x']);

    expect(await add('standards.a.x { m: "1" }')).toEqual(['OLD', { m: '1' }]);
    expect(await add('standards.a.x.m.b { c: "1" }')).toEqual(['OLD', { m: { b: { c: '1' } } }]);
    expect(await add('standards.a.x { """NEW""" m: "1" }')).toEqual(['OLD\n\nNEW', { m: '1' }]);
  });

  it('should take a text block written as the value as the text', async () => {
    const first = '@extend standards.a.x { value: """NEW""" m: "1" }';
    const { x } = await resolve(`${first}\n@extend standards.a.x { """B""" n: "2" }`);
    expect(parts(x)).toEqual(['NEW\n\nB', { m: '1', n: '2' }]);
  });

  it.each(['{{who}}', 'string'])('should replace %s with a text with fields', async (existing) => {
    const { x } = await resolve(
      `@override standards.a.x { ${existing} }\n@extend standards.a.x { """MORE""" m: "1" }`
    );
    expect(parts(x)).toEqual(['MORE', { m: '1' }]);
  });

  it.each(['{{who}}', 'string'])('should replace %s with written fields', async (existing) => {
    const set = `@override standards.a.x { ${existing} }\n@extend`;
    expect((await resolve(`${set} standards.a.x { m: "1" }`))['x']).toEqual({ m: '1' });
    expect((await resolve(`${set} standards.a { x: { m: "1" } }`))['x']).toEqual({ m: '1' });
    expect((await resolve(`${set} standards.a.x.other.deep { """x""" }`))['x']).toMatchObject({
      other: { deep: { type: 'TextContent', value: 'x' } },
    });
  });

  it.each([
    ['a map', '{ z: "1" }', 'BODY'],
    ['a string', '"old"', 'BODY'],
    ['a list', '["old"]', 'BODY'],
    ['a text', '"""T"""', 'T\n\nBODY'],
  ])('should write a text over %s the same by path and by name', async (_name, base, text) => {
    for (const first of ['.n { """BODY""" }', ' { n: """BODY""" }']) {
      const set = `@extend standards.a { n: ${base} }\n@extend standards.a${first}\n@extend standards.a`;

      expect(parts((await resolve(`${set}.n { m: "1" }`))['n'])).toEqual([text, { m: '1' }]);
      expect(parts((await resolve(`${set} { n: { m: "1" } }`))['n'])).toEqual([text, { m: '1' }]);
      expect((await resolve(`${set}.n { """MORE""" }`))['n']).toMatchObject({
        type: 'TextContent',
        value: `${text}\n\nMORE`,
      });
      await expect(resolve(`${set}.n.text { m: "1" }`)).rejects.toThrow(
        'only be written with text'
      );
    }
  });

  it('should write a string where a text is read as a string', async () => {
    const { model, content } = await resolve(
      '@extend skills.s.model { """opus""" }\n@extend skills.s.content { """C""" }'
    );
    expect(model).toBe('opus');
    expect(content).toMatchObject({ type: 'TextContent', value: 'C' });
  });

  it('should take a type and a loc for fields of the author', async () => {
    for (const extend of [
      'standards.a.x { type: "t" loc: "l" }',
      'standards.a { x: { type: "t" loc: "l" } }',
      'standards.a.x.type { """t""" }\n@extend standards.a.x.loc { """l""" }',
    ]) {
      const { x } = await resolve(`@extend ${extend}`);
      const [text, fields] = parts(x) as [string, Record<string, Value>];
      expect(text).toBe('OLD');
      const plain = Object.entries(fields).map(([key, value]) => [
        key,
        isNodeOfType(value, 'TextContent') ? value.value : value,
      ]);
      expect(Object.fromEntries(plain)).toEqual({ type: 't', loc: 'l' });
    }
  });

  it('should leave a string as it is without written fields', async () => {
    const set = '@extend standards.a { s: "S" }\n@extend';
    expect((await resolve(`${set} standards.a.s { }`))['s']).toBe('S');
    expect((await resolve(`${set} standards.a { s: { } }`))['s']).toBe('S');
  });

  it('should reach the fields and the text of a value with both', async () => {
    const after = async (statement: string): Promise<unknown> =>
      parts((await resolve(statement))['y']);

    const z = { q: '1' };
    const field = await after('@extend standards.a.y.z { m: "1" }');
    expect(field).toEqual(['TEXT', { z: { q: '1', m: '1' } }]);
    expect(await after('@extend standards.a.y.text { """B""" }')).toEqual(['TEXT\n\nB', { z }]);
    expect(await after('@override standards.a.y.text { "B" }')).toEqual(['B', { z }]);
  });

  it('should refuse fields where only a text can be', async () => {
    const step = resolve('@extend standards.a.y.text { m: "1" }');
    await expect(step).rejects.toThrow('can only be written with text');
    const body = resolve('@extend agents.r.content { m: "1" }');
    await expect(body).rejects.toThrow('The content of "r" in @agents can only be text');
  });

  it.each(['skills', 'agents', 'shortcuts', 'guards', 'workflows', 'prompts', 'examples'])(
    'should refuse a path below an entry of @%s which is a text',
    async (block) => {
      const base = `@meta { id: "t" syntax: "1.6.0" }\n@${block} { a: """body""" }\n`;
      for (const change of [
        'description { "q": "r" }',
        'metadata { x: "y" }',
        'requires { - "b" }',
      ]) {
        const extend = `@extend ${block}.a.${change}\n`;
        const header = '@meta { id: "p" syntax: "1.6.0" }\n';
        for (const files of [
          { 'project.prs': base + extend },
          { 'a.prs': base, 'project.prs': `${header}@inherit ./a\n${extend}` },
          { 'a.prs': base, 'project.prs': `${header}@use ./a\n${extend}` },
        ]) {
          const fs = new VirtualFileSystem(files);
          const { errors } = await new BrowserResolver({ fs }).resolve('project.prs');
          expect(errors.map(({ message }) => message).join()).toContain(
            `The entry "a" in @${block} can only be text`
          );
        }
      }
    }
  );

  it.each([
    ['skills.a { metadata: { x: "1" } }', '1'],
    ['skills { a: { metadata: { x: "1" } } }', '1'],
    ['skills.a.metadata { x: "1" }', '1'],
    ['skills.a.metadata.x { """1""" }', { type: 'TextContent', value: '1' }],
  ])('should write to a skill when an object replaced its text: %s', async (extend, x) => {
    const header = '@meta { id: "t" syntax: "1.6.0" }\n';
    const object = '@skills { a: { description: "D" content: "C" requires: ["b"] } }\n';
    const base = `${header}@skills { a: """body""" b: { description: "b" content: "c" } }\n`;
    const skill = { description: 'D', content: 'C', requires: ['b'], metadata: { x } };
    for (const how of ['@inherit', '@use']) {
      const fs = new VirtualFileSystem({
        'a.prs': base,
        'm.prs': `${header}${how} ./a\n${object}`,
        'layers.prs': `${header}${how} ./m\n@extend ${extend}\n`,
        'project.prs': `${header}${how} ./a\n${object}@extend ${extend}\n`,
      });
      for (const file of ['layers.prs', 'project.prs']) {
        const { ast, errors } = await new BrowserResolver({ fs }).resolve(file);
        expect(errors).toEqual([]);
        const skills = ast?.blocks.find(({ name }) => name === 'skills');
        expect(skills).toMatchObject({ content: { properties: { a: skill } } });
      }
    }
  });

  it('should keep the type of a definition which is written with a text', async () => {
    const { metadata } = await resolve(
      '@extend skills.s.metadata.nest { """T""" deep: { type: "string" } }'
    );
    expect(parts((metadata as Record<string, Value>)['nest'])).toEqual([
      'T',
      { deep: { type: 'string' } },
    ]);
  });

  it('should add list items to an object next to a text', async () => {
    const { custom } = await resolve(
      '@extend skills.s.custom { o: { k: "1" } }\n@extend skills.s.custom.o { - "new" }'
    );
    expect(parts(custom)).toEqual(['T', { a: '1', b: '2', o: { k: '1', items: ['new'] } }]);
  });

  it('should merge below a skill the same by path and by name', async () => {
    const pairs = [
      ['skills.s.note { a: "b" }', 'skills.s { note: { a: "b" } }'],
      ['skills.s.note { }', 'skills.s { note: { } }'],
      [
        'skills.s.metadata.nest.deep { a: "b" }',
        'skills.s.metadata { nest: { deep: { a: "b" } } }',
      ],
      ['skills.s.custom { constructor: "c" }', 'skills.s { custom: { constructor: "c" } }'],
    ];
    const results = [];
    for (const [byPath, byName] of pairs) {
      const { note, metadata, custom } = await resolve(`@extend ${byPath}`);
      expect(await resolve(`@extend ${byName}`)).toMatchObject({ note, metadata, custom });
      results.push({ note, metadata, custom });
    }

    expect(results[0]!.note).toEqual({ a: 'b' });
    expect(results[1]!.note).toMatchObject({ value: 'N' });
    expect(results[2]!.metadata).toEqual({ nest: { deep: { a: 'b' } } });
    expect(parts(results[3]!.custom)).toEqual(['T', { a: '1', b: '2', constructor: 'c' }]);
  });
});
