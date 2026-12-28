import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { blockBodyToContent, type ResolveError } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const meta = (syntax: string): string => `@meta { id: "t" syntax: "${syntax}" }\n`;
const skill = (fields: string): string => `@skills { s: { ${fields} } }\n`;
const CONTENT = 'Cannot change sealed property \'content\' on skill "s"';
const SEALED = 'Cannot change protected property \'sealed\' on skill "s"';

/** The files of the project itself. Every other file or folder is a library of its own. */
const OWN_FILES = new Set(['project.prs', 'skills', 'sub', 'app', '@skills']);

describe('sealed when a skill is merged by name', () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-sealed-merge-')));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  async function resolveProject(files: Record<string, string>) {
    await rm(root, { recursive: true, force: true });
    for (const [name, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), text);
    }
    const libraries = Object.keys(files)
      .map((name) => name.split('/')[0]!)
      .filter((name) => !OWN_FILES.has(name));
    const resolver = new Resolver({
      registryPath: root,
      projectRoot: root,
      localPath: root,
      referenceRoots: Object.fromEntries(libraries.map((name) => [name, [join(root, name)]])),
    });
    const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));
    const block = canonicalAst?.blocks.find(({ name }) => name === 'skills');
    const content = block && blockBodyToContent(block.body);
    const value = content && 'properties' in content ? content.properties['s'] : undefined;
    return { messages: errors.map(({ message }) => message), skill: value, errors };
  }

  const ways: [string, string][] = [
    ['1.2.0', '@inherit ./base\n'],
    ['1.7.0', '@inherit ./base\n'],
    ['1.7.0', '@use ./base\n'],
  ];

  describe.each(ways)('syntax %s with %s', (syntax, statement) => {
    it.each([
      ['["content"]', 'content: "n"', [CONTENT]],
      ['true', 'content: "n"', [CONTENT]],
      ['["content"]', 'sealed: false', [SEALED]],
      ['true', 'sealed: ["content"]', [SEALED]],
      ['["content"]', 'content: "c" description: "n"', []],
      ['["content"]', 'sealed: ["description"]', []],
    ])('should check sealed: %s and { %s }', async (sealed, local, expected) => {
      const { messages, errors } = await resolveProject({
        'base.prs': meta(syntax) + skill(`description: "d" content: "c" sealed: ${sealed}`),
        'project.prs': meta(syntax) + statement + skill(local),
      });

      expect(messages).toEqual(expected);
      expect(errors.map(({ location }) => location?.file)).toEqual(
        expected.map(() => join(root, 'project.prs'))
      );
    });
  });

  it('should keep the inherited value when @inherit is below the skill', async () => {
    const { messages, skill: merged } = await resolveProject({
      'base.prs': meta('1.7.0') + skill('description: "d" content: "c" sealed: ["content"]'),
      'project.prs': `${meta('1.7.0')}${skill('content: "n" sealed: false')}@inherit ./base\n`,
    });

    expect(messages).toEqual([]);
    expect(merged).toMatchObject({ content: 'c', sealed: ['content'] });
  });

  it.each([
    ['content: "n"', 'sealed: ["content"]', [CONTENT]],
    ['content: "c"', 'sealed: ["content"]', []],
    ['sealed: false', 'sealed: ["content"]', [CONTENT, SEALED]],
    ['content: "n" sealed: true', 'sealed: false', []],
  ])('should check { %s } of @inherit below a @use with { %s }', async (parent, base, expected) => {
    const content = parent.includes('content') ? '' : ' content: "n"';
    const { messages, errors } = await resolveProject({
      'base.prs': meta('1.7.0') + skill(`description: "d" content: "c" ${base}`),
      'parent.prs': meta('1.7.0') + skill(`description: "d" ${parent}${content}`),
      'project.prs': `${meta('1.7.0')}@use ./base\n@inherit ./parent\n`,
    });

    expect([...messages].sort()).toEqual([...expected].sort());
    expect(errors.map(({ location }) => location?.line)).toEqual(expected.map(() => 3));
  });

  it.each([
    ['"content"', '"description"', ['content', 'description']],
    ['"content"', '["description"]', ['content', 'description']],
    ['["content"]', '"description"', ['content', 'description']],
    ['"content"', '"content"', 'content'],
    ['"content"', 'true', true],
  ])('should join sealed: %s with %s', async (sealed, local, expected) => {
    for (const statement of ['@inherit ./base', '@use ./base']) {
      const { messages, skill: merged } = await resolveProject({
        'base.prs': meta('1.7.0') + skill(`description: "d" content: "c" sealed: ${sealed}`),
        'project.prs': `${meta('1.7.0')}${statement}\n${skill(`sealed: ${local}`)}`,
      });

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({ sealed: expected });
    }
  });

  describe('with a SKILL.md on disk', () => {
    const md = (body: string, extra = ''): string =>
      `---\nname: s\ndescription: d\n${extra}---\n${body}\n`;
    const HINT = '. It is sealed in ';
    const END = '. Write the sealed value in this SKILL.md, or remove the file.';
    const tools = 'Cannot change sealed property \'allowedTools\' on skill "s"';
    const agent = 'Cannot change sealed property \'agent\' on skill "s"';

    it.each([
      ['1.2.0', '@inherit ./base', '["content"]', md('n'), CONTENT],
      ['1.7.0', '@inherit ./base', '["content"]', md('n'), CONTENT],
      ['1.7.0', '@use ./base', '["content"]', md('n'), CONTENT],
      ['1.7.0', '@use ./base', 'true', md('c', 'allowed-tools: [Bash]\n'), tools],
      ['1.7.0', '@use ./base', 'true', md('c', 'agent: x\n'), agent],
    ])('should report a change: %s %s, sealed: %s', async (syntax, way, sealed, file, message) => {
      const { errors } = await resolveProject({
        'base.prs': meta(syntax) + skill(`description: "d" content: "c" sealed: ${sealed}`),
        'project.prs': `${meta(syntax)}${way}\n`,
        'skills/s/SKILL.md': file,
      }).catch((error: unknown) => ({ errors: [error as ResolveError] }));

      expect(errors).toHaveLength(1);
      expect(errors[0]?.message).toContain(`${message}${HINT}base.prs${END}`);
      expect(errors[0]?.location?.file).toBe(join(root, 'skills/s/SKILL.md'));
    });

    it.each([
      ['content: "c" sealed: ["content"]', md('c')],
      ['content: "c" sealed: ["description"]', md('n')],
      ['sealed: true', md('n', 'allowed-tools: [Bash]\n')],
    ])('should read the file for { %s }', async (fields, file) => {
      const { messages, skill: merged } = await resolveProject({
        'base.prs': meta('1.7.0') + skill(`description: "d" ${fields}`),
        'project.prs': `${meta('1.7.0')}@use ./base\n`,
        'skills/s/SKILL.md': file,
      });

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({ __rawFrontmatter: expect.any(String) });
    });

    const META = meta('1.7.0');

    /** An error of an imported file is thrown, one of the project itself is returned. */
    const firstError = (result: ReturnType<typeof resolveProject>): Promise<string> =>
      result.then(
        ({ messages }) => messages[0] ?? 'no error',
        (error: unknown) => (error as ResolveError).message
      );

    it('should resolve two imports with one base when the project has the file', async () => {
      for (const fields of ['description: "d" content: "c"', 'description: "d" sealed: true']) {
        const { messages, skill: merged } = await resolveProject({
          'base.prs': META + skill(fields),
          'team.prs': `${META}@use ./base\n`,
          'project.prs': `${META}@use ./base\n@use ./team\n`,
          'skills/s/SKILL.md': md('n'),
        });

        expect(messages).toEqual([]);
        expect(merged).toMatchObject({ content: expect.objectContaining({ value: 'n' }) });
      }
    });

    it.each(['allowedTools: ["Read"]', 'agent: "a"', 'userInvocable: false'])(
      'should report a file which leaves out { %s }',
      async (field) => {
        const result = resolveProject({
          'base.prs': META + skill(`description: "d" ${field} sealed: true`),
          'project.prs': `${META}@use ./base\n`,
          'skills/s/SKILL.md': md('n'),
        });

        expect(await firstError(result)).toContain(
          `Cannot change sealed property '${field.split(':')[0]}' on skill "s"${HINT}`
        );
      }
    );

    it.each([
      ['trigger: "go"', 'c'],
      ['license: "MIT"', 'c'],
      ['userInvocable: true disableModelInvocation: false', 'c'],
      ['content: """\none\ntwo\n"""', 'one\r\ntwo'],
    ])('should accept a file without a change in the output for { %s }', async (field, body) => {
      const content = field.startsWith('content') ? '' : 'content: "c"';
      const { messages } = await resolveProject({
        'base.prs': META + skill(`description: "d" ${content} ${field} sealed: true`),
        'project.prs': `${META}@use ./base\n`,
        'skills/s/SKILL.md': md(body),
      });

      expect(messages).toEqual([]);
    });

    it.each(['exclude: ["skills"]', 'only: ["context"]'])(
      'should not check a skill which @use leaves out with %s',
      async (filter) => {
        const { messages, skill: merged } = await resolveProject({
          'base.prs':
            META + '@context { a: "b" }\n' + skill('description: "d" content: "c" sealed: true'),
          'project.prs': `${META}@use ./base(${filter})\n`,
          'skills/s/SKILL.md': md('n'),
        });

        expect(messages).toEqual([]);
        expect(merged).toMatchObject({ content: expect.objectContaining({ value: 'n' }) });
      }
    );

    it('should report a file which changes a sealed skill of an inline @use', async () => {
      const result = resolveProject({
        'phases/s.prs': META + skill('description: "d" content: "c" sealed: ["content"]'),
        'project.prs': `${META}@skills { o: { description: "o" content: "o" } @use ./phases/s }\n`,
        'skills/s/SKILL.md': md('n'),
      });

      expect(await firstError(result)).toContain(CONTENT + HINT);
    });

    it('should read the file of an inherited project for its own skill', async () => {
      await resolveProject({
        'sub/.promptscript/project.prs':
          META + skill('description: "d" content: "c" sealed: ["content"]'),
        'sub/.promptscript/skills/s/SKILL.md': md('n'),
        'app/project.prs': `${META}@inherit ../sub/.promptscript/project\n`,
        'project.prs': META,
      });
      const app = join(root, 'app');
      const resolver = new Resolver({ registryPath: app, projectRoot: root, localPath: app });

      const { errors } = await resolver.resolve(join(app, 'project.prs'));

      expect(errors).toEqual([]);
    });

    it('should not take two parts of tool names for the same tools', async () => {
      const result = resolveProject({
        'base.prs':
          META +
          skill(
            'description: "d" content: "c" allowedTools: ["Bash(git log)", "Bash(npm test)"] sealed: true'
          ),
        'project.prs': `${META}@use ./base\n`,
        'skills/s/SKILL.md': md('c', 'allowed-tools: Bash(npm log), Bash(git test)\n'),
      });

      expect(await firstError(result)).toContain(tools + HINT);
    });

    it('should accept a file without frontmatter, which changes no property', async () => {
      const { messages, skill: merged } = await resolveProject({
        'base.prs': META + skill('content: "c" allowedTools: ["Read"] sealed: true'),
        'project.prs': `${META}@use ./base\n`,
        'skills/s/SKILL.md': 'c\n',
      });

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({ allowedTools: ['Read'] });
    });

    it('should read a tool with nested brackets as one tool', async () => {
      const { messages } = await resolveProject({
        'base.prs':
          META +
          skill('description: "d" content: "c" allowedTools: ["Bash(echo $(pwd) *)"] sealed: true'),
        'project.prs': `${META}@use ./base\n`,
        'skills/s/SKILL.md': md('c', 'allowed-tools: Bash(echo $(pwd) *)\n'),
      });

      expect(messages).toEqual([]);
    });

    it('should report a file beside a library file which changes the skill of another file', async () => {
      const result = resolveProject({
        'base.prs': META + skill('description: "d" content: "c" sealed: true'),
        'lib/skills/mid.prs': `${META}@use ../../base\n`,
        'lib/skills/s/SKILL.md': md('n'),
        'project.prs': `${META}@use ./lib/skills/mid\n`,
      });

      expect(await firstError(result)).toContain(CONTENT + HINT);
    });

    it('should report a file which leaves out a value of the file of a library', async () => {
      const result = resolveProject({
        'lib/skills/base.prs': META + skill('description: "d" sealed: true'),
        'lib/skills/s/SKILL.md': md('n', 'disable-model-invocation: true\n'),
        'project.prs': `${META}@use ./lib/skills/base\n`,
        'skills/s/SKILL.md': md('n'),
      });

      expect(await firstError(result)).toContain(
        `Cannot change sealed property 'disableModelInvocation' on skill "s"${HINT}`
      );
    });

    it.each([
      ['allowedTools: ["Read"]', 'allowed-tools: [Bash]', 'allowedTools'],
      ['agent: "a"', 'agent: b', 'agent'],
      ['context: "fork"', 'context: inline', 'context'],
      ['userInvocable: true', 'user-invocable: false', 'userInvocable'],
      ['disableModelInvocation: false', 'disable-model-invocation: true', 'disableModelInvocation'],
      ['license: "MIT"', 'license: ISC', 'license'],
    ])('should report { %s } which the file changes with %s', async (field, line, property) => {
      const message = `Cannot change sealed property '${property}' on skill "s"${HINT}`;

      for (const content of ['content: "c"', '']) {
        const result = resolveProject({
          'base.prs': META + skill(`description: "d" ${content} ${field} sealed: true`),
          'project.prs': `${META}@use ./base\n`,
          'skills/s/SKILL.md': md('c', `${line}\n`),
        });

        expect(await firstError(result)).toContain(message);
      }
    });

    it.each(['', 'params: { p: "x" }'])(
      'should report a file below a seal when the base has only { %s }',
      async (fields) => {
        const result = resolveProject({
          'base.prs': META + skill(fields),
          'mid.prs': `${META}@use ./base\n${skill('agent: "a" sealed: ["agent"]')}`,
          'project.prs': `${META}@use ./mid\n`,
          'skills/s/SKILL.md': md('n', 'agent: b\n'),
        });

        expect(await firstError(result)).toContain(
          `Cannot change sealed property 'agent' on skill "s"${HINT}`
        );
      }
    );

    it.each([
      ['description: "d" sealed: ["description"]', ''],
      ['allowedTools: ["Read", "Grep"] sealed: ["allowedTools"]', 'allowed-tools: Read, Grep\n'],
      ['license: "MIT" sealed: ["license"]', 'license: MIT\n'],
      ['agent: "a" sealed: ["agent"]', 'agent: a\n'],
    ])('should accept a file with the value of a layer which adds { %s }', async (fields, line) => {
      const { messages } = await resolveProject({
        'base.prs': META + skill('content: "c"'),
        'mid.prs': `${META}@use ./base\n${skill(fields)}`,
        'project.prs': `${META}@use ./mid\n`,
        'skills/s/SKILL.md': md('c', line),
      });

      expect(messages).toEqual([]);
    });

    it('should accept the same text with a param', async () => {
      const { messages, skill: merged } = await resolveProject({
        'project.prs':
          META + skill('description: "d" content: "hi {{p}}" params: { p: "a" } sealed: true'),
        'skills/s/SKILL.md': md('hi {{p}}', 'params:\n  p:\n    type: string\n'),
      });

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({ content: expect.objectContaining({ value: 'hi a' }) });
    });

    it('should keep a value which the sealing layer writes', async () => {
      const { messages } = await resolveProject({
        'base.prs': META + skill('description: "x" content: "c"'),
        'mid.prs': `${META}@use ./base\n${skill('description: "y" sealed: ["description"]')}`,
        'project.prs': `${META}@use ./mid\n`,
        'skills/s/SKILL.md': md('n'),
      });

      expect(messages).toEqual([]);
    });

    it.each(['sealed: true', 'sealed: ["description"]', 'description: "d" sealed: true'])(
      'should fill a required param of the file for { %s }',
      async (fields) => {
        const file = md('Hello {{p}}', 'params:\n  p:\n    type: string\n');
        const project = META + '@use ./lib/skills/base\n' + skill('params: { p: "y" }');
        const places: Record<string, string>[] = [
          { 'skills/s/SKILL.md': file },
          { 'lib/skills/s/SKILL.md': file },
          { 'skills/s/SKILL.md': file, 'lib/skills/s/SKILL.md': file },
        ];
        for (const files of places) {
          const { messages, skill: merged } = await resolveProject({
            'lib/skills/base.prs': META + skill(fields),
            'project.prs': project,
            ...files,
          });

          expect(messages).toEqual([]);
          expect(merged).toMatchObject({ content: expect.objectContaining({ value: 'Hello y' }) });
        }
      }
    );

    it.each(['Read, Grep', '"Read,Grep"', 'Read Grep', '[Read, Grep]'])(
      'should accept the same tools written as %s',
      async (tools) => {
        const { messages } = await resolveProject({
          'base.prs':
            META +
            skill('description: "d" content: "c" allowedTools: ["Read", "Grep"] sealed: true'),
          'project.prs': `${META}@use ./base\n`,
          'skills/s/SKILL.md': md('c', `allowed-tools: ${tools}\n`),
        });

        expect(messages).toEqual([]);
      }
    );

    it('should read a registry file which has the sealed content', async () => {
      const { messages, skill: merged } = await resolveProject({
        'base.prs': META + skill('description: "d" content: "c" sealed: ["content"]'),
        'project.prs': `${META}@use ./base\n`,
        '@skills/s/SKILL.md': md('c', 'allowed-tools: [Read]\n'),
        '@skills/s/extra.md': 'x',
      });

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({
        allowedTools: ['Read'],
        resources: [expect.objectContaining({ relativePath: 'extra.md' })],
      });
    });

    it('should let the project seal the content of its own file', async () => {
      const { messages, skill: merged } = await resolveProject({
        'base.prs': META + skill('description: "d" content: "c"'),
        'project.prs': `${META}@use ./base\n${skill('sealed: ["content"]')}`,
        'skills/s/SKILL.md': md('n'),
      });

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({ content: expect.objectContaining({ value: 'n' }) });
    });

    it.each(['sealed: true', 'content: "c" sealed: true'])(
      'should accept a library with its own file and { %s }, also with a same copy',
      async (fields) => {
        const file = md('n', 'user-invocable: true\nagent: a\n');
        const library = {
          'lib/skills/base.prs': META + skill(`description: "d" ${fields}`),
          'lib/skills/s/SKILL.md': file,
          'project.prs': `${META}@use ./lib/skills/base\n`,
        };

        for (const files of [library, { ...library, 'skills/s/SKILL.md': file }]) {
          const { messages, skill: merged } = await resolveProject(files);

          expect(messages).toEqual([]);
          expect(merged).toMatchObject({ content: expect.objectContaining({ value: 'n' }) });
        }
      }
    );

    it('should not read a registry file for sealed content', async () => {
      const { messages, skill: merged } = await resolveProject({
        'base.prs': META + skill('description: "d" content: "c" sealed: ["content"]'),
        'project.prs': `${META}@use ./base\n`,
        '@skills/s/SKILL.md': md('{{x}}', 'params:\n  x:\n    type: string\n'),
      });

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({ content: 'c' });
    });

    it('should tell that a skill keeps its content when the registry file is not read', async () => {
      await resolveProject({
        'base.prs': META + skill('description: "d" content: "c" sealed: true'),
        'project.prs': `${META}@use ./base\n`,
        '@skills/s/SKILL.md': md('n'),
      });
      const inline: string[] = [];
      const resolver = new Resolver({
        registryPath: root,
        projectRoot: root,
        localPath: root,
        referenceRoots: { base: [join(root, 'base.prs')] },
        skills: { onInlineSkill: (name) => inline.push(name) },
      });

      await resolver.resolve(join(root, 'project.prs'));

      // Both files have the skill
      expect(inline).toEqual(['s', 's']);
    });

    it('should skip a registry file which changes another sealed property', async () => {
      const { messages, skill: merged } = await resolveProject({
        'base.prs': META + skill('description: "d" content: "c" agent: "a" sealed: ["agent"]'),
        'project.prs': `${META}@use ./base\n`,
        '@skills/s/SKILL.md': md('n', 'agent: b\n'),
      });

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({ content: 'c', agent: 'a' });
    });

    describe('and an inline @use', () => {
      const phase =
        META + '@skills { p: { description: "p" content: "PHASE" allowedTools: ["Bash"] } }\n';
      const block = (fields: string): string => `@skills {\n  s: { ${fields} }\n  @use ./p\n}\n`;
      const TOOLS = `${tools}${HINT}sub/.promptscript/project.prs${END}`;
      const contentOf = (merged: unknown): string =>
        (merged as { content: { value: string } }).content.value;

      it.each([
        ['sealed: true', 'skills/s/SKILL.md', ''],
        ['sealed: ["content"]', 'skills/s/SKILL.md', ''],
        ['sealed: ["allowedTools"]', 'skills/s/SKILL.md', 'allowed-tools: [Read]\n'],
        [
          'allowedTools: ["Read"] sealed: ["allowedTools"]',
          'skills/s/SKILL.md',
          'allowed-tools: [Read]\n',
        ],
        ['description: "d" content: "n" sealed: true', 'skills/s/SKILL.md', ''],
        ['sealed: true', '@skills/s/SKILL.md', ''],
      ])('should add the phases to { %s } with %s', async (fields, path, extra) => {
        const { messages, skill: merged } = await resolveProject({
          'p.prs': phase,
          'project.prs': META + block(fields),
          [path]: md('n', extra),
        });

        expect(messages).toEqual([]);
        expect(contentOf(merged)).toMatch(/^n\n\n[^]*PHASE/);
      });

      it.each([
        ['content: "c" sealed: ["content"]', ''],
        ['allowedTools: ["Read"] sealed: ["allowedTools"]', ''],
        ['sealed: ["allowedTools"]', 'allowed-tools: [Bash]\n'],
        ['license: "MIT" sealed: ["license"]', 'license: ISC\n'],
      ])('should read a file which changes the own { %s }', async (fields, extra) => {
        const { messages, skill: merged } = await resolveProject({
          'p.prs': phase,
          'project.prs': META + block(`description: "d" ${fields}`),
          'skills/s/SKILL.md': md('n', extra),
        });

        expect(messages).toEqual([]);
        expect(contentOf(merged)).toMatch(/^n\n\n[^]*PHASE/);
      });

      it.each(['content: "c" sealed: ["content"]', 'sealed: ["content"]'])(
        'should report a file which changes the phases of an import with { %s }',
        async (fields) => {
          const result = resolveProject({
            'p.prs': phase,
            'base.prs': META + block(`description: "d" ${fields}`),
            'project.prs': `${META}@use ./base\n`,
            'skills/s/SKILL.md': md('n'),
          });

          expect(await firstError(result)).toContain(CONTENT + HINT);
        }
      );

      it('should add the phases to a library file which its own .prs file seals', async () => {
        const { messages, skill: merged } = await resolveProject({
          'lib/skills/p.prs': phase,
          'lib/skills/base.prs': META + block('sealed: true'),
          'lib/skills/s/SKILL.md': md('n'),
          'project.prs': `${META}@use ./lib/skills/base\n`,
        });

        expect(messages).toEqual([]);
        expect(contentOf(merged)).toMatch(/^n\n\n[^]*PHASE/);
      });

      it.each([
        ['Bash', 'allowed-tools: [Bash]\n', undefined],
        ['no tools', '', TOOLS],
        ['other tools', 'allowed-tools: [Read]\n', TOOLS],
      ])(
        'should compare the tools of a parent, which a phase above @inherit has too, with %s',
        async (_name, extra, expected) => {
          await resolveProject({
            'p.prs': phase,
            'project.prs': `${META}${block('content: "c"')}@inherit ./sub/.promptscript/project\n`,
            'sub/.promptscript/project.prs':
              META + skill('content: "c" allowedTools: ["Bash"] sealed: ["allowedTools"]'),
            'skills/s/SKILL.md': md('c', extra),
          }).then(
            ({ messages }) => expect(messages).toEqual(expected ? [expected] : []),
            (error: unknown) => expect((error as ResolveError).message).toBe(expected)
          );
        }
      );

      it('should report phases which change a sealed skill with the same file', async () => {
        const result = resolveProject({
          'p.prs': phase,
          'base.prs': META + skill('description: "d" content: "n" sealed: ["content"]'),
          'project.prs': `${META}@use ./base\n${block('')}`,
          'skills/s/SKILL.md': md('n'),
        });

        expect(await firstError(result)).toContain(CONTENT);
      });
    });

    it('should keep the sealed content when only the registry has a file', async () => {
      const { messages, skill: merged } = await resolveProject({
        'base.prs': meta('1.7.0') + skill('description: "d" content: "c" sealed: ["content"]'),
        'project.prs': `${meta('1.7.0')}@use ./base\n`,
        '@skills/s/SKILL.md': md('n'),
      });

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({ content: 'c' });
    });
  });

  it('should report a change in a file between the base and the project', async () => {
    const { messages } = await resolveProject({
      'base.prs': meta('1.7.0') + skill('description: "d" content: "c" sealed: ["content"]'),
      'mid.prs': `${meta('1.7.0')}@inherit ./base\n${skill('content: "n"')}`,
      'project.prs': `${meta('1.7.0')}@inherit ./mid\n`,
    });

    expect(messages).toEqual([CONTENT]);
  });

  it('should keep the seal for a later @extend', async () => {
    const { messages } = await resolveProject({
      'base.prs': meta('1.7.0') + skill('description: "d" content: "c" sealed: ["content"]'),
      'project.prs': `${meta('1.7.0')}@use ./base\n${skill('sealed: []')}@extend skills.s { content: "n" }\n`,
    });

    expect(messages).toEqual([expect.stringContaining("sealed property 'content'")]);
  });

  const LISTS = 'allowedTools: ["A", "A"]';
  it.each([
    ['a text block', 'content: "c"', 'content: """c"""'],
    ['a string', 'content: """c"""', 'content: "c"'],
    ['a list with duplicates', LISTS, LISTS],
  ])('should accept an equal value: %s', async (_name, base, local) => {
    const files = {
      'base.prs': meta('1.7.0') + skill(`description: "d" ${base} sealed: true`),
      'project.prs': `${meta('1.7.0')}@use ./base\n${skill(local)}`,
      'over.prs': `${meta('1.7.0')}@use ./base\n@override skills.s { { description: "d" ${local} sealed: true } }\n`,
    };

    const merged = await resolveProject(files);
    const replaced = await resolveProject({ ...files, 'project.prs': files['over.prs'] });

    expect(merged.messages).toEqual([]);
    expect(replaced.messages).toEqual([]);
  });

  it('should accept the text of a SKILL.md as a string', async () => {
    const { messages } = await resolveProject({
      'k/SKILL.md': '---\nname: s\ndescription: d\n---\nBody\n',
      'mid.prs': `${meta('1.7.0')}@use ./k\n${skill('sealed: ["content"]')}`,
      'project.prs': `${meta('1.7.0')}@use ./mid\n${skill('content: "Body"')}`,
    });

    expect(messages).toEqual([]);
  });

  it.each([
    ['["""content"""]', 'references: ["r.md"]', []],
    ['["""content"""]', 'content: "n"', [CONTENT]],
    ['"content"', 'content: "n"', [CONTENT]],
  ])('should read the names in sealed: %s and { %s }', async (sealed, local, expected) => {
    const { messages } = await resolveProject({
      'base.prs': meta('1.7.0') + skill(`description: "d" content: "c" sealed: ${sealed}`),
      'project.prs': `${meta('1.7.0')}@use ./base\n${skill(local)}`,
      'r.md': 'r',
    });

    expect(messages).toEqual(expected);
  });

  it.each([
    ['1.2.0', skill('content: "n"')],
    ['1.7.0', skill('content: "n"')],
    ['1.2.0', '@extend skills.s { content: "n" }\n'],
    ['1.7.0', '@extend skills.s.content { """n""" }\n'],
    ['1.7.0', '@override skills.s.content { "n" }\n'],
  ])('should report a change while sealed has no value: %s %s', async (syntax, change) => {
    const params = (name: string): string =>
      `@meta { id: "t" syntax: "${syntax}" params: { ${name}: string } }\n`;

    const resolved = resolveProject({
      'base.prs': params('p') + skill('description: "d" content: "c" sealed: ["{{p}}"]'),
      'mid.prs': `${params('q')}@inherit ./base(p: "{{q}}")\n${change}`,
      'project.prs': `${meta(syntax)}@inherit ./mid(q: "content")\n`,
    });

    expect((await resolved).messages).toEqual([
      expect.stringContaining("the name '{{q}}' in 'sealed' has no value yet"),
    ]);
  });

  describe('with an inline @use', () => {
    const TOOLS = 'Cannot change sealed property \'allowedTools\' on skill "s"';
    const SEALED_SKILL =
      '@skills { s: { description: "d" content: "c" allowedTools: ["a"] sealed: ["content", "allowedTools"] } }\n';
    const same = '@skills {\n  s: { description: "d" }\n  @use ./phase\n}\n';
    const other = '@skills {\n  t: { description: "t" content: "t" }\n  @use ./phase\n}\n';
    const only = '@skills {\n  @use ./phase\n}\n';
    const files = (syntax: string, project: string, base = SEALED_SKILL) => ({
      'phase.prs': `${meta(syntax)}@skills { phase: { description: "p" content: "p" allowedTools: ["b"] } }\n`,
      'base.prs': meta(syntax) + base,
      'project.prs': meta(syntax) + project,
    });

    it.each([
      ['1.2.0', `@inherit ./base\n${same}`],
      ['1.2.0', `${same}@inherit ./base\n`],
      ['1.7.0', `@inherit ./base\n${same}`],
      ['1.7.0', `@use ./base\n${same}`],
      ['1.2.0', '@inherit ./base\n@extend skills {\n  @use ./phase\n}\n'],
      ['1.7.0', '@inherit ./base\n@extend skills {\n  @use ./phase\n}\n'],
      ['1.2.0', '@inherit ./base\n@extend skills.s {\n  @use ./phase\n}\n'],
      ['1.7.0', '@inherit ./base\n@extend skills.s {\n  @use ./phase\n}\n'],
      [
        '1.7.0',
        `@use ./base\n@override skills {\n${SEALED_SKILL.slice(9, -2)}\n  @use ./phase\n}\n`,
      ],
    ])('should report phases in a sealed skill: %s %s', async (syntax, project) => {
      const { messages } = await resolveProject(files(syntax, project));

      expect(messages).toEqual([CONTENT, TOOLS]);
    });

    it('should report phases when the sealed skill comes after the block', async () => {
      const { messages } = await resolveProject(files('1.7.0', `${same}@inherit ./base\n`));

      expect(messages).toEqual(expect.arrayContaining([CONTENT, TOOLS]));
      expect(messages).toHaveLength(2);
    });

    it.each([
      ['1.2.0', `@inherit ./base\n${other}`],
      ['1.2.0', `@use ./base\n${other}`],
      ['1.2.0', `@use ./base\n${only}`],
      ['1.7.0', `@use ./base\n${other}`],
      ['1.7.0', `${other}@inherit ./base\n`],
    ])(
      'should keep a sealed skill which the block does not name: %s %s',
      async (syntax, project) => {
        const { messages, skill: merged } = await resolveProject(files(syntax, project));

        expect(messages).toEqual([]);
        expect(merged).toMatchObject({ content: 'c', allowedTools: ['a'] });
      }
    );

    it.each(['1.2.0', '1.7.0'])('should compose a skill in its own file: %s', async (syntax) => {
      const base =
        '@skills {\n  s: { description: "d" content: "c" sealed: true }\n  @use ./phase\n}\n';
      const { messages, skill: merged } = await resolveProject(
        files(syntax, '@inherit ./base\n@skills { t: { description: "t" content: "t" } }\n', base)
      );

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({ allowedTools: ['b'], sealed: true });
    });
  });
});
