import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isNodeOfType, type ResolveError, type Value } from '@promptscript/core';
import { Resolver, type ResolverOptions } from '../resolver.js';

type Files = Record<string, string>;
const meta = (syntax = '1.7.0', params = ''): string =>
  `@meta { id: "t" syntax: "${syntax}" ${params} }\n`;
const skill = (fields: string, name = 's'): string => `@skills { ${name}: { ${fields} } }\n`;
const skillMd = (body: string, fields = 'description: d'): string =>
  `---\nname: s\n${fields}\n---\n${body}\n`;

const BASE = 'app/registry/@co/base.prs';
const LOCAL = 'app/.promptscript/skills/s/SKILL.md';
const sealedBase = (sealed: string): string =>
  meta() + skill(`description: "d" content: "c" sealed: ${sealed}`);
const message = (property: string, base = 'registry/@co/base.prs'): string =>
  `Cannot change sealed property '${property}' on skill "s". It is sealed in ${base}. ` +
  'Write the sealed value in this SKILL.md, or remove the file.';

const messageWithParam = (name: string): string =>
  `${message('content')} The sealed text has params, so keep {{${name}}} and the \`params\` there.`;

describe('sealed when a SKILL.md has the name of an imported skill', () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-sealed-file-')));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  async function write(files: Files): Promise<void> {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), text);
    }
  }

  async function run(files: Files, options: Partial<ResolverOptions> = {}, entry?: string) {
    await write(files);
    const resolver = new Resolver({
      registryPath: join(root, 'app/registry'),
      projectRoot: join(root, 'app'),
      localPath: join(root, 'app/.promptscript'),
      cacheDir: join(root, 'app/cache'),
      skills: { universalDir: '.agents' },
      ...options,
    });
    const file = join(root, entry ?? 'app/.promptscript/project.prs');
    // A SKILL.md which changes a seal stops the project with the first change
    const { ast, errors } = await resolver
      .resolve(file)
      .catch((error: unknown) => ({ ast: null, errors: [error as ResolveError] }));
    const content = ast?.blocks.find(({ name }) => name === 'skills')?.content;
    const skills = content && 'properties' in content ? content.properties : {};
    return { messages: errors.map((error) => error.message), errors, skills };
  }

  const field = (skills: Record<string, Value>, key: string, name = 's'): unknown => {
    const value = (skills[name] as Record<string, Value> | undefined)?.[key];
    return isNodeOfType(value, 'TextContent') ? value.value.trim() : value;
  };

  const project = (statement: string, syntax?: string): Files => ({
    'app/.promptscript/project.prs': meta(syntax) + statement,
  });

  describe.each([
    ['1.2.0', '@inherit @co/base\n'],
    ['1.2.0', '@use @co/base\n'],
    ['1.7.0', '@inherit @co/base\n'],
    ['1.7.0', '@use @co/base\n'],
    ['1.7.0', '@use ./mid\n'],
  ])('syntax %s with %s', (syntax, statement) => {
    const files = { 'app/.promptscript/mid.prs': `${meta()}@use @co/base\n` };

    it.each([
      ['["content"]', skillMd('n'), ['content']],
      ['true', skillMd('n'), ['content']],
      ['["description"]', skillMd('n'), []],
      ['["content"]', skillMd('c'), []],
      ['true', skillMd('c'), []],
      ['true', skillMd('c', 'description: d\nlicense: MIT'), ['license']],
      ['["content"]', skillMd('c', 'description: d\nlicense: MIT'), []],
      ['["allowedTools", "content"]', skillMd('n', 'allowed-tools: Read'), ['content']],
    ])('should check sealed: %s against %j', async (sealed, local, expected) => {
      const { messages, errors, skills } = await run({
        ...files,
        ...project(statement, syntax),
        [BASE]: sealedBase(sealed),
        [LOCAL]: local,
      });

      expect(messages).toEqual(expected.map((property) => message(property)));
      expect(errors.map(({ location }) => location?.file)).toEqual(
        expected.map(() => join(root, LOCAL))
      );
      if (sealed === '["description"]') expect(field(skills, 'content')).toBe('n');
    });
  });

  it.each([
    ['no list', 'description: d', []],
    ['the same list', 'description: d\nonly-for: claude', []],
    ['another list', 'description: d\nonly-for: [claude, codex]', ['onlyFor']],
  ])('should keep a sealed onlyFor with %s in the file', async (_name, fields, expected) => {
    const { messages, skills } = await run({
      ...project('@use @co/base\n', '1.8.0'),
      [BASE]: meta('1.8.0') + skill('description: "d" onlyFor: ["claude"] sealed: ["onlyFor"]'),
      [LOCAL]: skillMd('n', fields),
    });

    expect(messages).toEqual(expected.map((property) => message(property)));
    if (expected.length === 0) expect(field(skills, 'onlyFor')).toEqual(['claude']);
  });

  it.each([
    ['in .agents/skills', 'app/.agents/skills/s/SKILL.md'],
    ['in a folder below skills', 'app/.promptscript/skills/team/s/SKILL.md'],
    ['next to a .prs file', 'app/.promptscript/more/skills/s/SKILL.md'],
  ])('should check a file %s', async (_name, local) => {
    const { messages, errors } = await run({
      ...project('@use ./more/skills/x\n'),
      'app/.promptscript/more/skills/x.prs': `${meta()}@use @co/base\n`,
      [BASE]: sealedBase('true'),
      [local]: skillMd('n'),
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(message('content'));
    expect(errors[0]?.location?.file).toBe(join(root, local));
  });

  it('should compare with the SKILL.md of the owner', async () => {
    const files = {
      ...project('@use @co/base\n'),
      [BASE]: meta() + skill('sealed: true'),
      'app/registry/@skills/s/SKILL.md': skillMd('owner', 'description: d\nallowed-tools: Read'),
    };
    const alone = await run(files);
    const changed = await run({ ...files, [LOCAL]: skillMd('n', 'description: n') });

    expect(alone.messages).toEqual([]);
    expect(field(alone.skills, 'content')).toBe('owner');
    expect(changed.messages).toEqual([message('content')]);
  });

  it('should accept the references and scripts of a file which keeps the sealed values', async () => {
    const { messages, skills } = await run({
      ...project('@use @co/base\n'),
      [BASE]: sealedBase('true'),
      [LOCAL]: skillMd('c', 'description: d\nreferences: [r.md]\nscripts: [run.sh]'),
      'app/.promptscript/skills/s/r.md': 'r',
      'app/.promptscript/skills/s/run.sh': 'echo',
    });

    expect(messages).toEqual([]);
    expect(JSON.stringify(skills['s'])).toContain('r.md');
    expect(JSON.stringify(skills['s'])).toContain('run.sh');
  });

  describe('files of the project', () => {
    it.each([
      ['its own base', { 'app/.promptscript/base.prs': sealedBase('true') }, '@use ./base\n'],
      ['its own seal', {}, skill('content: "c" sealed: true')],
      [
        'its own seal on an imported skill',
        { [BASE]: meta() + skill('content: "c"') },
        `@use @co/base\n${skill('sealed: ["content"]')}`,
      ],
    ])('should read the SKILL.md with %s', async (_name, files, statement) => {
      const { messages, skills } = await run({
        ...project(statement),
        ...(files as Files),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toEqual([]);
      expect(field(skills, 'content')).toBe('n');
    });

    it('should keep its own skill above an @inherit of the same name', async () => {
      const parent = { 'app/.promptscript/parent.prs': meta() + skill('content: "p"') };
      const statement = '@use ./own\n@inherit ./parent\n';
      const own = await run({
        ...project(statement),
        ...parent,
        'app/.promptscript/own.prs': sealedBase('true'),
      });
      const imported = await run({
        ...project(statement.replace('./own', '@co/base')),
        [BASE]: sealedBase('true'),
      });

      expect(own.messages).toEqual([]);
      expect(imported.messages).toEqual(['Cannot change sealed property \'content\' on skill "s"']);
    });

    it.each(['@inherit ./base\n', '@use ./base\n'])(
      'should read the SKILL.md of a skill which a file repeats after %s',
      async (statement) => {
        const fields = 'description: "d" content: "c" sealed: ["content"]';
        const { messages, skills } = await run({
          ...project(statement + skill(fields)),
          'app/.promptscript/base.prs': meta() + skill(fields),
          [LOCAL]: skillMd('n'),
        });

        expect(messages).toEqual([]);
        expect(field(skills, 'content')).toBe('n');
      }
    );

    it('should accept the sealed values again in a whole @override', async () => {
      const fields = 'description: "d" content: "c" sealed: ["content"]';
      const { messages } = await run({
        ...project(`@inherit ./base\n@override skills.s { { ${fields} } }\n`),
        'app/.promptscript/base.prs': sealedBase('["content"]'),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toEqual([]);
    });

    it.each(['@inherit ./base\n', '@use ./base\n'])(
      'should report another value of a .prs file after %s',
      async (statement) => {
        const { messages } = await run({
          ...project(statement + skill('content: "n"')),
          'app/.promptscript/base.prs': sealedBase('["content"]'),
          [LOCAL]: skillMd('n'),
        });

        expect(messages).toEqual(['Cannot change sealed property \'content\' on skill "s"']);
      }
    );

    it.each(['@inherit ./base\n', '@use ./base\n'])(
      'should not give the file of the registry to its own sealed skill after %s',
      async (statement) => {
        const fields = 'description: "d" content: "c" sealed: ["content"]';
        const { messages, skills } = await run({
          ...project(statement + skill(fields)),
          'app/.promptscript/base.prs': meta() + skill(fields),
          'app/registry/@skills/s/SKILL.md': skillMd(
            'REG',
            'description: d\nallowed-tools: Bash\nreferences: [r.md]'
          ),
          'app/registry/@skills/s/r.md': 'r',
          [LOCAL]: skillMd('n'),
        });

        expect(messages).toEqual([]);
        expect(field(skills, 'content')).toBe('n');
        expect(field(skills, 'allowedTools')).toBeUndefined();
        expect(field(skills, 'references')).toBeUndefined();
        expect(field(skills, 'resources')).toBeUndefined();
      }
    );

    describe.each(['description: "d" sealed: ["content"]', 'description: "d" sealed: true'])(
      'with its own base which has %s and no content',
      (fields) => {
        const extension = '@extend skills.s.content { """\nx\n""" }\n';
        const phases = '@skills {\n  s: {}\n  @use ./phase\n}\n';

        it.each([
          ['an @extend above', `${extension}@inherit ./base\n`],
          ['a phase above', `${phases}@inherit ./base\n`],
          ['a content below', `@inherit ./base\n${skill('content: "n"')}`],
        ])('should accept %s the @inherit', async (_name, statements) => {
          const { messages } = await run({
            ...project(statements),
            'app/.promptscript/base.prs': meta() + skill(fields),
            'app/.promptscript/phase.prs': meta() + skill('description: "p" content: "PH"', 'p'),
            [LOCAL]: skillMd('n'),
          });

          expect(messages).toEqual([]);
        });
      }
    );

    it('should accept the sealed values of a file in the skills folder again', async () => {
      const fields = 'description: "d" content: "c" sealed: ["content"]';
      const { messages, skills } = await run({
        ...project(`@use ./skills/x\n${skill(fields)}`),
        'app/.promptscript/skills/x.prs': meta() + skill(fields),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toEqual([]);
      expect(field(skills, 'content')).toBe('n');
    });

    it('should read the SKILL.md when the project is the registry', async () => {
      const { messages, skills } = await run(
        {
          'app/base.prs': sealedBase('true'),
          ...project('@use ../base\n'),
          [LOCAL]: skillMd('n'),
        },
        { registryPath: join(root, 'app') }
      );

      expect(messages).toEqual([]);
      expect(field(skills, 'content')).toBe('n');
    });
  });

  describe('who seals the skill', () => {
    it.each([
      ['a skill of the same name in the project', skill('compatibility: "x"')],
      ['a stronger seal of the project', skill('sealed: ["description"]')],
      ['an @extend', '@extend skills.s { references: ["r.md"] }\n'],
    ])('should stay the owner after %s', async (_name, statement) => {
      const { messages } = await run({
        ...project(`@use @co/base\n${statement}`),
        'app/.promptscript/r.md': 'r',
        [BASE]: sealedBase('["content"]'),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toEqual([message('content')]);
    });

    it.each([
      '@override skills.s { { description: "d" content: "c" sealed: true } }\n',
      '@override skills { s: { description: "d" content: "c" sealed: true } }\n',
    ])('should stay the owner after %s', async (statement) => {
      const { messages } = await run({
        ...project(`@use @co/base\n${statement}`),
        [BASE]: sealedBase('true'),
        [LOCAL]: skillMd('n', 'license: MIT'),
      });

      expect(messages).toEqual([message('license')]);
    });

    it('should be the file with an @extend which adds a sealed skill', async () => {
      const { messages } = await run({
        ...project('@use @co/base\n'),
        [BASE]: `${meta()}${skill('content: "o"', 'o')}@extend skills.s { content: "c" sealed: true }\n`,
        [LOCAL]: skillMd('c', 'license: MIT'),
      });

      expect(messages).toEqual([message('license')]);
    });

    it.each([
      ['project', 'content: "c" sealed: ["content"]', 'n', [], ['content']],
      ['skills/x', 'content: "c" sealed: ["content"]', 'n', [], ['content']],
      ['skills/x', 'content: "c" sealed: true', 'n', [], ['content']],
      [
        'project',
        'allowedTools: ["Read"] sealed: ["allowedTools"]',
        'c',
        ['allowed-tools: Bash'],
        [],
      ],
      ['project', 'allowedTools: ["Read"] sealed: true', 'c', ['allowed-tools: Bash'], []],
      [
        'project',
        'allowedTools: ["Read"] sealed: ["allowedTools"]',
        'n',
        ['allowed-tools: Read'],
        ['content'],
      ],
      ['project', 'allowedTools: ["Read"] sealed: true', 'n', ['allowed-tools: Read'], ['content']],
    ])(
      'should be decided for each property: %s.prs with { %s } and a file with %s %s',
      async (file, fields, body, tools, expected) => {
        const { messages } = await run({
          ...project('@use ./skills/x\n'),
          [`app/.promptscript/${file}.prs`]: `${meta()}@use @co/base\n${skill(fields)}`,
          [BASE]: sealedBase('["content"]'),
          [LOCAL]: skillMd(body, ['description: d', ...tools].join('\n')),
        });

        expect(messages).toHaveLength(expected.length);
        for (const property of expected) expect(messages[0]).toContain(message(property));
      }
    );

    it('should name each file which seals the property', async () => {
      const { messages } = await run({
        ...project('@use @co/base\n'),
        [BASE]: `${meta()}@use ./low\n${skill('sealed: true')}`,
        'app/registry/@co/low.prs': sealedBase('["content"]'),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toEqual([
        message('content', 'registry/@co/low.prs and registry/@co/base.prs'),
      ]);
    });

    it('should ignore a key which a file writes itself', async () => {
      const { messages } = await run({
        ...project(`${skill('content: "c" sealed: true __sealedBy: ["x"]')}`),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toEqual([]);
    });
  });

  describe('files outside the project', () => {
    it('should check a skill of another project', async () => {
      const files = {
        ...project('@inherit ../other/.promptscript/project\n'),
        'app/other/.promptscript/project.prs': sealedBase('true'),
        'app/other/.promptscript/skills/s/SKILL.md': skillMd('other'),
      };
      const alone = await run(files);
      const changed = await run({ ...files, [LOCAL]: skillMd('n') });

      expect(alone.messages).toEqual([]);
      expect(field(alone.skills, 'content')).toBe('other');
      expect(changed.messages).toEqual([message('content', 'other/.promptscript/project.prs')]);
    });

    it('should check a project in a folder of this project', async () => {
      const { messages } = await run({
        ...project('@inherit ../packages/x/.promptscript/project\n'),
        'app/packages/x/.promptscript/project.prs': sealedBase('true'),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toEqual([message('content', 'packages/x/.promptscript/project.prs')]);
    });

    it('should report a file of the inherited project against its registry', async () => {
      const { messages, errors } = await run({
        ...project('@inherit ../other/.promptscript/project\n'),
        'app/other/.promptscript/project.prs': `${meta()}@use @co/base\n`,
        'app/other/.promptscript/skills/s/SKILL.md': skillMd('n'),
        [BASE]: sealedBase('true'),
      });

      expect(messages).toHaveLength(1);
      expect(errors[0]?.location?.file).toBe(
        join(root, 'app/other/.promptscript/skills/s/SKILL.md')
      );
    });

    it.each(['cache/registries/h/o/r/v1', 'vendor/h/o/r', 'reference'])(
      'should check a skill of %s',
      async (folder) => {
        const { messages } = await run(
          {
            ...project(`@use ../${folder}/base\n`),
            [`app/${folder}/base.prs`]: sealedBase('true'),
            [LOCAL]: skillMd('n'),
          },
          {
            vendorDir: join(root, 'app/vendor'),
            referenceRoots: { 'https://h/o/r': [join(root, 'app/reference')] },
          }
        );

        expect(messages).toEqual([message('content', `${folder}/base.prs`)]);
      }
    );

    it('should compare the owners of two repositories', async () => {
      const files = (repository: string): Files => ({
        ...project('@use ../cache/registries/h/o/one/v1/skills/x\n'),
        'app/cache/registries/h/o/one/v1/skills/x.prs': `${meta()}@use ../../../${repository}/v1/base\n`,
        [`app/cache/registries/h/o/${repository}/v1/base.prs`]: sealedBase('true'),
        'app/cache/registries/h/o/one/v1/skills/s/SKILL.md': skillMd('n'),
      });

      expect((await run(files('one'))).messages).toEqual([]);
      expect((await run(files('two'))).messages).toHaveLength(1);
    });
  });

  describe('symlinks', () => {
    it('should check a skill folder which is a symlink', async () => {
      await write({ 'app/registry/@co/t/SKILL.md': skillMd('n') });
      await mkdir(join(root, 'app/.promptscript/skills'), { recursive: true });
      await symlink(join(root, 'app/registry/@co/t'), dirname(join(root, LOCAL)), 'dir');

      const { messages } = await run({
        ...project('@use @co/base\n'),
        [BASE]: sealedBase('true'),
      });

      expect(messages).toEqual([message('content')]);
    });

    it('should accept a symlink to the file of the owner', async () => {
      await write({ 'app/registry/@skills/s/SKILL.md': skillMd('owner') });
      await mkdir(join(root, 'app/.promptscript/skills'), { recursive: true });
      await symlink(join(root, 'app/registry/@skills/s'), dirname(join(root, LOCAL)), 'dir');

      const { messages, skills } = await run({
        ...project('@use @co/base\n'),
        [BASE]: meta() + skill('sealed: true'),
      });

      expect(messages).toEqual([]);
      expect(field(skills, 'content')).toBe('owner');
    });

    it('should follow a symlink to the sealing file', async () => {
      await write({ [BASE]: sealedBase('true') });
      await mkdir(join(root, 'app/.promptscript'), { recursive: true });
      await symlink(join(root, 'app/registry/@co'), join(root, 'app/.promptscript/co'), 'dir');

      const { messages } = await run({ ...project('@use ./co/base\n'), [LOCAL]: skillMd('n') });

      expect(messages).toEqual([message('content', '.promptscript/co/base.prs')]);
    });

    it('should know its own files when the project is opened through a symlink', async () => {
      await symlink(join(root, 'app'), join(root, 'link'), 'dir');

      const { messages } = await run(
        {
          ...project('@use ./base\n'),
          'app/.promptscript/base.prs': sealedBase('true'),
          [LOCAL]: skillMd('n'),
        },
        { projectRoot: join(root, 'link'), localPath: join(root, 'link/.promptscript') },
        'link/.promptscript/project.prs'
      );

      expect(messages).toEqual([]);
    });
  });

  it.each([
    [skillMd('n'), ['content']],
    [skillMd('c'), []],
  ])('should check a skill whose name has another case: %j', async (local, expected) => {
    const { messages } = await run({
      ...project('@use @co/base\n'),
      [BASE]: sealedBase('true'),
      'app/.promptscript/skills/S/SKILL.md': local,
    });

    expect(messages).toEqual(expected.map((property) => message(property)));
  });

  it.each([
    ['of its own SKILL.md', { 'app/registry/@co/s/SKILL.md': skillMd('c') }],
    ['of another file', { 'app/registry/@co/s.prs': meta() + skill('content: "c"') }],
  ])('should check a library which seals the content %s', async (_name, files) => {
    const library = {
      ...project('@use @co/base\n'),
      ...(files as Files),
      [BASE]: `${meta()}@use ./s\n${skill('sealed: ["content"]')}`,
    };

    expect((await run(library)).messages).toEqual([]);
    expect((await run({ ...library, [LOCAL]: skillMd('c') })).messages).toEqual([]);
    expect((await run({ ...library, [LOCAL]: skillMd('n') })).messages).toEqual([
      message('content'),
    ]);
  });

  it.each([
    ['', 'default: b', [message('content')]],
    ['', '', [message('content')]],
    ['default: a', 'default: a', []],
    ['default: a', 'default: b', [messageWithParam('p')]],
  ])('should compare the param { %s } with { %s } of the file', async (base, local, expected) => {
    const file = (value: string): string =>
      skillMd('a {{p}}', `description: d\nparams:\n  p: { type: string, ${value} }`);
    const library = {
      ...project(`@use @co/base\n${local === '' ? skill('params: { p: "v" }') : ''}`),
      'app/registry/@co/s/SKILL.md': base === '' ? skillMd('a {{p}}') : file(base),
      [BASE]: `${meta()}@use ./s\n${skill('sealed: ["content"]')}`,
    };

    const { messages } = await run({ ...library, [LOCAL]: file(local) });

    expect(messages).toEqual(expected);
  });

  it('should not check a skill which the project leaves out', async () => {
    const { messages, skills } = await run({
      ...project('@use @co/base(excludes: ["s"])\n'),
      [BASE]: sealedBase('true') + skill('content: "o"', 'o'),
      [LOCAL]: skillMd('n'),
    });

    expect(messages).toEqual([]);
    expect(field(skills, 'content')).toBe('n');
  });

  it('should ignore a generated copy', async () => {
    const { messages } = await run(
      {
        ...project('@use @co/base\n'),
        [BASE]: sealedBase('true'),
        'app/.agents/skills/s/SKILL.md': skillMd('old'),
      },
      { skills: { universalDir: '.agents', isGeneratedCopy: (path) => path.includes('.agents') } }
    );

    expect(messages).toEqual([]);
  });

  it.each([
    ['content', skillMd('n'), 1],
    ['content', skillMd('c', 'license: MIT'), 0],
    ['license', skillMd('n'), 0],
  ])('should wait for the value of a parameter in sealed: %s', async (name, local, count) => {
    const { messages } = await run({
      ...project(`@inherit @co/base(p: "${name}")\n`),
      [BASE]:
        meta('1.7.0', 'params: { p: string }') +
        skill('description: "d" content: "c" sealed: ["{{p}}"]'),
      [LOCAL]: local,
    });

    expect(messages).toEqual(Array.from({ length: count }, () => message('content')));
  });

  it('should compare the values which the parameters fill', async () => {
    const files = {
      ...project('@inherit @co/base(p: "v")\n'),
      [BASE]:
        meta('1.7.0', 'params: { p: string }') +
        skill('description: "d" content: "a {{p}}" sealed: true'),
    };

    expect((await run({ ...files, [LOCAL]: skillMd('a v') })).messages).toEqual([]);
    expect((await run({ ...files, [LOCAL]: skillMd('a w') })).messages).toEqual([
      message('content'),
    ]);
  });

  describe('a sealed text is compared after its parameters are filled', () => {
    const withParam = (value: string): string =>
      skillMd('a {{x}}', `description: d\nparams:\n  x: { type: string, ${value} }`);
    const sealed = (content: string): string =>
      meta() + skill(`description: "d" ${content} sealed: ["content"]`);
    const argument = skill('x: "v"');
    const nested = (own: string): Files => ({
      ...project(`@inherit ./parent\n${own}`),
      'app/.promptscript/parent.prs': `${meta()}@inherit @co/base\n`,
    });
    const direct = (own: string): Files => project(`@inherit @co/base\n${own}`);

    it.each<[string, Files, string, string, string[]]>([
      ['an argument', direct(argument), 'a {{x}}', '', [message('content')]],
      ['a later argument', nested(argument), 'a {{x}}', '', [message('content')]],
      ['a default', direct(''), 'a {{x}}', 'default: v', [message('content')]],
      ['an argument over the default', nested(argument), 'a b', 'default: b', [message('content')]],
      ['the same default', nested(''), 'a b', 'default: b', []],
      ['the same argument', direct(argument), 'a v', '', []],
    ])(
      'should compare the text of a .prs file with %s',
      async (_name, files, text, value, errors) => {
        const { messages } = await run({
          ...files,
          [BASE]: sealed(`content: "${text}"`),
          [LOCAL]: withParam(value),
        });

        expect(messages).toEqual(errors);
      }
    );

    it.each<[string, Files, string]>([
      ['an argument', direct(argument), ''],
      ['an argument over the default', direct(argument), 'default: b'],
      ['a later argument', nested(argument), ''],
      ['a later argument over the default', nested(argument), 'default: b'],
    ])('should fill a param of the library with %s', async (_name, files, value) => {
      const { messages, skills } = await run({
        ...files,
        [BASE]: sealed(''),
        'app/registry/@skills/s/SKILL.md': withParam(value),
        [LOCAL]: withParam(value).replace('description: d', 'description: other'),
      });

      expect(messages).toEqual([]);
      expect(field(skills, 'content')).toBe('a v');
    });

    it('should compare a param which the file of the library does not have', async () => {
      const files = {
        ...direct(argument),
        [BASE]: sealed(''),
        'app/registry/@skills/s/SKILL.md': skillMd('a {{x}}'),
      };

      const { messages } = await run({ ...files, [LOCAL]: withParam('') });

      expect(messages).toEqual([message('content')]);
    });

    it.each<[string, string, Files]>([
      ['a default', 'default: v', project('@use @co/base\n')],
      ['an argument', '', direct(argument)],
      ['an argument through a parent', '', nested(argument)],
    ])(
      'should compare a param with %s which the file of the project does not declare',
      async (_name, value, files) => {
        const library = {
          ...files,
          [BASE]: sealed(''),
          'app/registry/@skills/s/SKILL.md': withParam(value),
        };

        const alone = await run(library);
        const changed = await run({ ...library, [LOCAL]: skillMd('a {{x}}') });

        expect(field(alone.skills, 'content')).toBe('a v');
        expect(changed.messages).toEqual([messageWithParam('x')]);
      }
    );

    it('should tell to keep the params when the SKILL.md has the printed text', async () => {
      const library = {
        ...project(`${argument}@inherit @co/base\n`),
        [BASE]: sealed(''),
        'app/registry/@skills/s/SKILL.md': withParam('default: b'),
      };

      const printed = await run({ ...library, [LOCAL]: skillMd('a v') });
      const kept = await run({ ...library, [LOCAL]: withParam('default: b') });

      expect(printed.messages).toEqual([messageWithParam('x')]);
      expect(kept.messages).toEqual([]);
      expect(field(kept.skills, 'content')).toBe('a v');
    });

    it('should accept braces which no file declares as a param', async () => {
      const { messages } = await run({
        ...project('@use @co/base\n'),
        [BASE]: sealed('content: "a {{x}}"'),
        [LOCAL]: skillMd('a {{x}}'),
      });

      expect(messages).toEqual([]);
    });

    it('should ignore a param which the text does not use', async () => {
      const { messages } = await run({
        ...direct(argument),
        [BASE]: sealed('content: "c"'),
        [LOCAL]: skillMd('c', 'description: d\nparams:\n  x: { type: string }'),
      });

      expect(messages).toEqual([]);
    });

    it('should fill a text which only the project seals', async () => {
      const { messages, skills } = await run({
        ...project(skill('description: "d" content: "a {{x}}" sealed: ["content"] x: "v"')),
        [LOCAL]: withParam(''),
      });

      expect(messages).toEqual([]);
      expect(field(skills, 'content')).toBe('a v');
    });
  });

  it.each([
    ['the project', 'app'],
    ['the sources', 'app/.promptscript'],
  ])('should check a registry which has the folder of %s', async (_name, registry) => {
    const { messages } = await run(
      {
        ...project('@use @co/base\n'),
        [`${registry}/@co/base.prs`]: sealedBase('["content"]'),
        [LOCAL]: skillMd('n'),
      },
      { registryPath: join(root, registry) }
    );

    const base = registry === 'app' ? '@co/base.prs' : '.promptscript/@co/base.prs';
    expect(messages).toEqual([message('content', base)]);
  });

  describe('when an own file and the entry file read one SKILL.md', () => {
    const params = 'description: d\nparams:\n  p: { type: string, default: a }';

    it.each([
      ['a text', skillMd('n'), 'n'],
      ['a param', skillMd('n {{p}}', params), 'n a'],
    ])('should read it again with %s', async (_name, local, expected) => {
      const { messages, skills } = await run({
        ...project('@use ./mid\n'),
        'app/.promptscript/mid.prs': `${meta()}@use @co/base\n`,
        [BASE]: meta() + skill('description: "d" sealed: ["description"]'),
        [LOCAL]: local,
      });

      expect(messages).toEqual([]);
      expect(field(skills, 'content')).toBe(expected);
    });
  });

  it('should refuse other arguments than the own file had', async () => {
    const { messages } = await run({
      ...project(`@use ./mid\n${skill('params: { p: "v" }')}`),
      'app/.promptscript/mid.prs': `${meta()}@use @co/base\n`,
      [BASE]: meta() + skill('description: "d" sealed: ["content"]'),
      [LOCAL]: skillMd('n {{p}}', 'description: d\nparams:\n  p: { type: string, default: a }'),
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("Cannot change sealed property 'content'");
  });

  it('should skip an empty folder of shared resources', async () => {
    await mkdir(join(root, 'app/.promptscript/shared'), { recursive: true });

    const { messages, skills } = await run({
      ...project(skill('description: "d"')),
      [LOCAL]: skillMd('n'),
    });

    expect(messages).toEqual([]);
    expect(field(skills, 'resources')).toBeUndefined();
  });

  it('should skip a folder of shared resources which cannot be read', async () => {
    const shared = join(root, 'app/.promptscript/shared');
    await mkdir(shared, { recursive: true });
    await chmod(shared, 0o000);

    const { messages } = await run({
      ...project(skill('description: "d"')),
      [LOCAL]: skillMd('n'),
    });
    await chmod(shared, 0o755);

    expect(messages).toEqual([]);
  });

  it.each([
    ['is a folder', false],
    ['links out of the registry', true],
  ])('should not compare the phases with a registry SKILL.md which %s', async (_name, isLink) => {
    const registryFile = join(root, 'app/registry/@skills/s/SKILL.md');
    await mkdir(isLink ? dirname(registryFile) : registryFile, { recursive: true });
    if (isLink) {
      await writeFile(join(root, 'outside.md'), skillMd('outside'));
      await symlink(join(root, 'outside.md'), registryFile);
    }

    const { messages, skills } = await run({
      ...project('@use @co/base\n'),
      [BASE]: `${meta()}@skills {\n  s: { description: "d" }\n  @use ./first\n}\n`,
      'app/registry/@co/first.prs':
        meta() + skill('description: "first" content: "first phase"', 'first'),
      [LOCAL]: skillMd('n'),
    });

    expect(messages).toEqual([]);
    expect(field(skills, 'content')).toContain('first phase');
  });

  it.each([
    ['a skill with another file', skillMd('c'), 'S'],
    ['a skill which nothing seals', skillMd('n'), 'S'],
  ])('should accept a name in another case for %s', async (_name, local, folder) => {
    const { messages } = await run({
      ...project(`@use @co/base\n`),
      [BASE]: meta() + skill(`description: "d" content: "c"`),
      [`app/.promptscript/skills/${folder}/SKILL.md`]: local,
    });

    expect(messages).toEqual([]);
  });

  it('should accept a name in another case for a skill which is only a text', async () => {
    const { messages } = await run({
      ...project('@skills { s: "x" }'),
      'app/.promptscript/skills/S/SKILL.md': skillMd('n'),
    });

    expect(messages).toEqual([]);
  });

  it('should read the SKILL.md of the universal folder over an imported skill', async () => {
    const { messages, skills } = await run({
      ...project('@use @co/base\n'),
      [BASE]: meta() + skill('description: "d" content: "c"'),
      'app/.agents/skills/s/SKILL.md': skillMd('n'),
    });

    expect(messages).toEqual([]);
    expect(field(skills, 'content')).toBe('n');
  });

  it('should skip the resources which are no files', async () => {
    const { messages, skills } = await run({
      ...project(
        skill('resources: ["x", { relativePath: "a" }, { relativePath: "b.txt", content: "b" }]')
      ),
      [LOCAL]: skillMd('n'),
      'app/.promptscript/skills/s/a.txt': 'a',
    });

    expect(messages).toEqual([]);
    expect(field(skills, 'resources')).toEqual(
      ['b.txt', 'a.txt'].map((relativePath) => expect.objectContaining({ relativePath }))
    );
  });

  describe.skipIf(!existsSync(tmpdir().toUpperCase()))('with a path in another case', () => {
    it.each([
      ['../Registry/base', 'registry/base.prs'],
      ['../Node_modules/x/base', 'node_modules/x/base.prs'],
    ])('should check the seal of %s', async (path, file) => {
      const { messages } = await run({
        ...project(`@use ../${path}\n`.replace('../../', '../')),
        [`app/${file}`]: sealedBase('["content"]'),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain("Cannot change sealed property 'content'");
    });

    it('should check the seal of a package which is a symlink', async () => {
      await write({ 'packages/base/base.prs': sealedBase('["content"]') });
      await mkdir(join(root, 'app/node_modules'), { recursive: true });
      await symlink(join(root, 'packages/base'), join(root, 'app/node_modules/base'));

      const { messages } = await run({
        ...project('@use ../Node_modules/base/base\n'),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toHaveLength(1);
    });
  });

  describe('in a package or a repository inside the project', () => {
    it.each<[string, string, Files]>([
      ['a package', 'node_modules/base', {}],
      ['a repository', 'lib/shared/skills', { 'app/lib/shared/.git/HEAD': 'ref: x' }],
      ['a submodule', 'lib/shared', { 'app/lib/shared/.git': 'gitdir: x' }],
    ])('should check the seal of %s', async (_name, folder, files) => {
      const { messages } = await run({
        ...project(`@use ../${folder}/base\n`),
        ...files,
        [`app/${folder}/base.prs`]: sealedBase('["content"]'),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toEqual([message('content', `${folder}/base.prs`)]);
    });

    it('should check the seal of a package which is a symlink', async () => {
      // One repository holds both, as a monorepo does, so the link may be followed
      await write({ '.git/HEAD': 'ref: x', 'packages/base/base.prs': sealedBase('["content"]') });
      await mkdir(join(root, 'app/node_modules'), { recursive: true });
      await symlink(join(root, 'packages/base'), join(root, 'app/node_modules/base'));

      const { messages } = await run({
        ...project('@use ../node_modules/base/base\n'),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toEqual([message('content', 'node_modules/base/base.prs')]);
    });

    it.each<[string, Files]>([
      ['the repository of the project', { 'app/.git/HEAD': 'ref: x' }],
      ['a repository with all sources', { 'app/.promptscript/.git': 'gitdir: x' }],
    ])('should accept a change in %s', async (_name, files) => {
      const { messages, skills } = await run({
        ...project('@use ./lib/base\n'),
        ...files,
        'app/.promptscript/lib/base.prs': sealedBase('["content"]'),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toEqual([]);
      expect(field(skills, 'content')).toBe('n');
    });
  });

  it.each<[string, Files, string]>([
    ['own seal', project(skill('description: "d" allowedTools: ["Read"] sealed: true')), 'n'],
    ['own content', project(skill('description: "d" content: "c" sealed: true')), 'n'],
    ['seal of the base', { ...project('@use @co/base\n'), [BASE]: sealedBase('true') }, 'c'],
  ])('should read the fallback of the registry with an %s', async (_name, files, expected) => {
    const { messages, skills } = await run({
      ...files,
      'app/registry/@skills/s/SKILL.md': skillMd('n'),
    });

    expect(messages).toEqual([]);
    expect(field(skills, 'content')).toBe(expected);
  });

  describe('with an inline @use', () => {
    const composed = `@skills {\n  t: { description: "t" content: "t" }\n  @use ./phase\n}\n`;

    it('should check the skill which is a phase', async () => {
      const { messages } = await run({
        ...project(composed),
        'app/.promptscript/phase.prs': `${meta()}@use @co/base\n`,
        [BASE]: sealedBase('true'),
        [LOCAL]: skillMd('n'),
      });

      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain(message('content'));
    });

    const own = (fields: string): string => `@skills {\n  s: { ${fields} }\n  @use ./phase\n}\n`;
    const ownSeal = own('description: "d" content: "n" sealed: ["content"]');
    it.each<[string, string, string, string, string, string?]>([
      ['own parent', ownSeal, './base', skill('content: "c"'), 'c'],
      ['registry parent', ownSeal, '@co/base', skill('content: "c"'), 'c'],
      ['SKILL.md', ownSeal, './base', skill('description: "d"'), 'f', skillMd('f')],
      [
        'own parent with a seal',
        own('description: "d"'),
        './base',
        skill('content: "c" sealed: ["content"]'),
        'c',
      ],
    ])(
      'should add the phases of the project to its own sealed skill: %s',
      async (_name, block, parent, base, expected, local) => {
        const { messages, skills } = await run({
          ...project(`${block}@inherit ${parent}\n`),
          'app/.promptscript/phase.prs': meta() + skill('description: "p" content: "PHASE"', 'p'),
          [parent === '@co/base' ? BASE : 'app/.promptscript/base.prs']: meta() + base,
          ...(local ? { [LOCAL]: local } : {}),
        });

        expect(messages).toEqual([]);
        expect(field(skills, 'content')).toMatch(new RegExp(`^${expected}\\n\\n[^]*PHASE`));
      }
    );

    describe('and a file of the project for its own sealed skill', () => {
      const PHASES: Files = {
        'app/.promptscript/phase.prs':
          meta() + skill('description: "p" content: "PHASE" allowedTools: ["Read"]', 'p'),
        'app/.promptscript/other.prs': meta() + skill('description: "q" content: "OTHER"', 'q'),
      };
      const block = (fields: string, phase?: string): string => {
        const uses = phase === undefined ? '' : `  @use ./${phase}\n`;
        return `@skills {\n  s: { description: "d" ${fields} }\n${uses}}\n`;
      };

      it.each<[string, string, string]>([
        ['["content"]', './base', 'phase'],
        ['["allowedTools"]', './base', 'phase'],
        ['["allowedTools"]', './base', 'other'],
        ['true', './base', 'phase'],
        ['["content"]', '@co/base', 'phase'],
        ['["allowedTools"]', '@co/base', 'phase'],
      ])(
        'should accept it when the parent has a phase too: sealed: %s, %s, %s',
        async (sealed, parent, phase) => {
          const parentFile = parent === '@co/base' ? BASE : 'app/.promptscript/base.prs';
          for (const file of [skillMd('n'), skillMd('n', 'allowed-tools: Bash')]) {
            const { messages, skills } = await run({
              ...PHASES,
              ...project(block('sealed: ' + sealed, phase) + '@inherit ' + parent + '\n'),
              'app/registry/@co/phase.prs': PHASES['app/.promptscript/phase.prs']!,
              [parentFile]: meta() + block('', 'phase'),
              [LOCAL]: file,
            });

            expect(messages).toEqual([]);
            expect(field(skills, 'content')).toMatch(/^n\n\n[^]*PHASE/);
          }
        }
      );

      it.each([undefined, 'phase', 'other'])(
        'should accept the text of the parent without its phase, with the own phase %s',
        async (phase) => {
          const { messages, skills } = await run({
            ...PHASES,
            ...project(`@inherit ./base\n${block('sealed: ["content"]', phase)}`),
            'app/.promptscript/base.prs': meta() + block('content: "C"', 'phase'),
            [LOCAL]: skillMd('C'),
          });

          expect(messages).toEqual([]);
          expect(field(skills, 'content')).toMatch(/^C\n\n[^]*PHASE/);
        }
      );

      it('should accept the tools which only its phases have', async () => {
        const { messages } = await run({
          ...PHASES,
          ...project(block('content: "c" sealed: ["allowedTools"]', 'phase')),
          [LOCAL]: skillMd('c', 'allowed-tools: Read'),
        });

        expect(messages).toEqual([]);
      });

      it.each([
        ['["content"]', 'content'],
        ['["allowedTools"]', 'allowedTools'],
      ])('should report it when the parent seals %s', async (sealed, property) => {
        const { messages } = await run({
          ...PHASES,
          ...project('@inherit @co/base\n'),
          'app/registry/@co/phase.prs': PHASES['app/.promptscript/phase.prs']!,
          [BASE]: meta() + block(`content: "C" sealed: ${sealed}`, 'phase'),
          [LOCAL]: skillMd('n'),
        });

        expect(messages).toEqual([message(property)]);
      });
    });

    it('should report the phases of the project which change the seal of the registry', async () => {
      const { messages } = await run({
        ...project(`${own('description: "d"')}@inherit @co/base\n`),
        'app/.promptscript/phase.prs': meta() + skill('description: "p" content: "PHASE"', 'p'),
        [BASE]: sealedBase('["content"]'),
      });

      expect(messages).toEqual([
        expect.stringContaining(`Cannot change sealed property 'content' on skill "s"`),
      ]);
    });

    it('should check a composed skill of the owner', async () => {
      const files = (body: string): Files => ({
        ...project('@use @co/base\n'),
        [BASE]: `${meta()}@skills {\n  s: { description: "d" content: "c" sealed: true }\n  @use ./phase\n}\n`,
        'app/registry/@co/phase.prs': meta() + skill('description: "p" content: "PHASE"', 'phase'),
        [LOCAL]: skillMd(body),
      });

      const same = await run(files('c'));
      expect(same.messages).toEqual([]);
      expect(field(same.skills, 'content')).toMatch(/^c\n\n[^]*PHASE/);
      expect((await run(files('n'))).messages).toEqual([message('content')]);
    });
  });
});
