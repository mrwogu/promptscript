import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createLogger, valueToText, type ObjectContent, type Value } from '@promptscript/core';
import { Resolver, type ResolvedAST } from '../resolver.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const SKILL = '.promptscript/skills/review/SKILL.md';
const PARENT = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';
const CHILD = '@meta { id: "p" syntax: "1.6.0" }\n@inherit ./b(lang: "py")\n';
const skill = (description: string, body: string): string =>
  `---\nname: review\ndescription: ${description}\nparams:\n  language:\n    type: string\n---\n${body}\n`;

async function resolve(
  files: Record<string, string>,
  skills?: ConstructorParameters<typeof Resolver>[0]['skills'],
  logger?: ConstructorParameters<typeof Resolver>[0]['logger']
): Promise<ResolvedAST> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-placeholders-'));
  directories.push(root);
  for (const [name, content] of Object.entries({ 'p.prs': CHILD, ...files })) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  const resolver = new Resolver({
    registryPath: join(root, 'registry'),
    projectRoot: root,
    localPath: join(root, '.promptscript'),
    ...(skills && { skills }),
    ...(logger && { logger }),
  });
  return resolver.resolve(join(root, 'p.prs'));
}

const reviewSkill = async (files: Record<string, string>): Promise<Record<string, unknown>> => {
  const result = await resolve(files);
  expect(result.errors).toEqual([]);
  const skills = result.canonicalAst!.blocks.find((block) => block.name === 'skills')!;
  return (skills.content as ObjectContent).properties['review'] as Record<string, unknown>;
};

describe('a {{name}} in the files of a skill of a parameterized parent', () => {
  const parent = `${PARENT}@skills { review: { params: { language: {{lang}} } } }\n`;

  it.each([
    ['the description', skill('Reviews {{language}}', 'BODY {{language}} end.'), {}],
    ['the body, without a parameter', skill('d', 'BODY {{language}} {{other}} end.'), {}],
    [
      'a resource file',
      skill('d', 'BODY {{language}} end.'),
      { '.promptscript/skills/review/notes.md': 'Use {{other}} here.\n' },
    ],
  ])('should build with one in %s', async (_place, source, extra) => {
    const result = await resolve({ [SKILL]: source, 'b.prs': parent, ...extra });

    expect(result.errors).toEqual([]);
    expect(JSON.stringify(result)).toContain('BODY py ');
  });

  it('should keep a name which no parameter has as it is written', async () => {
    const result = await resolve({
      [SKILL]: skill('d', 'BODY {{language}} {{other}} end.'),
      'b.prs': parent,
    });

    expect(JSON.stringify(result)).toContain('BODY py {{other}} end.');
  });

  it('should still refuse an unknown name written in the .prs file', async () => {
    const result = await resolve({
      [SKILL]: skill('d', 'BODY {{language}} end.'),
      'b.prs': `${PARENT}@skills { review: { description: "{{nope}}" language: "go" } }\n`,
    });

    expect(result.errors.map((error) => error.message).join()).toContain('{{nope}}');
  });
});

describe('a {{name}} in the body of a SKILL.md which only a parent declares', () => {
  const BODY = 'Vue {{lang}} `{{lang}}` \\{{lang}}\n\n```vue\n<p>{{lang}}</p>\n```';
  const source = skill('d', `${BODY}\n\nBODY {{language}}`).replace(
    'string',
    'string\n    default: go'
  );
  const REGISTRY = 'registry/@skills/review/SKILL.md';
  const use = `${PARENT}@use ./ext/review/SKILL.md\n`;
  const declared = `${PARENT}@skills { review: { language: {{lang}} } }\n`;

  it.each([
    ['a local skill', SKILL, `${PARENT}@skills { review: {} }\n`, 'BODY go'],
    ['a local skill with an argument', SKILL, declared, 'BODY py'],
    ['a registry skill with an argument', REGISTRY, declared, 'BODY py'],
    ['an imported skill', 'ext/review/SKILL.md', use, 'BODY go'],
    [
      'an imported skill with more text',
      'ext/review/SKILL.md',
      `${use}@extend skills.review.content { """Add {{lang}}""" }\n`,
      'BODY go\n\nAdd py',
    ],
  ])('should stay as it is written in %s', async (_name, path, parent, end) => {
    const review = await reviewSkill({ [path]: source, 'b.prs': parent });

    expect((review['content'] as { value: string }).value).toBe(`${BODY}\n\n${end}`);
  });

  it.each([
    ['a local skill', SKILL],
    ['a registry skill', REGISTRY],
  ])('should stay as it is written in a composed phase with %s', async (_name, path) => {
    const result = await resolve({
      [path]: source,
      'b.prs': declared,
      'p.prs':
        '@meta { id: "p" syntax: "1.6.0" }\n@skills {\n  @use ./b(lang: "py")\n  ops: { description: "o" content: "OPS" }\n}\n',
    });

    expect(result.errors).toEqual([]);
    expect(JSON.stringify(result.canonicalAst)).toContain(
      JSON.stringify(`${BODY}\n\nBODY py`).slice(1, -1)
    );
  });
});

describe('a {{name}} in an imported SKILL.md which a parent has a value for', () => {
  const EXT =
    '---\nname: review\ndescription: Reviews {{lang}}\nlicense: L {{lang}}\n---\nBODY {{lang}}\n';
  const META = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';

  it('should fill the raw frontmatter', async () => {
    const skill = await reviewSkill({
      'ext/review.md': EXT,
      'b.prs': `${META}@use ./ext/review.md\n`,
    });

    expect(skill['__rawFrontmatter']).toContain('description: Reviews py');
    expect(skill['__rawFrontmatter']).toContain('license: L py');
  });

  it('should fill the frontmatter and the resource files of an extended skill', async () => {
    const skill = await reviewSkill({
      'ext/review/SKILL.md': EXT,
      'ext/review/notes.md': 'Use {{lang}} and {{other}} here.\n',
      'b.prs': `${META}@use ./ext\n@extend skills.review { content: "E" }\n`,
    });

    expect(JSON.stringify(skill['resources'])).toContain('Use py and {{other}} here.');
    expect(skill['__rawFrontmatter']).toContain('Reviews py');
  });
});

describe('a {{name}} in the parsed frontmatter of a skill of a parameterized parent', () => {
  const file = (extra = ''): string =>
    `---\nname: review\ndescription: Reviews {{language}}\nmetadata: { a: "M {{language}}" }\nparams:\n  language:\n    type: string\n${extra}---\nBODY {{language}}\n`;
  const DEFAULT = file('    default: go\n');
  const META = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';
  const ARGUMENT = `${META}@skills { review: { params: { language: {{lang}} } } }\n`;

  it.each([
    ['a native skill with an argument', { [SKILL]: file(), 'b.prs': ARGUMENT }, 'Reviews py'],
    [
      'a native skill with a default',
      { [SKILL]: DEFAULT, 'b.prs': `${META}@skills { review: {} }\n` },
      'Reviews go',
    ],
    [
      'an imported skill',
      { 'ext/review/SKILL.md': DEFAULT, 'b.prs': `${META}@use ./ext/review/SKILL.md\n` },
      'Reviews go',
    ],
    [
      'an imported directory',
      { 'ext/review/SKILL.md': DEFAULT, 'b.prs': `${META}@use ./ext\n` },
      'Reviews go',
    ],
    [
      'two levels of @inherit',
      {
        [SKILL]: file(),
        'c.prs': ARGUMENT.replace('id: "b"', 'id: "c"'),
        'b.prs': `${META}@inherit ./c(lang: "rs")\n`,
      },
      'Reviews rs',
    ],
  ])('should build %s', async (_form, files, description) => {
    const skill = await reviewSkill(files);

    expect(skill['description']).toBe(description);
    expect(skill['metadata']).toEqual({ a: description.replace('Reviews', 'M') });
    expect(skill['__rawFrontmatter']).toContain(`description: ${description}\n`);
  });

  it('should give the value of the parent to a name which it has', async () => {
    const skill = await reviewSkill({
      'ext/review/SKILL.md': '---\nname: review\ndescription: For {{lang}} and {{x}}\n---\nBODY\n',
      'b.prs': `${META}@use ./ext/review/SKILL.md\n`,
    });

    expect(skill['description']).toBe('For py and {{x}}');
  });

  it('should report a required parameter without a value', async () => {
    const files = { [SKILL]: file(), 'b.prs': `${META}@skills { review: {} }\n` };

    await expect(resolve(files)).rejects.toThrow('Missing required skill parameter: language');
  });

  it('should still refuse another unknown name written in the .prs file', async () => {
    const result = await resolve({
      [SKILL]: file(),
      'b.prs': `${META}@skills { review: { description: "{{nope}}" language: "go" } }\n`,
    });

    expect(result.errors.map((error) => error.message).join()).toContain('{{nope}}');
  });
});

describe('resources of a skill written in a parameterized .prs file', () => {
  const META = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';
  const extend = (content: string): string =>
    `${META}@skills { review: {} }\n@extend skills.review { resources: [{ relativePath: "x.md" content: ${content} }] }\n`;
  const skill = '---\nname: review\ndescription: Reviews\n---\nBODY\n';

  it('should fill a template expression', async () => {
    const result = await resolve({ [SKILL]: skill, 'b.prs': extend('{{lang}}') });

    expect(result.errors).toEqual([]);
    const skills = result.canonicalAst!.blocks.find((block) => block.name === 'skills')!;
    expect((skills.content as ObjectContent).properties['review']).toMatchObject({
      resources: [{ relativePath: 'x.md', content: 'py' }],
    });
  });

  it('should refuse an unknown name', async () => {
    const result = await resolve({ [SKILL]: skill, 'b.prs': extend('"{{nope}}"') });

    expect(result.errors.map((error) => error.message).join()).toContain('{{nope}}');
  });
});

describe('a name which nothing fills in the text of a .prs file', () => {
  const META = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';
  const EXT = 'ext/review/SKILL.md';
  const source = (extra = ''): string =>
    `---\nname: review\ndescription: Reviews {{language}}\nmetadata: { a: "M {{language}}" }\nparams:\n  language:\n    type: string\n${extra}---\nBODY {{language}}\n`;
  const DEFAULT = '    default: go\n';
  const USE = '@use ./ext/review/SKILL.md\n';
  const argument = '{ params: { language: {{language}} } }';
  const messages = async (files: Record<string, string>): Promise<string> =>
    (await resolve(files)).errors.map((error) => error.message).join();

  it.each([
    ['an argument of an imported skill', '', `${USE}@skills { review: ${argument} }`],
    [
      'an argument with @extend',
      '',
      `@use ./ext/review/SKILL.md as r\n@extend r.skills.review ${argument}`,
    ],
    [
      'a description of an imported skill',
      DEFAULT,
      `${USE}@skills { review: { description: "D {{language}}" } }`,
    ],
    [
      'a description with @extend',
      DEFAULT,
      `${USE}@extend skills.review { description: "D {{language}}" }`,
    ],
    [
      'a metadata entry of an imported skill',
      DEFAULT,
      `${USE}@skills { review: { metadata: { own: "D {{language}}" } } }`,
    ],
  ])('should be an error in %s', async (_place, extra, text) => {
    const files = { [EXT]: source(extra), 'b.prs': `${META}${text}\n` };

    expect(await messages(files)).toContain("Undefined template variable '{{language}}'");
  });

  it('should leave out a raw frontmatter of a .prs file', async () => {
    const text = '@skills { review: { content: "c" __rawFrontmatter: "x: {{language}}" } }';

    const skill = await reviewSkill({ 'b.prs': `${META}${text}\n` });

    expect(skill).not.toHaveProperty('__rawFrontmatter');
  });

  it('should ship the raw frontmatter of the file and not one of a .prs file', async () => {
    const text = `${USE}@skills { review: { __rawFrontmatter: "x: {{language}}" } }`;

    const skill = await reviewSkill({ [EXT]: source(DEFAULT), 'b.prs': `${META}${text}\n` });

    expect(skill['__rawFrontmatter']).toContain('description: Reviews go\n');
    expect(JSON.stringify(skill)).not.toContain('x: {{language}}');
  });

  it('should be an error in an argument of a native skill', async () => {
    const files = { [SKILL]: source(), 'b.prs': `${META}@skills { review: ${argument} }\n` };

    expect(await messages(files)).toContain("Undefined template variable '{{language}}'");
  });

  it.each(['skills', 'standards', 'agents', 'shortcuts'])(
    'should be an error in @%s with the key of the resolver',
    async (block) => {
      const entry = 's: { description: "D {{nope}}" content: "c {{nope}}"';
      const own = `${entry} __fileValues: { description: "D {{nope}}" content: "c {{nope}}" } }`;

      const found = await messages({ 'b.prs': `${META}@${block} { ${own} }\n` });

      expect(found).toContain('The key "__fileValues" is reserved');
      expect(await messages({ 'b.prs': `${META}@${block} { ${entry} } }\n` })).toContain(
        '{{nope}}'
      );
    }
  );

  it.each([
    ['@extend', '@extend skills.review { __fileValues: { description: "x" } }'],
    ['a target path', '@extend skills.review.__fileValues { description: "x" }'],
    ['a quoted key', '@skills { review: { "__fileValues": { description: "x" } } }'],
  ])('should refuse the key of the resolver in %s', async (_form, text) => {
    const files = { [EXT]: source(DEFAULT), 'b.prs': `${META}${USE}${text}\n` };

    expect(await messages(files)).toContain('The key "__fileValues" is reserved');
  });

  it('should give only the error for the key of the resolver', async () => {
    const warnings: string[] = [];
    const logger = { verbose() {}, debug() {}, warn: (text: string) => warnings.push(text) };
    const text = '@skills { review: { content: "c" __fileValues: { a: "b" } } }';

    const result = await resolve({ 'b.prs': `${META}${text}\n` }, undefined, logger);

    expect(result.errors.map(({ message }) => message).join()).toContain('"__fileValues"');
    expect(warnings).toEqual([]);
  });

  it('should allow the name of the key in a text', async () => {
    const files = { 'b.prs': `${META}@context { """The key __fileValues is reserved.""" }\n` };

    expect(await messages(files)).toBe('');
  });

  it('should not leave the key of the resolver in the result', async () => {
    const files = { [EXT]: source(DEFAULT), 'b.prs': `${META}${USE}` };

    const result = await resolve(files);

    expect(result.errors).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('__fileValues');
    expect(JSON.stringify(result)).not.toContain('__boundNames');
  });
});

describe('the frontmatter of a skill with its own parameters', () => {
  const EXT = 'ext/review/SKILL.md';
  const ENTRY = '@meta { id: "p" syntax: "1.6.0" }\n';
  const file = [
    '---',
    'name: review',
    'description: Reviews {{language}} # {{language}}',
    "license: 'L {{language}} {{other}}'",
    'metadata: { a: "M {{language}}" }',
    'compatibility: >-',
    '  Needs',
    '  {{language}}',
    'params:',
    '  language:',
    '    type: string',
    '    default: go',
    'inputs:',
    '  path:',
    '    type: string',
    '    description: A {{language}} file',
    '---',
    'BODY {{language}}',
    '',
  ].join('\n');
  const frontmatterOf = (skill: Record<string, unknown>): Record<string, unknown> =>
    parseYaml(skill['__rawFrontmatter'] as string) as Record<string, unknown>;

  it.each([
    ['a native skill', SKILL, '@skills { review: {} }\n', 'go'],
    ['a native skill with an argument', SKILL, '@skills { review: { language: "rs" } }\n', 'rs'],
    ['an imported skill', EXT, '@use ./ext/review/SKILL.md\n', 'go'],
    [
      'an imported skill with an argument',
      EXT,
      '@use ./ext/review/SKILL.md\n@skills { review: { params: { language: "rs" } } }\n',
      'rs',
    ],
    [
      'an extended skill',
      EXT,
      '@use ./ext/review/SKILL.md\n@extend skills.review { params: { language: "rs" } }\n',
      'rs',
    ],
  ])('should be filled for %s', async (_form, path, text, value) => {
    const skill = await reviewSkill({ [path]: file, 'p.prs': `${ENTRY}${text}` });

    const expected = {
      description: `Reviews ${value}`,
      license: `L ${value} {{other}}`,
      metadata: { a: `M ${value}` },
      compatibility: `Needs ${value}`,
      inputs: { path: { type: 'string', description: `A ${value} file` } },
    };
    expect(skill).toMatchObject(expected);
    expect(frontmatterOf(skill)).toMatchObject(expected);
    expect(skill['__rawFrontmatter']).toContain(`description: Reviews ${value} # {{language}}\n`);
    expect(skill['__rawFrontmatter']).toContain('    default: go\n');
  });

  it.each([
    'a: b',
    'say "hi"',
    "it's",
    'one\ntwo',
    'c # d',
    '- x',
    'a, b }',
    String.raw`back\slash`,
  ])('should stay valid YAML with the value %s', async (text) => {
    const argument = JSON.stringify(text);
    const own = {
      [SKILL]: file,
      'p.prs': `${ENTRY}@skills { review: { language: ${argument} } }\n`,
    };
    const bound = {
      [EXT]: file.replaceAll('{{language}}', '{{lang}}'),
      'b.prs': `${PARENT}@use ./ext/review/SKILL.md\n`,
      'p.prs': `${ENTRY}@inherit ./b(lang: ${argument})\n`,
    };

    for (const files of [own, bound]) {
      const skill = await reviewSkill(files);

      expect(frontmatterOf(skill)).toMatchObject({
        name: 'review',
        description: `Reviews ${text}`,
        license: `L ${text} {{other}}`,
        metadata: { a: `M ${text}` },
      });
      expect(skill['description']).toBe(`Reviews ${text}`);
    }
  });

  it.each(['true', '12', 'null', '~', '1e3'])('should keep the text %s a text', async (value) => {
    const source = file.replace('M {{language}}', '{{language}}');
    const skill = await reviewSkill({
      [SKILL]: source.replace('Reviews {{language}} #', '"{{language}}" #'),
      'p.prs': `${ENTRY}@skills { review: { language: "${value}" } }\n`,
    });

    expect(frontmatterOf(skill)).toMatchObject({ description: value, metadata: { a: value } });
  });

  it('should keep a description of the .prs file', async () => {
    const skill = await reviewSkill({
      [SKILL]: file,
      'p.prs': `${ENTRY}@skills { review: { description: "Mine" } }\n`,
    });

    expect(skill['description']).toBe('Mine');
    expect(frontmatterOf(skill)).toMatchObject({ description: 'Mine', license: 'L go {{other}}' });
  });

  it('should take the value of the file which was bound first', async () => {
    const skill = await reviewSkill({
      [EXT]: file.replaceAll('{{language}}', '{{lang}}'),
      'c.prs': `${PARENT.replace('id: "b"', 'id: "c"')}@use ./ext/review/SKILL.md\n`,
      'b.prs': `${PARENT}@inherit ./c(lang: "rs")\n`,
    });

    expect(skill['description']).toBe('Reviews rs');
    expect(frontmatterOf(skill)).toMatchObject({ description: 'Reviews rs' });
  });

  it.each(['true', '12'])('should keep frontmatter without a name as it is (%s)', async (value) => {
    const source = `---\nname: review\ndescription:   "d ${value}"   # note\n---\nBODY\n`;
    const skill = await reviewSkill({
      [SKILL]: source,
      'p.prs': `${ENTRY}@skills { review: {} }\n`,
    });

    expect(skill['__rawFrontmatter']).toBe(`name: review\ndescription:   "d ${value}"   # note`);
  });
});

describe('an imported skill file', () => {
  const ENTRY = '@meta { id: "p" syntax: "1.6.0" }\n';
  const NAMED = 'ext/review.md';
  const NATIVE = 'ext/review/SKILL.md';
  const file = (extra = '', name = 'language'): string =>
    `---\nname: review\ndescription: Reviews {{${name}}}\nparams:\n  language:\n    type: string\n${extra}---\nBODY {{${name}}}\n`;
  const DEFAULT = '    default: ts\n';
  const use = (path: string): string => `@use ./${path}\n`;
  const textOf = (skill: Record<string, unknown>): string => valueToText(skill['content'] as Value);

  describe.each([NAMED, NATIVE])('%s', (path) => {
    it.each([
      ['with a default', DEFAULT, '', 'ts'],
      ['with an argument', '', '@skills { review: { language: "rs" } }\n', 'rs'],
      ['with an argument for a default', DEFAULT, '@skills { review: { language: "rs" } }\n', 'rs'],
      ['with @extend', '', '@extend skills.review { params: { language: "rs" } }\n', 'rs'],
    ])('should be filled %s', async (_form, extra, text, value) => {
      const skill = await reviewSkill({ [path]: file(extra), 'p.prs': ENTRY + use(path) + text });

      expect(skill['description']).toBe(`Reviews ${value}`);
      expect(skill['__rawFrontmatter']).toContain(`description: Reviews ${value}\n`);
      expect(textOf(skill)).toBe(`BODY ${value}`);
    });

    it.each([
      ['in @skills', '@skills { review: { content: "Mine" language: "rs" } }\n'],
      ['with @extend', '@extend skills.review { content: "Mine" params: { language: "rs" } }\n'],
    ])('should be filled around a body of the .prs file %s', async (_form, text) => {
      const skill = await reviewSkill({ [path]: file(DEFAULT), 'p.prs': ENTRY + use(path) + text });

      expect(skill['description']).toBe('Reviews rs');
      expect(skill['__rawFrontmatter']).toContain('description: Reviews rs\n');
      expect(JSON.stringify(skill['content'])).toContain('Mine');
      expect(JSON.stringify(skill['content'])).not.toContain('BODY');
    });

    it.each([
      ['', ''],
      [' with a body of the .prs file', '@skills { review: { content: "Mine" } }\n'],
      [
        ' with only a type',
        '@skills { review: { content: "Mine" params: { language: string } } }\n',
      ],
    ])('should report a missing required parameter%s', async (_form, text) => {
      const files = { [path]: file(), 'p.prs': ENTRY + use(path) + text };

      await expect(resolve(files)).rejects.toThrow(
        /Missing required skill parameter: language of skill 'review'/
      );
    });

    it('should take an argument which the next file gives', async () => {
      for (const body of ['', '@skills { review: { content: "Mine" } }\n']) {
        const skill = await reviewSkill({
          [path]: file(),
          'b.prs': PARENT + use(path) + body,
          'p.prs': `${CHILD}@skills { review: { language: "rs" } }\n`,
        });

        expect(skill['description']).toBe('Reviews rs');
        expect(textOf(skill)).toBe(body ? 'Mine' : 'BODY rs');
      }
    });

    it('should let the next file give another argument', async () => {
      const skill = await reviewSkill({
        [path]: file(DEFAULT),
        'b.prs': `${PARENT}${use(path)}@skills { review: { content: "Mine" language: "go" } }\n`,
        'p.prs': `${CHILD}@skills { review: { language: "rs" } }\n`,
      });

      expect(skill['description']).toBe('Reviews rs');
      expect(textOf(skill)).toBe('Mine');
    });

    it.each([
      ['in the same file', '', '@extend skills.review { params: { language: "rs" } }\n'],
      ['of a later file', '@skills { review: { language: "go" } }\n', undefined],
    ])('should be filled under a text which @extend appends %s', async (_form, first, same) => {
      const append = '@extend skills.review.content { """More""" }\n';
      const files: Record<string, string> = same
        ? { 'p.prs': ENTRY + use(path) + append + same }
        : {
            'b.prs': PARENT + use(path) + first + append,
            'p.prs': `${CHILD}@skills { review: { language: "rs" } }\n`,
          };

      const skill = await reviewSkill({ [path]: file(DEFAULT), ...files });

      expect(textOf(skill)).toBe('BODY rs\n\nMore');
    });

    it('should keep an unknown name of the file under an appended text', async () => {
      const skill = await reviewSkill({
        [path]: file(DEFAULT, 'other'),
        'a.prs': `${ENTRY}${use(path)}@extend skills.review.content { """More""" }\n`,
        'b.prs': `${PARENT}@use ./a\n`,
      });

      expect(textOf(skill)).toBe('BODY {{other}}\n\nMore');
    });

    it('should take the value of a parameterized parent and keep an unknown name', async () => {
      const skill = await reviewSkill({
        [path]: file(DEFAULT, 'lang').replaceAll('{{lang}}', '{{lang}} {{x}} {{language}}'),
        'b.prs': PARENT + use(path),
      });

      expect(skill['description']).toBe('Reviews py {{x}} ts');
      expect(skill['__rawFrontmatter']).toContain('Reviews py {{x}} ts');
      // The body of a SKILL.md takes only the parameters which it declares
      expect(textOf(skill)).toBe(path === NATIVE ? 'BODY {{lang}} {{x}} ts' : 'BODY py {{x}} ts');
    });

    it('should keep the check for a body of the .prs file', async () => {
      const result = await resolve({
        [path]: file(DEFAULT),
        'b.prs': `${PARENT}${use(path)}@skills { review: { content: "Mine {{language}}" } }\n`,
      });

      expect(result.errors.map((error) => error.message).join()).toContain('{{language}}');
    });

    it('should keep the values which the .prs file writes', async () => {
      const skill = await reviewSkill({
        [path]: file(`${DEFAULT}license: MIT\nmetadata: { a: x }\n`),
        'p.prs': `${ENTRY}${use(path)}@skills { review: { content: "Mine" description: "Own" license: "ISC" } }\n`,
      });

      expect(skill).toMatchObject({ description: 'Own', license: 'ISC', metadata: { a: 'x' } });
      expect(skill['__rawFrontmatter']).toContain('description: "Own"');
    });

    it('should give way to a local skill with the same name', async () => {
      const skill = await reviewSkill({
        [path]: file(DEFAULT),
        [SKILL]: file(DEFAULT).replace('Reviews', 'Local').replace('BODY', 'LOCAL'),
        'p.prs': ENTRY + use(path),
      });

      expect(skill['description']).toBe('Local ts');
      expect(skill['__rawFrontmatter']).toContain('description: Local ts\n');
      expect(textOf(skill)).toBe('LOCAL ts');
    });
  });

  it('should come before a generated copy, and report a body of the .prs file', async () => {
    const inline: string[] = [];
    const sources: string[] = [];
    const skills = {
      universalDir: '.agents',
      isCopyOfSource: () => true,
      onInlineSkill: (name: string): void => {
        inline.push(name);
      },
      onSkillSource: (path: string): void => {
        sources.push(path);
      },
    };
    const files = {
      '.agents/skills/review/SKILL.md': '---\nname: review\n---\nCOPY\n',
      [NAMED]: file(DEFAULT).replace('BODY {{language}}\n', ''),
    };

    const empty = await resolve({ ...files, 'p.prs': ENTRY + use(NAMED) }, skills);

    expect(empty.errors).toEqual([]);
    expect(JSON.stringify(empty.canonicalAst)).toContain('Reviews ts');
    expect(JSON.stringify(empty.canonicalAst)).not.toContain('COPY');
    expect(inline).toEqual([]);

    const text = '@skills { review: { content: "Mine" } }\n';
    await resolve({ ...files, 'p.prs': ENTRY + use(NAMED) + text }, skills);

    expect(inline).toEqual(['review']);
    expect(sources).toEqual([]);
  });

  describe('with a skill of the registry with the same name', () => {
    const REGISTRY = {
      'registry/@skills/review/SKILL.md':
        '---\nname: review\ndescription: Registry\nlicense: REG\n---\nREGISTRY\n',
      'registry/@skills/review/notes.md': 'Registry notes\n',
    };

    it.each([
      [NATIVE, '', 'BODY ts'],
      [NAMED, '', 'BODY ts'],
      [NATIVE, '@skills { review: { content: "Mine" } }\n', 'Mine'],
      [NAMED, '@skills { review: { content: "Mine" } }\n', 'Mine'],
      [NATIVE, '@extend skills.review { content: "Mine" }\n', 'Mine'],
    ])('should win for %s with "%s"', async (path, text, body) => {
      const skill = await reviewSkill({
        ...REGISTRY,
        [path]: file(DEFAULT),
        'p.prs': ENTRY + use(path) + text,
      });

      expect(textOf(skill)).toBe(body);
      expect(skill['description']).toBe('Reviews ts');
      expect(skill['__rawFrontmatter']).toContain('description: Reviews ts\n');
      expect(JSON.stringify(skill)).not.toMatch(/REG|Registry/);
    });

    it('should win through an inherited file', async () => {
      for (const text of ['', '@skills { review: { content: "Mine" } }\n']) {
        const skill = await reviewSkill({
          ...REGISTRY,
          [NAMED]: file(DEFAULT),
          'b.prs': PARENT + use(NAMED),
          'p.prs': CHILD + text,
        });

        expect(textOf(skill)).toBe(text ? 'Mine' : 'BODY ts');
        expect(JSON.stringify(skill)).not.toMatch(/REG|Registry/);
      }
    });

    it('should not win over a skill which only the registry has', async () => {
      const skill = await reviewSkill({
        ...REGISTRY,
        'b.prs': `${PARENT}@skills { review: {} }\n`,
        'p.prs': `${CHILD}@skills { review: { content: "Mine" } }\n`,
      });

      expect(textOf(skill)).toBe('REGISTRY');
      expect(JSON.stringify(skill['resources'])).toContain('Registry notes');
    });
  });
});

describe.each(['1.0.0', '1.6.0'])('overlays of an unedited skill copy, syntax %s', (syntax) => {
  const metadata = '@extend skills.review { description: "From the fragment" }';
  const replacement = '@extend skills.review { content: "Replacement body." }';
  const copy = '.agents/skills/review/SKILL.md';
  const meta = (id: string): string => `@meta { id: "${id}" syntax: "${syntax}" }\n`;

  async function resolveCopy(source: string) {
    const reads: string[] = [];
    const warnings: string[] = [];
    const result = await resolve(
      {
        'p.prs': meta('p') + source,
        'overlay.prs': meta('overlay') + metadata,
        [copy]: '---\nname: review\ndescription: Original\n---\n\nCopied body.\n',
      },
      {
        universalDir: '.agents',
        isCopyOfSource: () => true,
        isUneditedCopy: () => true,
        onSkillSource: (_path, name) => {
          reads.push(name);
        },
      },
      createLogger({ warn: (message) => warnings.push(message) })
    );
    const block = result.canonicalAst?.blocks.find(({ name }) => name === 'skills');
    const review = (block?.content as ObjectContent | undefined)?.properties['review'] as
      Record<string, Value> | undefined;
    return { review, reads, warnings, errors: result.errors };
  }

  it('does not read a skill copy excluded from an imported metadata overlay', async () => {
    const { review, reads, errors } = await resolveCopy('@use ./overlay(excludes: ["review"])\n');

    expect(errors).toEqual([]);
    expect(review).toBeUndefined();
    expect(reads).toEqual([]);
  });

  it('keeps the copied body when an imported overlay only declares metadata', async () => {
    const { review, reads, warnings, errors } = await resolveCopy(
      `@use ./overlay\n${replacement}\n`
    );

    expect(errors).toEqual([]);
    expect(review?.['description']).toBe('From the fragment');
    expect(valueToText(review?.['content'] ?? '')).toBe('Copied body.');
    expect(reads).toEqual(['review']);
    expect(warnings).toContainEqual(
      expect.stringContaining('@extend target "skills.review" not found')
    );
  });

  it('ignores a body overlay for a copy with no declaration', async () => {
    const { review, reads, warnings, errors } = await resolveCopy(replacement);

    expect(errors).toEqual([]);
    expect(review).toBeUndefined();
    expect(reads).toEqual([]);
    expect(warnings).toContainEqual(
      expect.stringContaining('@extend target "skills.review" not found')
    );
  });

  it('lets an explicitly declared skill replace the copied body', async () => {
    const { review, reads, warnings, errors } = await resolveCopy(
      `@skills { review: { description: "Authored" } }\n${replacement}\n`
    );

    expect(errors).toEqual([]);
    expect(valueToText(review?.['content'] ?? '')).toBe('Replacement body.');
    expect(reads).toEqual([]);
    expect(warnings).not.toContainEqual(
      expect.stringContaining('@extend target "skills.review" not found')
    );
  });

  it('validates a body field on an explicitly declared text skill', async () => {
    const errors = await resolveCopy(
      `@skills { review: """Authored body.""" }\n${replacement}\n`
    ).then(
      (result) => result.errors,
      (error: Error) => [error]
    );

    expect(errors).toEqual([
      expect.objectContaining({ message: expect.stringContaining('can only be text') }),
    ]);
  });
});

describe('a parameter with a name of the resolver', () => {
  it.each(['__fileValues', '__boundNames'])('should refuse %s', async (name) => {
    const source = `---\nname: review\ndescription: d {{${name}}}\nparams:\n  ${name}:\n    type: string\n---\nBODY\n`;
    const files = { [SKILL]: source, 'b.prs': `${PARENT}@skills { review: {} }\n` };

    await expect(resolve(files)).rejects.toThrow(`The key "${name}" is reserved`);
  });

  it('should not fill a name with the data of the resolver', async () => {
    const source =
      '---\nname: review\ndescription: d {{__baseSource}}\nparams:\n  __baseSource:\n    type: string\n    default: own\n---\nBODY\n';

    const skill = await reviewSkill({
      [SKILL]: source,
      'b.prs': `${PARENT}@skills { review: {} }\n`,
    });

    expect(skill['description']).toBe('d own');
  });
});

describe('a filled block text in the frontmatter', () => {
  it.each(['\n', '\r\n'])('should keep the line end %j and the comment', async (end) => {
    const source = [
      '---',
      'name: review',
      'description: | # note',
      '  Reviews {{language}}',
      'license: MIT',
      'params: { language: { type: string, default: go } }',
      '---',
      'BODY',
      '',
    ].join(end);
    const skill = await reviewSkill({
      [SKILL]: source,
      'p.prs': '@meta { id: "p" syntax: "1.6.0" }\n@skills { review: {} }\n',
    });

    expect(skill['__rawFrontmatter']).toContain(
      `description: "Reviews go\\n" # note${end}license: MIT`
    );
  });
});

describe('a contract field of an imported skill next to a local file without frontmatter', () => {
  const META = '@meta { id: "p" syntax: "1.6.0" }\n';
  const ADD = 'inputs: { new: { description: "P" } }';
  const source = (text: string): string =>
    `---\nname: y\ndescription: I\ninputs:\n  log: { description: "${text}" }\nparams: { language: { type: string, default: go } }\n---\nBODY I\n`;
  // A file without frontmatter keeps the one of the import
  const LOCAL = 'BODY N\n';
  const imports = [
    ['a file', 'ext/y.md', '@use ./ext/y.md\n'],
    ['a SKILL.md', 'ext/y/SKILL.md', '@use ./ext/y/SKILL.md\n'],
    ['a registry SKILL.md', 'registry/@skills/y/SKILL.md', '@use @skills/y/SKILL.md\n'],
  ] as const;
  const locals = ['.promptscript/skills/y/SKILL.md', '.agents/skills/y/SKILL.md'];
  const forms = [
    ['@extend', `@extend skills.y { ${ADD} }\n`, 'B go'],
    ['@extend with a value', `@extend skills.y { language: "rust" ${ADD} }\n`, 'B rust'],
    ['@skills', `@skills { y: { ${ADD} } }\n`, 'B go'],
    ['@skills with a value', `@skills { y: { language: "rust" ${ADD} } }\n`, 'B rust'],
  ] as const;

  async function expectContract(files: Record<string, string>, text: string): Promise<void> {
    const result = await resolve(files, { universalDir: '.agents' });
    const skills = result.canonicalAst?.blocks.find((block) => block.name === 'skills');
    const found = (skills?.content as ObjectContent).properties['y'] as Record<string, unknown>;
    const expected = { log: { description: text }, new: { description: 'P' } };

    expect(result.errors).toEqual([]);
    expect(found['content']).toMatchObject({ value: 'BODY N' });
    expect(found['description']).toBe('I');
    expect(found['inputs']).toMatchObject(expected);
    expect(parseYaml(found['__rawFrontmatter'] as string).inputs).toMatchObject(expected);
  }

  it.each(
    imports.flatMap(([from, path, use]) =>
      locals.flatMap((local) =>
        forms.map(([form, change, text]) => [from, local, form, path, use, change, text] as const)
      )
    )
  )(
    'should be filled for %s next to %s with %s',
    async (_from, local, _form, path, use, change, text) => {
      const files = { [path]: source('B {{language}}'), [local]: LOCAL };

      await expectContract({ ...files, 'p.prs': `${META}${use}${change}` }, text);
    }
  );

  it.each(imports)('should take a value of a later file for %s', async (_from, path, use) => {
    const files = {
      [path]: source('B {{language}}'),
      [locals[0]!]: LOCAL,
      'b.prs': `@meta { id: "b" syntax: "1.6.0" }\n${use}@extend skills.y { ${ADD} }\n`,
      'p.prs': `${META}@inherit ./b\n@extend skills.y { language: "rust" }\n`,
    };

    await expectContract(files, 'B rust');
  });

  it.each(imports)('should know the parameters of a parent for %s', async (_from, path, use) => {
    const files = {
      [path]: source('B {{language}} {{lang}} {{other}}'),
      [locals[0]!]: LOCAL,
      'b.prs': `${PARENT}${use}@extend skills.y { language: {{lang}} ${ADD} }\n`,
    };

    await expectContract(files, 'B py py {{other}}');
  });
});

describe('the frontmatter of an imported skill next to a local SKILL.md of the same name', () => {
  const META = '@meta { id: "p" syntax: "1.7.0" }\n';
  const LOCAL = '.promptscript/skills/y/SKILL.md';
  const field = (name: string): string => `  ${name}: { type: string, description: ${name} }`;
  const file = (...lines: string[]): string => ['---', ...lines, '---', 'BODY', ''].join('\n');
  const IMPORT = file(
    'name: y',
    'description: I',
    'params: { p: { type: string, default: import } }',
    'inputs:',
    field('in'),
    field('both'),
    'outputs:',
    field('out'),
    'license: MIT',
    'compatibility: node',
    'metadata: { k: v }',
    'allowed-tools: [Bash, Read]'
  );
  const imports = [
    ['ext/y.md', '@use ./ext/y.md\n'],
    ['ext/y/SKILL.md', '@use ./ext/y\n'],
    ['registry/@skills/y/SKILL.md', '@use @skills/y/SKILL.md\n'],
  ] as const;

  async function run(files: Record<string, string>) {
    const warnings: string[] = [];
    const logger = { verbose() {}, debug() {}, warn: (text: string) => warnings.push(text) };
    const result = await resolve(files, undefined, logger);
    const block = result.canonicalAst?.blocks.find(({ name }) => name === 'skills');
    const skill = (block?.content as ObjectContent).properties['y'] as Record<string, unknown>;
    expect(result.errors).toEqual([]);
    return { warnings, skill, raw: parseYaml(skill['__rawFrontmatter'] as string) };
  }

  it.each(imports)('should be replaced as a whole for %s', async (path, use) => {
    const files = {
      [path]: IMPORT,
      [LOCAL]: file('name: y', 'description: L', 'params: { p: { type: string, default: l } }'),
      'p.prs': META + use,
    };
    const { warnings, skill, raw } = await run(files);

    expect(skill['description']).toBe('L');
    expect(skill['params']).toMatchObject([{ name: 'p', defaultValue: 'l' }]);
    for (const key of ['inputs', 'outputs', 'license', 'compatibility', 'metadata']) {
      expect(skill).not.toHaveProperty(key);
      expect(raw).not.toHaveProperty(key);
    }
    expect(skill).not.toHaveProperty('allowedTools');
    expect(warnings).toEqual([
      expect.stringContaining(
        'does not have its inputs (in, both), outputs (out), license, compatibility, metadata (k), allowed-tools (Bash, Read). Add them'
      ),
    ]);
  });

  it.each(
    imports.flatMap(([path, use]) =>
      [
        '@extend skills.y.inputs { new: { type: string } }\n',
        '@extend skills.y { inputs: { new: { type: string } } }\n',
        '@skills { y: { inputs: { new: { type: string } } } }\n',
      ].map((change) => [path, change, use] as const)
    )
  )('should not come back for %s with %s', async (path, change, use) => {
    const { warnings, skill, raw } = await run({
      [path]: IMPORT,
      [LOCAL]: file('name: y', 'description: L', 'inputs:', '  both: { description: L }'),
      'p.prs': META + use + change,
    });

    expect(new Set(Object.keys(skill['inputs'] as object))).toEqual(new Set(['both', 'new']));
    expect(new Set(Object.keys(raw['inputs']))).toEqual(new Set(['both', 'new']));
    expect(raw['inputs']['both']).toMatchObject({ description: 'L' });
    expect(skill).not.toHaveProperty('outputs');
    expect(warnings.join('\n')).toContain(
      'inputs (in), outputs (out), license, compatibility, metadata (k), allowed-tools (Bash, Read)'
    );
  });

  it('should keep the tools which the project writes', async () => {
    const { skill } = await run({
      'registry/@skills/y/SKILL.md': IMPORT,
      [LOCAL]: file('name: y', 'description: L'),
      'p.prs': `${META}@use @skills/y/SKILL.md\n@skills { y: { allowedTools: ["Write"] } }\n`,
    });

    expect(skill['allowedTools']).toEqual(['Write']);
  });

  const useForms = [
    ...imports.map(([path, use]) => [`@use of ${path}`, path, { 'p.prs': META + use }] as const),
    [
      '@inherit',
      'ext/y.md',
      { 'b.prs': `${META}@use ./ext/y.md\n`, 'p.prs': `${META}@inherit ./b\n` },
    ],
  ] as const;

  it.each(useForms)(
    'should warn only about names which no .prs file writes: %s',
    async (_form, path, files) => {
      const written =
        '@skills { y: { allowedTools: ["Bash"] inputs: { in: { type: string description: "P" } } } }\n';

      const { warnings } = await run({
        [path]: IMPORT,
        [LOCAL]: file('name: y', 'description: L'),
        ...files,
        'p.prs': files['p.prs'] + written,
      });

      const lost = warnings.filter((text) => text.includes(' replaces '));
      expect(lost).toEqual([
        expect.stringContaining(
          'its inputs (both), outputs (out), license, compatibility, metadata (k), allowed-tools (Read). Add'
        ),
      ]);
    }
  );

  it.each(useForms)('should warn once: %s', async (_form, path, files) => {
    const { warnings } = await run({
      [path]: IMPORT,
      [LOCAL]: file('name: y', 'description: L'),
      ...files,
    });

    expect(warnings).toEqual([
      expect.stringContaining(
        'its inputs (in, both), outputs (out), license, compatibility, metadata (k), allowed-tools (Bash, Read)'
      ),
    ]);
  });

  it('should give no warning when the local file has the same names', async () => {
    const { warnings } = await run({
      'ext/y/SKILL.md': IMPORT,
      [LOCAL]: IMPORT.replace('description: I', 'description: L'),
      'p.prs': `${META}@use ./ext/y\n`,
    });

    expect(warnings).toEqual([]);
  });
});
