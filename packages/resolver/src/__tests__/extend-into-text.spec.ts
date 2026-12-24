import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { blockBodyToContent, isNodeOfType, type Value } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const BASE = `@standards { a: { x: """OLD""" y: { } } }
@extend standards.a.y { """TEXT""" z: { q: "1" } }`;
const SKILL = `@skills { s: {
  description: "d"
  content: """BODY"""
  note: """N"""
  examples: { one: { input: """I""" output: "o" description: """E""" } }
  custom: { a: "1" }
  metadata: { nest: { deep: { description: """D""" } } }
  inputs: { log: { description: """L""" } }
} }
@extend skills.s.custom { """T""" b: "2" }`;

const NOT_BOTH = 'cannot be a text with fields';

/** A text as a string, and a value with a text and fields as its fields with the text in `$`. */
function plain(value: Value): unknown {
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value !== 'object' || value === null) return value;
  if (isNodeOfType(value, 'TextContent')) return value.value.trim();
  if (isNodeOfType(value, 'ObjectContent')) return plain(value.properties);
  if (isNodeOfType(value, 'MixedContent')) {
    const fields = plain(value.properties) as object;
    return { ...(value.text ? { $: value.text.value.trim() } : {}), ...fields };
  }
  const authored = Object.entries(value).filter(([name]) => !name.startsWith('__'));
  return Object.fromEntries(authored.map(([name, field]) => [name, plain(field)]));
}

describe('@extend into a text', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'prs-extend-text-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  async function write(name: string, source: string): Promise<string> {
    const file = join(root, name);
    writeFileSync(file, `@meta { id: "t" syntax: "1.6.0" }\n${source}\n`);
    return file;
  }

  /** The value at a path, which has to be the same in the canonical tree. */
  async function resolve(source: string, path: string): Promise<unknown> {
    const file = await write('project.prs', source);
    const { ast, errors } = await new Resolver({
      registryPath: root,
      projectRoot: root,
    }).resolve(file);
    expect(errors).toEqual([]);
    const [name, ...keys] = path.split('.');
    const block = ast!.blocks.find((candidate) => candidate.name === name)!;
    const [value, canonical] = [block.content, blockBodyToContent(block.canonicalBody!)].map(
      (content) =>
        keys.reduce<unknown>(
          (fields, key) => (fields as Record<string, unknown>)[key],
          plain(content as unknown as Value)
        )
    );
    expect(canonical).toEqual(value);
    return value;
  }

  const failure = (source: string): Promise<string> =>
    write('project.prs', source)
      .then((file) => new Resolver({ registryPath: root, projectRoot: root }).resolve(file))
      .then(
        ({ errors }) => errors.map(({ message }) => message).join(),
        (error: unknown) => String(error)
      );

  it.each([
    ['standards.a.x { m: "1" }', { $: 'OLD', m: '1' }],
    ['standards.a { x: { m: "1" } }', { $: 'OLD', m: '1' }],
    ['standards.a.x { m!: "1" }', { $: 'OLD', m: '1' }],
    ['standards.a.x { value: "NEW" m: "1" }', { $: 'NEW', m: '1' }],
    ['standards.a.x.m { b: "1" }', { $: 'OLD', m: { b: '1' } }],
    ['standards.a.x.m.b { """1""" }', { $: 'OLD', m: { b: '1' } }],
    ['standards.a.x { """ADDED""" m: "1" }', { $: 'OLD\n\nADDED', m: '1' }],
    ['standards.a.x.text { """ADDED""" }', 'OLD\n\nADDED'],
    ['standards.a.x.text { }', 'OLD'],
    ['standards.a.x { }', 'OLD'],
    ['standards.a.x { value: """NEW""" m: "1" }', { $: 'NEW', m: '1' }],
    ['standards.a { x: { value: """NEW""" m: "1" } }', { $: 'NEW', m: '1' }],
    ['standards.a.x.type { """other""" }', { $: 'OLD', type: 'other' }],
    ['standards.a.x.loc { """here""" }', { $: 'OLD', loc: 'here' }],
    ['standards.a.x { type: "t" loc: "l" }', { $: 'OLD', type: 't', loc: 'l' }],
    ['standards.a { x: { type: "t" loc: "l" } }', { $: 'OLD', type: 't', loc: 'l' }],
    ['standards.a.x { """ADDED""" type: "t" }', { $: 'OLD\n\nADDED', type: 't' }],
    ['standards.a { x: { } }', 'OLD'],
  ])('should keep the text and add the fields of @extend %s', async (extend, expected) => {
    expect(await resolve(`${BASE}\n@extend ${extend}`, 'standards.a.x')).toEqual(expected);
  });

  it.each([
    ['a map', '{ y: { z: "1" } }', 'BODY'],
    ['a new name', '{ q: "1" }', 'BODY'],
    ['a string', '{ y: "old" }', 'BODY'],
    ['a list', '{ y: ["old"] }', 'BODY'],
    ['a text', '{ y: """T""" }', 'T\n\nBODY'],
  ])('should write a text over %s the same by path and by name', async (_name, base, text) => {
    const nexts = [
      ['.y { m: "1" }', { $: text, m: '1' }],
      [' { y: { m: "1" } }', { $: text, m: '1' }],
      ['.y { """MORE""" }', `${text}\n\nMORE`],
      ['.y.text { """MORE""" }', `${text}\n\nMORE`],
      ['.y { }', text],
    ] as const;
    for (const first of ['.y { """BODY""" }', ' { y: """BODY""" }']) {
      for (const [next, expected] of nexts) {
        const source = `@standards ${base}\n@extend standards${first}\n@extend standards${next}`;
        expect(await resolve(source, 'standards.y')).toEqual(expected);
      }
    }
  });

  it.each(['standards.a.y', 'standards.new', 'standards.new.y', 'other.n.a.b'])(
    'should not take fields for the text of %s which was written by path',
    async (path) => {
      const source = `${BASE}\n@other { n: "1" }\n@extend ${path} { """BODY""" }\n@extend ${path}`;
      const own = path === 'standards.a.y' ? { z: { q: '1' } } : {};
      const text = path === 'standards.a.y' ? 'TEXT\n\nBODY' : 'BODY';

      expect(await resolve(`${source} { m: "1" }`, path)).toEqual({ $: text, ...own, m: '1' });
      expect(await failure(`${source}.text { m: "1" }`)).toContain('can only be written with text');
    }
  );

  it('should refuse fields for a new text of an entry which was written by path', async () => {
    const source = '@agents { r: { description: "d" } }\n@extend agents.r.content { """C""" }';
    expect(await failure(`${source}\n@extend agents.r.content { m: "1" }`)).toContain(
      'The content of "r" in @agents can only be text'
    );
    expect(
      await resolve(`${source}\n@extend agents.r.content { """D""" }`, 'agents.r.content')
    ).toBe('C\n\nD');
  });

  it('should join later texts to a text which was written as a value', async () => {
    const first = '@extend standards.a.x { value: """NEW""" m: "1" }';
    const second = '@extend standards.a.x { """B""" n: "2" }';
    const third = '@extend standards.a.x.text { """C""" }';

    expect(await resolve([BASE, first, second, third].join('\n'), 'standards.a.x')).toEqual({
      $: 'NEW\n\nB\n\nC',
      m: '1',
      n: '2',
    });
  });

  it.each(['{{who}}', 'string'])(
    'should put a text with fields in the place of %s',
    async (existing) => {
      const source = `@standards { n: ${existing} }\n@extend standards.n`;

      expect(await resolve(`${source} { """MORE""" m: "1" }`, 'standards.n')).toEqual({
        $: 'MORE',
        m: '1',
      });
    }
  );

  it.each([
    ['standards.n { m: "1" }', { m: '1' }],
    ['standards { n: { m: "1" } }', { m: '1' }],
    ['standards.n { m!: "1" }', { m: '1' }],
    ['standards.n.m.b { """1""" }', { m: { b: '1' } }],
    ['standards.n { type: "t" loc: "l" }', { type: 't', loc: 'l' }],
    ['standards { n: { type: "t" } }', { type: 't' }],
    ['standards.n.type { """t""" }', { type: 't' }],
    ['standards.n.text { m: "1" }', { text: { m: '1' } }],
    ['standards.n { name: "a" kind: "b" }', { name: 'a', kind: 'b' }],
  ])('should put fields in the place of a placeholder or a type: %s', async (extend, expected) => {
    for (const existing of ['{{who}}', 'string']) {
      const source = `@standards { n: ${existing} }\n@extend ${extend}`;
      expect(await resolve(source, 'standards.n')).toEqual(expected);
    }
  });

  it.each(['standards.n { }', 'standards { n: { } }'])(
    'should keep a placeholder without written fields: %s',
    async (extend) => {
      const source = `@standards { n: {{who}} }\n@extend ${extend}`;
      expect(await resolve(source, 'standards.n')).toMatchObject({ name: 'who' });
    }
  );

  it.each([
    ['@extend standards.a.y.z { m: "1" }', { $: 'TEXT', z: { q: '1', m: '1' } }],
    ['@extend standards.a.y.z.q { """2""" }', { $: 'TEXT', z: { q: '2' } }],
    ['@extend standards.a.y.n { m: "1" }', { $: 'TEXT', z: { q: '1' }, n: { m: '1' } }],
    ['@extend standards.a { y: { z: { m: "1" } } }', { $: 'TEXT', z: { q: '1', m: '1' } }],
    ['@extend standards.a { y: """MORE""" }', { $: 'TEXT\n\nMORE', z: { q: '1' } }],
    ['@extend standards.a.y.text { """MORE""" }', { $: 'TEXT\n\nMORE', z: { q: '1' } }],
    ['@override standards.a.y.z { "2" }', { $: 'TEXT', z: '2' }],
    ['@override standards.a.y.z.q { "2" }', { $: 'TEXT', z: { q: '2' } }],
    ['@override standards.a.y.text { "NEW" }', { $: 'NEW', z: { q: '1' } }],
    ['@override standards.a.y.text { """NEW""" }', { $: 'NEW', z: { q: '1' } }],
    [
      '@extend standards.a.y { text: "own" }\n@override standards.a.y.text { "NEW" }',
      { $: 'TEXT', z: { q: '1' }, text: 'NEW' },
    ],
  ])('should reach the fields and the text of a value with both: %s', async (write, expected) => {
    expect(await resolve(`${BASE}\n${write}`, 'standards.a.y')).toEqual(expected);
  });

  it.each([
    ['@extend standards.a.x.text { m: "1" }', 'can only be written with text'],
    ['@extend standards.a.y.text { m: "1" }', 'can only be written with text'],
    ['@extend standards.a.y.text.m { """1""" }', 'can only be written with text'],
    ['@override standards.a.y.text { m: "1" }', 'can only be written with text'],
    ['@override standards.a.x.m { "1" }', 'does not exist at segment "m"'],
    ['@override standards.a.y.m { "1" }', 'does not exist at segment "m"'],
    ['@extend standards.a.x { __proto__: "1" }', 'is reserved'],
  ])('should refuse a write which can not be done: %s', async (write, message) => {
    expect(await failure(`${BASE}\n${write}`)).toContain(message);
  });

  it.each([
    ['agents', 'r.model', 'model of "r" in @agents'],
    ['agents', 'r.targets.claude.model', 'model of "claude" in the targets of "r"'],
    ['skills', 's.agent', 'agent of "s" in @skills'],
    ['skills', 's.model', 'model of "s" in @skills'],
    ['shortcuts', 'x.model', 'model of "x" in @shortcuts'],
    ['guards', 'g.excludeAgent', 'excludeAgent of "g" in @guards'],
    ['workflows', 'w.content', 'content of "w" in @workflows'],
    ['examples', 'e.input', 'input of "e" in @examples'],
    ['agents', 'r.tools', 'tools of "r" in @agents', NOT_BOTH],
    ['context', 'runtime', '"runtime" in @context', NOT_BOTH],
    ['context', 'monorepo', '"monorepo" in @context', NOT_BOTH],
    ['context', 'techStack.frontend', 'frontend of "techStack" in @context', NOT_BOTH],
    ['context', 'tech-stack.frontend', 'frontend of "tech-stack" in @context', NOT_BOTH],
    ['standards', 'git.format', 'format of "git" in @standards', NOT_BOTH],
  ])(
    'should refuse fields for @%s %s by path and by name',
    async (block, path, message, rule = 'can only be text') => {
      const nest = (value: string): string =>
        path.split('.').reduceRight((inner, name) => `{ ${name}: ${inner} }`, value);
      const base = `@${block} ${nest('"""T"""')}\n@extend ${block}`;
      for (const extend of [
        `.${path} { m: "1" }`,
        ` ${nest('{ m: "1" }')}`,
        `.${path}.m { """1""" }`,
      ]) {
        expect(await failure(base + extend)).toContain(`The ${message} ${rule}`);
      }
      expect(await resolve(`${base}.${path} { }`, `${block}.${path}`)).toBe('T');
      expect(await resolve(`${base} ${nest('{ }')}`, `${block}.${path}`)).toBe('T');
    }
  );

  it.each([
    ['skills.a { description: "x" requires: ["b"] }'],
    ['skills { a: { description: "x" } }'],
    ['skills.a.description { "q": "r" }'],
    ['skills.a.description { """x""" }'],
    ['skills.a.metadata { x: "y" }'],
    ['skills.a.metadata.x { """y""" }'],
    ['skills.a.requires { - "!b" }'],
    ['skills.a.examples.one { input: "i" output: "o" }'],
  ])('should refuse fields for a skill which is a text: %s', async (extend) => {
    const base = '@skills { a: """body""" b: { description: "b" content: "c" } }';
    const message = 'The entry "a" in @skills can only be text';
    expect(await failure(`${base}\n@extend ${extend}`)).toContain(message);
    for (const how of ['@inherit', '@use']) {
      await write('a.prs', base);
      expect(await failure(`${how} ./a\n@extend ${extend}`)).toContain(message);
      await write('m.prs', `${how} ./a`);
      expect(await failure(`${how} ./m\n@extend ${extend}`)).toContain(message);
    }
  });

  it.each([
    ['skills.a { metadata: { x: "1" } }'],
    ['skills { a: { metadata: { x: "1" } } }'],
    ['skills.a.metadata { x: "1" }'],
    ['skills.a.metadata.x { """1""" }'],
  ])('should write to a skill when an object replaced its text: %s', async (extend) => {
    const object = '@skills { a: { description: "D" content: "C" requires: ["b"] } }';
    const skill = { description: 'D', content: 'C', requires: ['b'], metadata: { x: '1' } };
    await write('a.prs', '@skills { a: """body""" b: { description: "b" content: "c" } }');
    for (const how of ['@inherit', '@use']) {
      await write('m.prs', `${how} ./a\n${object}`);
      expect(await resolve(`${how} ./m\n@extend ${extend}`, 'skills.a')).toMatchObject(skill);
      const project = `${how} ./a\n${object}\n@extend ${extend}`;
      expect(await resolve(project, 'skills.a')).toMatchObject(skill);
    }
  });

  it.each([
    ['agents', 'r', 'metadata { x: "y" }'],
    ['shortcuts', 'x', 'description { """y""" }'],
    ['guards', 'g', 'applyTo { - "y" }'],
    ['workflows', 'w', 'steps { - "y" }'],
    ['prompts', 'p', 'user { """y""" }'],
    ['examples', 'e', 'input { """y""" }'],
  ])('should refuse a path below the entry of @%s which is a text', async (block, name, change) => {
    const base = `@${block} { ${name}: """body""" }`;
    const message = `The entry "${name}" in @${block} can only be text`;
    const extend = `@extend ${block}.${name}.${change}`;
    expect(await failure(`${base}\n${extend}`)).toContain(message);
    await write('a.prs', base);
    for (const how of ['@inherit', '@use']) {
      expect(await failure(`${how} ./a\n${extend}`)).toContain(message);
    }
  });

  it('should replace the text of a field which can be an object with a `!`', async () => {
    const source =
      '@context { monorepo: """OLD""" }\n@extend context { monorepo!: { tool: "nx" } }';
    expect(await resolve(source, 'context.monorepo')).toEqual({ tool: 'nx' });
    const plainText = source.replaceAll('"""', '"').replace('!', '');
    expect(await resolve(plainText, 'context.monorepo')).toEqual({ tool: 'nx' });
  });

  it.each(['content', 'description', 'note'])(
    'should leave the string %s of an entry as it is without written fields',
    async (field) => {
      for (const block of ['agents', 'skills']) {
        const base = `@${block} { r: { ${field}: "T" } }\n@extend ${block}`;
        expect(await resolve(`${base}.r.${field} { }`, `${block}.r.${field}`)).toBe('T');
        expect(await resolve(`${base} { r: { ${field}: { } } }`, `${block}.r.${field}`)).toBe('T');
        expect(await resolve(`${base}.r { ${field}: { } }`, `${block}.r.${field}`)).toBe('T');
      }
    }
  );

  it.each([
    ['agents.r.content { m: "1" }', 'The content of "r" in @agents can only be text'],
    ['agents.r.description.m { """1""" }', 'The description of "r" in @agents can only be text'],
    ['agents { r: { content: { m: "1" } } }', 'The content of "r" in @agents can only be text'],
    ['shortcuts { "/x": { m: "1" } }', 'The entry "/x" in @shortcuts can only be text'],
    ['examples.e.input { m: "1" }', 'The input of "e" in @examples can only be text'],
    ['skills.s.examples.one.input { """T""" k: "x" }', 'The input of "one" in the examples of "s"'],
    [
      'skills.s.examples.one.output { """T""" k: "x" }',
      'The output of "one" in the examples of "s"',
    ],
    [
      'skills.s.examples.one.description { """T""" k: "x" }',
      'The description of "one" in the examples of "s"',
    ],
    ['skills.s.examples.one.input { k: "x" }', 'The input of "one" in the examples of "s"'],
    ['skills.s { examples: { one: { input: { k: "x" } } } }', 'The input of "one" in the examples'],
    ['skills.s.examples { one: { output: { k: "x" } } }', 'The output of "one" in the examples'],
    ['skills.s.examples.new.input { """T""" k: "x" }', 'The input of "new" in the examples of "s"'],
    ['examples.new.input { """T""" k: "x" }', 'The input of "new" in @examples'],
    ['skills.s.content { m: "1" }', 'The content of "s" in @skills can only be text'],
    ['skills.s { content: { m: "1" } }', 'The content of "s" in @skills can only be text'],
  ])('should refuse fields in the text of an entry: %s', async (extend, message) => {
    const agents = '@agents { r: { description: "d" content: """BODY""" } }';
    const others = '@shortcuts { "/x": """X""" }\n@examples { e: { input: """I""" output: "o" } }';
    expect(await failure(`${agents}\n${others}\n${SKILL}\n@extend ${extend}`)).toContain(message);
  });

  it.each([
    ['metadata.nest.deep.description', 'metadata.nest.deep { description:', '}'],
    ['metadata.nest.deep.description', 'metadata { nest: { deep: { description:', '} } }'],
    ['inputs.log.description', 'inputs.log { description:', '}'],
    ['note', 'metadata { } @extend skills.s { note:', '}'],
  ])('should replace the text %s of a skill with an object', async (path, open, close) => {
    const expected = { a: 'b' };
    const byName = `@extend skills.s.${open} { a: "b" } ${close}`;
    const byPath = `@extend skills.s.${path} { a: "b" }`;

    for (const extend of [byName, byPath, `@extend skills.s.${path}.a { """b""" }`]) {
      expect(await resolve(`${SKILL}\n${extend}`, `skills.s.${path}`)).toEqual(expected);
    }
  });

  it.each([
    'skills.s.metadata.nest.deep { description: { } }',
    'skills.s.metadata.nest.deep.description { }',
    'skills.s.metadata { nest: { deep: { description: { } } } }',
  ])('should not erase a text with an empty object: %s', async (extend) => {
    const path = 'skills.s.metadata.nest.deep.description';
    expect(await resolve(`${SKILL}\n@extend ${extend}`, path)).toBe('D');
  });

  it('should not erase another text of a skill with an empty object', async () => {
    for (const extend of ['skills.s { note: { } }', 'skills.s.note { }']) {
      expect(await resolve(`${SKILL}\n@extend ${extend}`, 'skills.s.note')).toBe('N');
    }
  });

  it('should add list items to an object next to a text', async () => {
    const base = '@skills { s: { description: "d" content: "c" custom: { o: { k: "1" } } } }';
    const text = '@extend skills.s.custom { """T""" b: "2" }';
    const source = `${base}\n${text}\n@extend skills.s.custom.o { - "new" }`;
    const custom = { $: 'T', b: '2', o: { k: '1', items: ['new'] } };
    expect(await resolve(source, 'skills.s.custom')).toEqual(custom);
  });

  it.each(['skills.s.custom { constructor: "c" }', 'skills.s { custom: { constructor: "c" } }'])(
    'should take the field constructor next to a text: %s',
    async (extend) => {
      const custom = await resolve(`${SKILL}\n@extend ${extend}`, 'skills.s.custom');
      expect(custom).toEqual({ $: 'T', a: '1', b: '2', constructor: 'c' });
    }
  );

  it('should replace a text with fields like any text when a child writes the value', async () => {
    await write('base.prs', '@standards { a: """OLD""" }\n@extend standards.a { k: "x" }');
    const source = '@inherit ./base\n@standards { a: { m: "1" } }';
    expect(await resolve(source, 'standards.a')).toEqual({ m: '1' });
  });
});
