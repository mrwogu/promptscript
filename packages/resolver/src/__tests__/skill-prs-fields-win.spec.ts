import { rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  blockBodyToContent,
  noopLogger,
  TEXT_PARTS,
  type CanonicalProgram,
  type Value,
} from '@promptscript/core';
import { parse } from 'yaml';
import { Resolver } from '../resolver.js';
import { useDiskProject } from './disk-project.js';

interface SkillResult {
  skill: Record<string, Value>;
  raw: string;
  frontmatter: Record<string, unknown>;
  warnings: string[];
}

interface Field {
  /** The field in a .prs file. */
  prs: string;
  /** What the frontmatter gets from it. */
  value: unknown;
  /** The same field in the frontmatter with the same value, written in another way when it can be. */
  equal: string;
  /** The field in the frontmatter with another value. */
  other: string;
}

const FIELDS: Record<string, Field> = {
  allowedTools: {
    prs: 'allowedTools: ["Read", "Bash(git log:*)"]',
    value: ['Read', 'Bash(git log:*)'],
    equal: "allowed-tools:\n  - 'Bash(git log:*)'\n  - Read",
    other: 'allowed-tools: Read Write',
  },
  userInvocable: {
    prs: 'userInvocable: false',
    value: false,
    equal: 'user-invocable: false',
    other: 'user-invocable: true',
  },
  disableModelInvocation: {
    prs: 'disableModelInvocation: true',
    value: true,
    equal: 'disable-model-invocation: true # manual only',
    other: 'disable-model-invocation: false',
  },
  argumentHint: {
    prs: 'argumentHint: "[file]"',
    value: '[file]',
    equal: "argument-hint: '[file]'",
    other: "argument-hint: '[path]'",
  },
  context: {
    prs: 'context: "fork"',
    value: 'fork',
    equal: 'context: fork',
    other: 'context: inherit',
  },
  agent: {
    prs: 'agent: "Explore"',
    value: 'Explore',
    equal: 'agent: "Explore"',
    other: 'agent: Plan',
  },
  license: {
    prs: 'license: "MIT"',
    value: 'MIT',
    equal: 'license: MIT',
    other: 'license: Apache-2.0',
  },
  compatibility: {
    prs: 'compatibility: "Needs git: 2.40"',
    value: 'Needs git: 2.40',
    equal: 'compatibility: >-\n  Needs\n  git: 2.40',
    other: 'compatibility: Needs git',
  },
  metadata: {
    prs: 'metadata: { owner: "core", tier: 2 }',
    value: { owner: 'core', tier: '2' },
    equal: "metadata: { tier: '2', owner: core }",
    other: 'metadata:\n  owner: web\n  team: ui',
  },
};

const YAML_KEYS: Record<string, string> = {
  allowedTools: 'allowed-tools',
  userInvocable: 'user-invocable',
  disableModelInvocation: 'disable-model-invocation',
  argumentHint: 'argument-hint',
};

/** The places of a field, each as the body of `project.prs` and an other file. */
const PLACES: [string, (field: string) => { project: string; other?: string }][] = [
  ['in @skills', (field) => ({ project: `@skills {\n  x: { ${field} }\n}` })],
  [
    'in an @extend',
    (field) => ({ project: `@skills { x: {} }\n@extend skills.x {\n  ${field}\n}` }),
  ],
  [
    'in an @extend of a skill which no file declares',
    (field) => ({ project: `@extend skills.x {\n  ${field}\n}` }),
  ],
  [
    'in an @override',
    (field) => ({ project: `@skills { x: {} }\n@override skills.x {\n  ${field}\n}` }),
  ],
  [
    'in an inherited file',
    (field) => ({ project: '@inherit ./other', other: `@skills {\n  x: { ${field} }\n}` }),
  ],
  [
    'in a file which is used',
    (field) => ({ project: '@use ./other', other: `@skills {\n  x: { ${field} }\n}` }),
  ],
];

describe('fields of a .prs file for a skill with a SKILL.md', () => {
  const project = useDiskProject();

  const skillFile = (frontmatter: string, body = 'Body.'): string =>
    `---\nname: x\ndescription: From the file\n${frontmatter}\n---\n\n${body}\n`;

  const skillOf = (ast: CanonicalProgram): Record<string, Value> => {
    const block = ast.blocks.find(({ name }) => name === 'skills');
    const content = block && blockBodyToContent(block.body);
    const skills = content?.type === 'ObjectContent' ? content.properties : {};
    return skills['x'] as Record<string, Value>;
  };

  it.each([
    ['claude, cursor', 0],
    ['[cursor, claude]', 0],
    ['claude', 1],
  ])('compares the targets of only-for: %s', async (list, count) => {
    await project.add('.promptscript/skills/x/SKILL.md', skillFile(`only-for: ${list}`));

    const { warnings } = await resolve(
      '@skills {\n  x: { onlyFor: ["claude", "cursor"] }\n}',
      '1.8.0'
    );

    expect(warnings).toHaveLength(count);
  });

  const resolve = async (source: string, syntax = '1.7.0'): Promise<SkillResult> => {
    const warnings: string[] = [];
    const { canonicalAst } = await project.resolve(source, syntax, {
      ...noopLogger,
      warn: (message) => warnings.push(message),
    });
    const skill = skillOf(canonicalAst);
    const raw = String(skill['__rawFrontmatter']);
    // The parser refuses a key which is there twice
    return { skill, raw, frontmatter: parse(raw) as Record<string, unknown>, warnings };
  };

  describe.each(Object.keys(FIELDS))('%s', (key) => {
    const { prs, value, equal, other } = FIELDS[key]!;
    const yamlKey = YAML_KEYS[key] ?? key;

    describe.each(PLACES)('%s', (_place, filesOf) => {
      const files = filesOf(prs);
      const write = async (frontmatter: string): Promise<string> => {
        if (files.other) {
          await project.add(
            '.promptscript/other.prs',
            `@meta { id: "o" syntax: "1.7.0" }\n${files.other}\n`
          );
        }
        return project.add('.promptscript/skills/x/SKILL.md', skillFile(frontmatter));
      };

      it('should win over another value, with one warning', async () => {
        const path = await write(`${other}\nversion: 1`);

        const { frontmatter, skill, warnings } = await resolve(files.project);

        expect(frontmatter).toEqual({
          name: 'x',
          description: 'From the file',
          [yamlKey]: value,
          version: 1,
        });
        expect(skill[key]).toBeDefined();
        expect(warnings).toHaveLength(1);
        const native = yamlKey === key ? '' : `${yamlKey} in `;
        const isInOther = files.other !== undefined;
        const prsFile = path.replace('skills/x/SKILL.md', isInOther ? 'other.prs' : 'project.prs');
        const line = files.project.includes('{ x: {} }') ? 4 : 3;
        expect(warnings[0]).toBe(
          `Skill 'x': ${key} in ${prsFile}:${line} ` +
            `${key === 'allowedTools' ? 'differ' : 'differs'} from ${native}${path}:4. ` +
            `Using the .prs ${key}. To use the one of SKILL.md, remove it from the .prs file.`
        );
      });

      it('should leave an equal value as it is written', async () => {
        await write(equal);

        const { raw, warnings } = await resolve(files.project);

        expect(raw).toBe(`name: x\ndescription: From the file\n${equal}`);
        expect(warnings).toEqual([]);
      });

      it('should be added when SKILL.md does not have it', async () => {
        await write('version: 1');

        const { frontmatter, warnings } = await resolve(files.project);

        expect(frontmatter).toEqual({
          name: 'x',
          description: 'From the file',
          version: 1,
          [yamlKey]: value,
        });
        expect(warnings).toEqual([]);
      });
    });

    it('should win with the first syntax versions too', async () => {
      await project.add('.promptscript/skills/x/SKILL.md', skillFile(other));

      const { frontmatter, warnings } = await resolve(`@skills { x: { ${prs} } }`, '1.2.0');

      expect(frontmatter[yamlKey]).toEqual(value);
      expect(warnings).toHaveLength(1);
    });
  });

  describe('special values', () => {
    const inSkills = (fields: string): string => `@skills {\n  x: { ${fields} }\n}`;

    describe.each([
      ['a local file', '.promptscript/skills/x/SKILL.md', ''],
      ['an imported file', '.promptscript/imp/x/SKILL.md', '@use ./imp/x/SKILL.md\n'],
    ])('a boolean which SKILL.md writes as a text, in %s', (_name, path, use) => {
      it.each([
        ['disableModelInvocation', true, 'disable-model-invocation: "true"'],
        ['disableModelInvocation', false, "disable-model-invocation: 'false'"],
        ['userInvocable', false, 'user-invocable: "false"'],
        ['userInvocable', false, 'user-invocable: |\n  false'],
      ])('should be a boolean: %s %s over %s', async (key, value, line) => {
        await project.add(path, skillFile(line));

        const { frontmatter, warnings } = await resolve(
          `${use}@extend skills.x { ${key}: ${value} }`
        );

        expect(frontmatter[YAML_KEYS[key]!]).toBe(value);
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain(`Using the .prs ${key}.`);
      });

      it('should stay when the .prs value is the text', async () => {
        await project.add(path, skillFile('user-invocable: false'));

        const { frontmatter } = await resolve(`${use}@extend skills.x { userInvocable: "false" }`);

        expect(frontmatter['user-invocable']).toBe(false);
      });
    });

    it.each([
      ['an empty list', 'allowedTools: []', 'allowed-tools: [Read]', { 'allowed-tools': [] }, 1],
      ['a blank tool', 'allowedTools: ["Bash", " "]', '', { 'allowed-tools': ['Bash'] }, 0],
      ['a blank text', 'license: " "', 'license: MIT', { license: 'MIT' }, 0],
      ['a model', 'model: "opus"', 'model: haiku', { model: 'opus' }, 1],
      // Only some targets have a model for a skill, and they map it
      ['a model which the file does not have', 'model: "opus"', '', {}, 0],
      [
        'an argument with the name of a field',
        'model: "T1"',
        'model: haiku\nparams: { model: { type: string } }',
        { model: 'haiku', params: { model: { type: 'string' } } },
        0,
      ],
      [
        'a text block',
        'compatibility: """Needs git"""',
        'compatibility: Needs jq',
        { compatibility: 'Needs git' },
        1,
      ],
      [
        'tools as a text',
        'allowedTools: ["Read"]',
        'allowed-tools: Read',
        { 'allowed-tools': 'Read' },
        0,
      ],
      ['a key in quotes', 'agent: "Plan"', '"agent": Explore', { agent: 'Plan' }, 1],
      ['no value in the file', 'agent: "Plan"', 'agent:', { agent: 'Plan' }, 1],
      [
        'the metadata as a whole',
        'metadata: { a: "1" }',
        'metadata: { a: "1", b: "2" }',
        { metadata: { a: '1' } },
        1,
      ],
    ])('should handle %s', async (_name, prs, frontmatter, expected, count) => {
      await project.add('.promptscript/skills/x/SKILL.md', skillFile(frontmatter));

      const result = await resolve(inSkills(prs));

      expect(result.frontmatter).toEqual({
        name: 'x',
        description: 'From the file',
        ...expected,
      });
      expect(result.warnings).toHaveLength(count);
    });

    it('should add a description which the file does not have', async () => {
      await project.add('.promptscript/skills/x/SKILL.md', '---\nname: x\n---\n\nBody.\n');

      const { frontmatter, warnings } = await resolve(inSkills('description: "From prs"'));

      expect(frontmatter).toEqual({ name: 'x', description: 'From prs' });
      expect(warnings).toEqual([]);
    });

    it('should write into frontmatter which is a flow mapping', async () => {
      await project.add(
        '.promptscript/skills/x/SKILL.md',
        '---\n{ name: x, description: From the file, allowed-tools: [Read] }\n---\n\nBody.\n'
      );

      const { frontmatter, warnings } = await resolve(
        inSkills('allowedTools: ["Bash"] agent: "Plan"')
      );

      expect(frontmatter).toEqual({
        name: 'x',
        description: 'From the file',
        'allowed-tools': ['Bash'],
        agent: 'Plan',
      });
      expect(warnings).toHaveLength(1);
    });

    it('should keep the fields of a skill whose file has no frontmatter', async () => {
      await project.add('.promptscript/skills/x/SKILL.md', 'Body.\n');

      const { skill } = await resolve(inSkills('description: "D" allowedTools: ["Bash"]'));

      expect(skill).toMatchObject({ description: 'D', allowedTools: ['Bash'] });
      expect(skill).not.toHaveProperty('__rawFrontmatter');
    });

    it('should fill the parameters of a parent', async () => {
      await project.add(
        '.promptscript/base.prs',
        '@meta { id: "b" syntax: "1.7.0" params: { tool: string } }\n' +
          `${inSkills('allowedTools: ["{{tool}}"] license: {{tool}}')}\n`
      );
      await project.add('.promptscript/skills/x/SKILL.md', skillFile('allowed-tools: Read'));

      const { frontmatter, warnings } = await resolve('@inherit ./base(tool: "Bash")');

      expect(frontmatter).toMatchObject({ 'allowed-tools': ['Bash'], license: 'Bash' });
      expect(warnings.at(-1)).toContain('Using the .prs allowedTools.');
    });
  });

  describe('several skill files', () => {
    // The names which only the import has are another warning
    const isFieldWarning = (message: string): boolean => message.includes('. Using the ');
    const IMPORTED =
      '---\nname: x\ndescription: From the file\nallowed-tools: [Glob]\n---\n\nImported.\n';
    const TOOLS = '@extend skills.x { allowedTools: ["Bash"] }';

    it.each([
      ['a SKILL.md', 'ext/x/SKILL.md', ''],
      [
        'a SKILL.md whose body is replaced',
        'ext/x/SKILL.md',
        '@extend skills.x { content: "Mine" }',
      ],
      ['a file with another name', 'ext/x.md', ''],
    ])('should win over the frontmatter of an import of %s', async (_name, file, more) => {
      const path = await project.add(`.promptscript/${file}`, IMPORTED);

      const { frontmatter, warnings } = await resolve(`@use ./${file}\n${TOOLS}\n${more}`);

      expect(frontmatter).toMatchObject({ 'allowed-tools': ['Bash'] });
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain(`project.prs:3 differ from allowed-tools in ${path}:4.`);
    });

    it('should not take the value of an import over the one of a local file', async () => {
      await project.add('.promptscript/ext/x/SKILL.md', IMPORTED);
      await project.add('.promptscript/skills/x/SKILL.md', skillFile('allowed-tools: [Read]'));

      const { frontmatter, warnings } = await resolve('@use ./ext/x/SKILL.md');

      expect(frontmatter).toMatchObject({ 'allowed-tools': ['Read'] });
      expect(warnings.filter(isFieldWarning)).toEqual([]);
    });

    it('should win over the local file and the import together', async () => {
      await project.add('.promptscript/ext/x/SKILL.md', IMPORTED);
      await project.add('.promptscript/skills/x/SKILL.md', skillFile('allowed-tools: [Read]'));

      const { skill, frontmatter, warnings } = await resolve(`@use ./ext/x/SKILL.md\n${TOOLS}`);

      expect(skill['allowedTools']).toEqual(['Bash']);
      expect(frontmatter).toMatchObject({ 'allowed-tools': ['Bash'] });
      const replaced = warnings.filter(isFieldWarning);
      expect(replaced).toHaveLength(1);
      expect(replaced[0]).toMatch(/\/skills\/x\/SKILL\.md:4\. Using the \.prs allowedTools\./);
    });

    describe('the flags of an import which make a skill less open', () => {
      const CLOSED = 'disable-model-invocation: true\nuser-invocable: false';
      const OPEN = 'disable-model-invocation: false\nuser-invocable: true';
      const both = (manual: boolean, user: boolean): Record<string, boolean> => ({
        'disable-model-invocation': manual,
        'user-invocable': user,
      });

      it.each([
        [
          'stay when the local file does not name them',
          CLOSED,
          'version: 1',
          '',
          both(true, false),
        ],
        ['give way to the local file', CLOSED, OPEN, '', both(false, true)],
        ['stay one by one', CLOSED, 'user-invocable: true', '', both(true, true)],
        [
          'give way to a .prs file',
          CLOSED,
          'version: 1',
          '@extend skills.x { disableModelInvocation: false userInvocable: true }',
          both(false, true),
        ],
      ])('should %s', async (_name, imported, own, more, expected) => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile(imported));
        await project.add('.promptscript/skills/x/SKILL.md', skillFile(own));

        const { frontmatter, warnings } = await resolve(`@use ./ext/x/SKILL.md\n${more}`);

        expect(frontmatter).toMatchObject(expected);
        expect(warnings).toEqual([]);
      });

      it.each(['', ' ""', ' ~'])('should stay when the local value is empty:%s', async (empty) => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile(CLOSED));
        const path = await project.add(
          '.promptscript/skills/x/SKILL.md',
          skillFile(`user-invocable:${empty}`)
        );

        const { frontmatter, warnings } = await resolve('@use ./ext/x/SKILL.md');

        expect(frontmatter).toMatchObject(both(true, false));
        expect(warnings).toEqual([
          `Skill 'x': user-invocable in ${path}:4 has no value. ` +
            'Using user-invocable: false from the imported skill.',
        ]);
      });

      it('should give way to a .prs file when the local value is empty', async () => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile(CLOSED));
        await project.add('.promptscript/skills/x/SKILL.md', skillFile('user-invocable:'));

        const { frontmatter, warnings } = await resolve(
          '@use ./ext/x/SKILL.md\n@extend skills.x { userInvocable: true }'
        );

        expect(frontmatter).toMatchObject(both(true, true));
        expect(warnings.join()).not.toContain('has no value');
      });

      it('should stay for a local file without frontmatter', async () => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile(CLOSED));
        await project.add('.promptscript/skills/x/SKILL.md', 'Mine.\n');

        const { frontmatter } = await resolve('@use ./ext/x/SKILL.md');

        expect(frontmatter).toMatchObject(both(true, false));
      });

      it('should stay for a skill with a phase', async () => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile(CLOSED));
        await project.add('.promptscript/skills/x/SKILL.md', skillFile('version: 1'));
        await project.add(
          '.promptscript/phase.prs',
          '@meta { id: "phase" syntax: "1.7.0" }\n' +
            '@skills { phase: { description: "P" content: "P." } }\n'
        );

        const { frontmatter } = await resolve(
          '@use ./ext/x/SKILL.md\n@extend skills.x {\n  @use ./phase\n}'
        );

        expect(frontmatter).toMatchObject(both(true, false));
      });

      it('should not stay when they open the skill', async () => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile(OPEN));
        await project.add('.promptscript/skills/x/SKILL.md', skillFile('version: 1'));

        const { frontmatter } = await resolve('@use ./ext/x/SKILL.md');

        expect(frontmatter).toEqual({ name: 'x', description: 'From the file', version: 1 });
      });

      it('should stay for an import of an inherited file', async () => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile(CLOSED));
        await project.add('.promptscript/skills/x/SKILL.md', skillFile('user-invocable:'));
        await project.add(
          '.promptscript/base.prs',
          '@meta { id: "b" syntax: "1.7.0" }\n@use ./ext/x/SKILL.md\n'
        );

        const { frontmatter, warnings } = await resolve('@inherit ./base');

        expect(frontmatter).toMatchObject(both(true, false));
        expect(warnings).toHaveLength(1);
      });

      it.each<[string, string, string, boolean]>([
        ["user-invocable: 'false'", 'user-invocable', '"false"', false],
        ['user-invocable: "false"', 'user-invocable', '"false"', false],
        ['user-invocable: "FALSE"', 'user-invocable', '"FALSE"', false],
        ["disable-model-invocation: 'true'", 'disable-model-invocation', '"true"', true],
        ['disable-model-invocation: "true"', 'disable-model-invocation', '"true"', true],
        ['disable-model-invocation: |\n  true', 'disable-model-invocation', '"true\\n"', true],
      ])(
        'should warn and not keep a quoted imported flag: %s',
        async (imported, key, shown, boolValue) => {
          await project.add('.promptscript/ext/x/SKILL.md', skillFile(imported));
          const path = await project.add(
            '.promptscript/skills/x/SKILL.md',
            skillFile('version: 1')
          );

          const { frontmatter, warnings } = await resolve('@use ./ext/x/SKILL.md');

          expect(frontmatter).not.toHaveProperty(key);
          expect(warnings).toEqual([
            `Skill 'x': ${key} in the imported skill is a string (${shown}), not a boolean, ` +
              `so it was not kept. Write ${key}: ${boolValue} in ${path} to keep it.`,
          ]);
        }
      );

      it('should warn when a quoted flag came from a filled parameter', async () => {
        await project.add(
          'lib/.promptscript/ext/x/SKILL.md',
          skillFile(
            'params:\n  open:\n    type: string\n    default: "false"\nuser-invocable: "{{open}}"'
          )
        );
        await project.add(
          'lib/.promptscript/base.prs',
          '@meta { id: "b" syntax: "1.7.0" }\n@use ./ext/x/SKILL.md\n'
        );
        const path = await project.add('.promptscript/skills/x/SKILL.md', skillFile('version: 1'));

        const { frontmatter, warnings } = await resolve('@inherit ../lib/.promptscript/base');

        expect(frontmatter).not.toHaveProperty('user-invocable');
        expect(warnings).toEqual([
          'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
            `so it was not kept. Write user-invocable: false in ${path} to keep it.`,
        ]);
      });

      it('should warn when the local flag is empty and the imported one is quoted', async () => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile("user-invocable: 'false'"));
        const path = await project.add(
          '.promptscript/skills/x/SKILL.md',
          skillFile('user-invocable:')
        );

        const { frontmatter, warnings } = await resolve('@use ./ext/x/SKILL.md');

        expect(frontmatter['user-invocable']).toBeNull();
        expect(warnings).toEqual([
          'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
            `so it was not kept. Write user-invocable: false in ${path} to keep it.`,
        ]);
      });

      it.each([
        ['the local file sets a boolean', 'user-invocable: true', ''],
        ['the local file sets a quoted string', "user-invocable: 'true'", ''],
        ['a .prs file sets the flag', 'version: 1', '@extend skills.x { userInvocable: true }'],
      ])('should not warn about a quoted imported flag when %s', async (_name, own, more) => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile("user-invocable: 'false'"));
        await project.add('.promptscript/skills/x/SKILL.md', skillFile(own));

        const { warnings } = await resolve(`@use ./ext/x/SKILL.md\n${more}`);

        expect(warnings).toEqual([]);
      });

      it('should not warn when an imported quoted flag opens the skill', async () => {
        await project.add(
          '.promptscript/ext/x/SKILL.md',
          skillFile("disable-model-invocation: 'false'\nuser-invocable: 'true'")
        );
        await project.add('.promptscript/skills/x/SKILL.md', skillFile('version: 1'));

        const { frontmatter, warnings } = await resolve('@use ./ext/x/SKILL.md');

        expect(frontmatter).toEqual({ name: 'x', description: 'From the file', version: 1 });
        expect(warnings).toEqual([]);
      });

      it('should keep a quoted opening flag in the local file over a boolean import', async () => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile('user-invocable: false'));
        await project.add('.promptscript/skills/x/SKILL.md', skillFile("user-invocable: 'true'"));

        const { frontmatter, warnings } = await resolve('@use ./ext/x/SKILL.md');

        expect(frontmatter['user-invocable']).toBe('true');
        expect(warnings).toEqual([]);
      });

      it('should warn for a direct @use when a quoted flag comes from a default parameter', async () => {
        await project.add(
          '.promptscript/ext/x/SKILL.md',
          skillFile(
            'params:\n  open:\n    type: string\n    default: "false"\nuser-invocable: "{{open}}"'
          )
        );
        const path = await project.add('.promptscript/skills/x/SKILL.md', skillFile('version: 1'));

        const { frontmatter, warnings } = await resolve('@use ./ext/x/SKILL.md');

        expect(frontmatter).not.toHaveProperty('user-invocable');
        expect(warnings).toEqual([
          'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
            `so it was not kept. Write user-invocable: false in ${path} to keep it.`,
        ]);
      });

      it.each<[string, string, string, boolean]>([
        ['@extend', '@extend skills.x { open: "false" }', 'true', true],
        ['@extend with params', '@extend skills.x { params: { open: "false" } }', 'true', true],
        ['@skills', '@skills { x: { open: "false" } }', 'true', true],
        ['@skills with params', '@skills { x: { params: { open: "false" } } }', 'true', true],
        ['@extend opening arg', '@extend skills.x { open: "true" }', 'false', false],
        [
          '@extend with params opening arg',
          '@extend skills.x { params: { open: "true" } }',
          'false',
          false,
        ],
        ['@skills opening arg', '@skills { x: { open: "true" } }', 'false', false],
        [
          '@skills with params opening arg',
          '@skills { x: { params: { open: "true" } } }',
          'false',
          false,
        ],
      ])(
        'should use the passed parameter argument over the default (%s)',
        async (_name, override, defaultValue, shouldWarn) => {
          await project.add(
            '.promptscript/ext/x/SKILL.md',
            skillFile(
              `params:\n  open:\n    type: string\n    default: "${defaultValue}"\nuser-invocable: "{{open}}"`
            )
          );
          const path = await project.add(
            '.promptscript/skills/x/SKILL.md',
            skillFile('version: 1')
          );

          const { frontmatter, warnings } = await resolve(`@use ./ext/x/SKILL.md\n${override}`);

          expect(frontmatter).not.toHaveProperty('user-invocable');
          expect(warnings).toEqual(
            shouldWarn
              ? [
                  'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
                    `so it was not kept. Write user-invocable: false in ${path} to keep it.`,
                ]
              : []
          );
        }
      );

      it('should use the passed parameter argument for disable-model-invocation', async () => {
        await project.add(
          '.promptscript/ext/x/SKILL.md',
          skillFile(
            'params:\n  closed:\n    type: string\n    default: "false"\ndisable-model-invocation: "{{closed}}"'
          )
        );
        const path = await project.add('.promptscript/skills/x/SKILL.md', skillFile('version: 1'));

        const { frontmatter, warnings } = await resolve(
          '@use ./ext/x/SKILL.md\n@extend skills.x { closed: "true" }'
        );

        expect(frontmatter).not.toHaveProperty('disable-model-invocation');
        expect(warnings).toEqual([
          'Skill \'x\': disable-model-invocation in the imported skill is a string ("true"), not a boolean, ' +
            `so it was not kept. Write disable-model-invocation: true in ${path} to keep it.`,
        ]);
      });

      it.each<[string, string, boolean]>([
        ['true', 'false', true],
        ['false', 'true', false],
      ])(
        'should evaluate an inherited skill flag template against the final argument (default %s, arg %s)',
        async (defaultValue, argValue, shouldWarn) => {
          await project.add(
            'lib/.promptscript/ext/x/SKILL.md',
            skillFile(
              `params:\n  open:\n    type: string\n    default: "${defaultValue}"\nuser-invocable: "{{open}}"`
            )
          );
          await project.add(
            'lib/.promptscript/base.prs',
            '@meta { id: "b" syntax: "1.7.0" }\n@use ./ext/x/SKILL.md\n'
          );
          const path = await project.add(
            '.promptscript/skills/x/SKILL.md',
            skillFile('version: 1')
          );

          const { frontmatter, warnings } = await resolve(
            `@inherit ../lib/.promptscript/base\n@extend skills.x { open: "${argValue}" }`
          );

          expect(frontmatter).not.toHaveProperty('user-invocable');
          expect(warnings).toEqual(
            shouldWarn
              ? [
                  'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
                    `so it was not kept. Write user-invocable: false in ${path} to keep it.`,
                ]
              : []
          );
        }
      );

      it.each<[string, boolean]>([
        ['', true],
        ['true', false],
      ])(
        'should check a local flag placeholder after parameter substitution (default %j)',
        async (defaultValue, shouldWarn) => {
          await project.add('.promptscript/ext/x/SKILL.md', skillFile("user-invocable: 'false'"));
          const path = await project.add(
            '.promptscript/skills/x/SKILL.md',
            skillFile(
              `params:\n  own:\n    type: string\n    default: ${JSON.stringify(defaultValue)}\nuser-invocable: "{{own}}"`
            )
          );

          const { frontmatter, warnings } = await resolve('@use ./ext/x/SKILL.md');

          expect(frontmatter['user-invocable']).toBe(defaultValue);
          expect(warnings).toEqual(
            shouldWarn
              ? [
                  'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
                    `so it was not kept. Write user-invocable: false in ${path} to keep it.`,
                ]
              : []
          );
        }
      );

      it('should discard superseded deferred warnings when an intermediate file sets the flag', async () => {
        await project.add(
          'libA/.promptscript/ext/x/SKILL.md',
          skillFile("user-invocable: 'false'")
        );
        await project.add('libA/.promptscript/skills/x/SKILL.md', skillFile('version: 1'));
        await project.add(
          'libA/.promptscript/base.prs',
          '@meta { id: "a" syntax: "1.7.0" }\n@use ./ext/x/SKILL.md\n'
        );
        await project.add(
          'libB/.promptscript/skills/x/SKILL.md',
          skillFile("user-invocable: 'false'")
        );
        await project.add(
          'libB/.promptscript/base.prs',
          '@meta { id: "b" syntax: "1.7.0" }\n@inherit ../../libA/.promptscript/base\n'
        );
        const entryLocal = await project.add(
          '.promptscript/skills/x/SKILL.md',
          skillFile('version: 1')
        );

        const { frontmatter, warnings } = await resolve('@inherit ../libB/.promptscript/base');

        expect(frontmatter).not.toHaveProperty('user-invocable');
        expect(warnings).toEqual([
          'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
            `so it was not kept. Write user-invocable: false in ${entryLocal} to keep it.`,
        ]);
      });

      it('should preserve deferred warnings when an intermediate file leaves the flag empty', async () => {
        await project.add(
          'libA/.promptscript/ext/x/SKILL.md',
          skillFile("user-invocable: 'false'")
        );
        const libALocal = await project.add(
          'libA/.promptscript/skills/x/SKILL.md',
          skillFile('version: 1')
        );
        await project.add(
          'libA/.promptscript/base.prs',
          '@meta { id: "a" syntax: "1.7.0" }\n@use ./ext/x/SKILL.md\n'
        );
        await project.add('libB/.promptscript/skills/x/SKILL.md', skillFile('user-invocable:'));
        await project.add(
          'libB/.promptscript/base.prs',
          '@meta { id: "b" syntax: "1.7.0" }\n@inherit ../../libA/.promptscript/base\n'
        );
        await project.add('.promptscript/skills/x/SKILL.md', skillFile('version: 1'));

        const { frontmatter, warnings } = await resolve('@inherit ../libB/.promptscript/base');

        expect(frontmatter).not.toHaveProperty('user-invocable');
        expect(warnings).toEqual([
          'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
            `so it was not kept. Write user-invocable: false in ${libALocal} to keep it.`,
        ]);
      });

      it.each<[string, string, boolean | undefined]>([
        ['omits the flag', 'version: 1', undefined],
        ['sets the flag', 'user-invocable: true', true],
      ])(
        'should preserve non-string metadata handling when rereading a quoted flag and the local file %s',
        async (_name, own, expectedFlag) => {
          const importedPath = await project.add(
            '.promptscript/ext/x/SKILL.md',
            skillFile("user-invocable: 'false'\nmetadata:\n  version: 1")
          );
          const path = await project.add('.promptscript/skills/x/SKILL.md', skillFile(own));

          const { frontmatter, warnings } = await resolve('@use ./ext/x/SKILL.md');

          expect(frontmatter['user-invocable']).toBe(expectedFlag);
          expect(warnings).toEqual([
            `${importedPath}:6: metadata value "version" is not a string, so PromptScript does not read it.`,
            ...(expectedFlag === undefined
              ? [
                  'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
                    `so it was not kept. Write user-invocable: false in ${path} to keep it.`,
                ]
              : []),
          ]);
        }
      );

      it('should still warn when the imported file is gone since an earlier resolve', async () => {
        const imported = await project.add(
          'lib/.promptscript/ext/x/SKILL.md',
          skillFile("user-invocable: 'false'")
        );
        await project.add(
          'lib/.promptscript/base.prs',
          '@meta { id: "b" syntax: "1.7.0" }\n@use ./ext/x/SKILL.md\n'
        );
        const path = await project.add('.promptscript/skills/x/SKILL.md', skillFile('version: 1'));
        const source = '@meta { id: "p" syntax: "1.7.0" }\n@inherit ../lib/.promptscript/base\n';
        const first = await project.add('.promptscript/project.prs', source);
        const second = await project.add('.promptscript/other.prs', source);
        const warnings: string[] = [];
        // One resolver keeps the library in its cache between the two files
        const resolver = new Resolver({
          registryPath: join(dirname(first), 'registry'),
          localPath: dirname(first),
          projectRoot: dirname(dirname(first)),
          logger: { ...noopLogger, warn: (message) => warnings.push(message) },
        });
        const expected = [
          'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
            `so it was not kept. Write user-invocable: false in ${path} to keep it.`,
        ];

        expect((await resolver.resolve(first)).errors).toEqual([]);
        expect(warnings).toEqual(expected);
        await rm(imported);
        warnings.length = 0;

        expect((await resolver.resolve(second)).errors).toEqual([]);
        expect(warnings).toEqual(expected);
      });

      it('should warn on the refill path when a child only replaces the body', async () => {
        await project.add('lib/.promptscript/ext/x/SKILL.md', skillFile("user-invocable: 'false'"));
        const libLocal = await project.add(
          'lib/.promptscript/skills/x/SKILL.md',
          skillFile('version: 1')
        );
        await project.add(
          'lib/.promptscript/base.prs',
          '@meta { id: "b" syntax: "1.7.0" }\n@use ./ext/x/SKILL.md\n'
        );

        const { frontmatter, warnings } = await resolve(
          '@inherit ../lib/.promptscript/base\n@extend skills.x { content: "Own." }'
        );

        expect(frontmatter).not.toHaveProperty('user-invocable');
        expect(warnings).toEqual([
          'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
            `so it was not kept. Write user-invocable: false in ${libLocal} to keep it.`,
        ]);
      });

      it('should suppress the refill warning when a child sets the flag in .prs', async () => {
        await project.add('lib/.promptscript/ext/x/SKILL.md', skillFile("user-invocable: 'false'"));
        await project.add('lib/.promptscript/skills/x/SKILL.md', skillFile('version: 1'));
        await project.add(
          'lib/.promptscript/base.prs',
          '@meta { id: "b" syntax: "1.7.0" }\n@use ./ext/x/SKILL.md\n'
        );

        const { frontmatter, warnings } = await resolve(
          '@inherit ../lib/.promptscript/base\n' +
            '@extend skills.x { content: "Own." userInvocable: true }'
        );

        expect(frontmatter['user-invocable']).toBe(true);
        expect(warnings).toEqual([]);
      });

      it.each<[string, boolean | string]>([
        ['user-invocable: false', false],
        ['user-invocable: true', true],
        ["user-invocable: 'true'", 'true'],
      ])(
        'should suppress a deferred warning when a child SKILL.md sets %s',
        async (line, expected) => {
          await project.add(
            'lib/.promptscript/ext/x/SKILL.md',
            skillFile("user-invocable: 'false'")
          );
          await project.add('lib/.promptscript/skills/x/SKILL.md', skillFile('version: 1'));
          await project.add(
            'lib/.promptscript/base.prs',
            '@meta { id: "b" syntax: "1.7.0" }\n@use ./ext/x/SKILL.md\n'
          );
          await project.add('.promptscript/skills/x/SKILL.md', skillFile(line));

          const { frontmatter, warnings } = await resolve('@inherit ../lib/.promptscript/base');

          expect(frontmatter['user-invocable']).toBe(expected);
          expect(warnings).toEqual([]);
        }
      );

      it('should still warn when the local skill has a parameter named userInvocable', async () => {
        await project.add('.promptscript/ext/x/SKILL.md', skillFile("user-invocable: 'false'"));
        const path = await project.add(
          '.promptscript/skills/x/SKILL.md',
          skillFile('params:\n  userInvocable:\n    type: string\n    default: "no"\nversion: 1')
        );

        const { frontmatter, warnings } = await resolve(
          '@use ./ext/x/SKILL.md\n@extend skills.x { userInvocable: "yes" }'
        );

        expect(frontmatter).not.toHaveProperty('user-invocable');
        expect(warnings).toEqual([
          'Skill \'x\': user-invocable in the imported skill is a string ("false"), not a boolean, ' +
            `so it was not kept. Write user-invocable: false in ${path} to keep it.`,
        ]);
      });
    });

    it('should use the last of several .prs files', async () => {
      await project.add(
        '.promptscript/base.prs',
        '@meta { id: "b" syntax: "1.7.0" }\n@skills { x: { agent: "Plan" license: "MIT" } }\n'
      );
      await project.add('.promptscript/skills/x/SKILL.md', skillFile('agent: Explore'));

      const { frontmatter, warnings } = await resolve(
        '@inherit ./base\n@extend skills.x { agent: "Review" }'
      );

      expect(frontmatter).toMatchObject({ agent: 'Review', license: 'MIT' });
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('project.prs:3 differs from');
    });

    describe('a value of a .prs file next to the one of an import', () => {
      const EXT =
        '---\nname: x\ndescription: From the file\nallowed-tools: [Bash]\nmetadata: { imp: "1" }\n---\n\nImported.\n';
      const EMPTY = EXT.replace('[Bash]', '[]').replace('{ imp: "1" }', '{}');
      const MINE = 'allowedTools: ["Grep"] metadata: { prs: "1" }';
      const PHASE = '@extend skills.x {\n  @use ./phase\n}';

      const compose = async (
        source: string,
        ext: string,
        local: string | undefined
      ): Promise<SkillResult> => {
        await project.add('.promptscript/ext/s.md', ext);
        await project.add(
          '.promptscript/base.prs',
          '@meta { id: "b" syntax: "1.7.0" }\n@use ./ext/s.md\n'
        );
        await project.add(
          '.promptscript/phase.prs',
          '@meta { id: "f" syntax: "1.7.0" }\n' +
            '@skills { phase: { description: "P" content: "P." allowedTools: ["P"] } }\n'
        );
        if (local) await project.add('.promptscript/skills/x/SKILL.md', skillFile(local));
        return resolve(source);
      };
      const LOCAL = 'allowed-tools: [Read]\nmetadata: { loc: "1" }';

      const written = { tools: ['Grep'], metadata: { loc: '1', prs: '1' }, count: 2 };
      const added = { ...written, tools: ['Read', 'Grep'] };
      const native = { tools: ['Read'], metadata: { loc: '1' }, count: 0 };
      describe.each([
        ['values', EXT],
        ['empty values', EMPTY],
      ])('with %s in the import', (_kind, ext) => {
        it.each([
          ['@use and @skills', `@use ./ext/s.md\n@skills { x: { ${MINE} } }`, added],
          ['@use and @extend', `@use ./ext/s.md\n@extend skills.x { ${MINE} }`, written],
          ['@inherit and @skills', `@inherit ./base\n@skills { x: { ${MINE} } }`, added],
          ['@inherit and @extend', `@inherit ./base\n@extend skills.x { ${MINE} }`, written],
          ['the import alone', '@use ./ext/s.md', native],
          ['the import of a parent', '@inherit ./base', native],
          [
            'the import and a phase',
            `@use ./ext/s.md\n${PHASE}`,
            { ...native, tools: ['Read', 'P'] },
          ],
          [
            'tools of a .prs file and a phase',
            `@use ./ext/s.md\n@extend skills.x { allowedTools: ["Grep"] }\n${PHASE}`,
            { ...native, tools: ['Grep', 'P'], count: 1 },
          ],
          [
            'merged tools and a phase',
            '@use ./ext/s.md\n@skills {\n  x: { allowedTools: ["Grep"] }\n  @use ./phase\n}',
            { ...native, tools: ['Read', 'Grep', 'P'], count: 1 },
          ],
        ])('should be used with a local file: %s', async (_name, source, expected) => {
          const { skill, frontmatter, warnings } = await compose(source, ext, LOCAL);

          expect(frontmatter['allowed-tools']).toEqual(expected.tools);
          expect(frontmatter['metadata']).toEqual(expected.metadata);
          // Some targets write the fields of the skill
          expect(skill['allowedTools']).toEqual(expected.tools);
          expect(skill['metadata']).toEqual(expected.metadata);
          expect(warnings.filter(isFieldWarning)).toHaveLength(expected.count);
        });
      });

      it('should be merged with the import when there is no local file', async () => {
        const { skill, frontmatter } = await compose(
          `@use ./ext/s.md\n@skills { x: { ${MINE} } }`,
          EXT,
          undefined
        );

        expect(frontmatter).toMatchObject({
          'allowed-tools': ['Bash', 'Grep'],
          metadata: { imp: '1', prs: '1' },
        });
        expect(skill['allowedTools']).toEqual(['Bash', 'Grep']);
      });

      it('should not add a field which only the import has', async () => {
        const { skill, frontmatter } = await compose('@use ./ext/s.md', EXT, 'version: 1');

        expect(frontmatter).toEqual({ name: 'x', description: 'From the file', version: 1 });
        expect(skill).not.toHaveProperty('allowedTools');
        expect(skill).not.toHaveProperty('metadata');
      });
    });

    it.each(['SKILL.md', 's.md'])(
      'should use the contract of the local file and not the one of an import: %s',
      async (name) => {
        const contract = (text: string): string =>
          `inputs: { a: { type: string, description: ${text} }, b: { type: string, description: ${text} } }`;
        await project.add(`.promptscript/ext/${name}`, skillFile(contract('Imported')));
        await project.add('.promptscript/skills/x/SKILL.md', skillFile(contract('Local')));

        const { frontmatter, warnings } = await resolve(`@use ./ext/${name}`);

        expect(frontmatter).toMatchObject({ inputs: { a: { description: 'Local' } } });
        expect(warnings).toEqual([]);
      }
    );

    describe('one warning for a field', () => {
      const BASE = '@meta { id: "b" syntax: "1.7.0" }\n@skills { x: { agent: "Plan" } }\n';
      const own = (agent: string): string =>
        `@inherit ./base\n@extend skills.x { agent: "${agent}" }`;

      it.each([
        ['a value in both files', own('Review'), ['project.prs:3']],
        ['a value of the parent', '@inherit ./base', ['base.prs:2']],
        ['a value of the project which is equal to the file', own('Explore'), []],
        ['two imports of one file', '@use ./one\n@use ./two', ['base.prs:2']],
      ])('should be about the value which is used: %s', async (_name, source, expected) => {
        await project.add('.promptscript/base.prs', BASE);
        for (const name of ['one', 'two']) {
          await project.add(
            `.promptscript/${name}.prs`,
            `@meta { id: "${name}" syntax: "1.7.0" }\n@use ./base\n`
          );
        }
        await project.add('.promptscript/skills/x/SKILL.md', skillFile('agent: Explore'));

        const { warnings } = await resolve(source);

        const places = warnings.map((text) => text.split(' differs from ')[0]!.split('/').at(-1));
        expect(places).toEqual(expected);
      });

      it('should name no file when several parents write the value', async () => {
        const parent = (id: string, source: string): Promise<string> =>
          project.add(
            `.promptscript/${id}.prs`,
            `@meta { id: "${id}" syntax: "1.7.0" }\n${source}\n`
          );
        await parent('root', '@skills { x: { metadata: { owner: "core" } } }');
        await parent('base', '@inherit ./root\n@extend skills.x { metadata: { team: "a" } }');
        const local = await project.add(
          '.promptscript/skills/x/SKILL.md',
          skillFile('metadata: { owner: web, team: ui }')
        );

        const { warnings } = await resolve('@inherit ./base');

        expect(warnings).toEqual([
          expect.stringContaining(`metadata in the .prs file differs from ${local}:4.`),
        ]);
      });

      it('should be kept for an imported skill whose body is replaced in a parent', async () => {
        const path = await project.add('.promptscript/ext/x/SKILL.md', IMPORTED);
        await project.add(
          '.promptscript/base.prs',
          '@meta { id: "b" syntax: "1.7.0" }\n@use ./ext/x/SKILL.md\n' +
            '@extend skills.x { content: "Mine" allowedTools: ["Bash"] }\n'
        );

        const parent = await resolve('@inherit ./base');
        const equal = await resolve('@inherit ./base\n@extend skills.x { allowedTools: ["Glob"] }');

        expect(parent.frontmatter).toMatchObject({ 'allowed-tools': ['Bash'] });
        expect(parent.warnings).toHaveLength(1);
        expect(parent.warnings[0]).toContain(`base.prs:3 differ from allowed-tools in ${path}:4.`);
        expect(equal.frontmatter).toMatchObject({ 'allowed-tools': ['Glob'] });
        expect(equal.warnings).toEqual([]);
      });
    });
  });

  it('should keep a sealed value over the local file', async () => {
    await project.add(
      '.promptscript/base.prs',
      '@meta { id: "b" syntax: "1.7.0" }\n' +
        '@skills { x: { allowedTools: ["Read"] sealed: ["allowedTools"] } }\n'
    );
    await project.add('.promptscript/skills/x/SKILL.md', skillFile('allowed-tools: [Bash]'));

    const { frontmatter, warnings } = await resolve('@inherit ./base');

    expect(frontmatter).toMatchObject({ 'allowed-tools': ['Read'] });
    expect(warnings).toHaveLength(1);
    await expect(
      resolve('@inherit ./base\n@extend skills.x { allowedTools: ["Bash"] }')
    ).rejects.toThrow("sealed property 'allowedTools'");
  });

  it('should write the fields of a skill with phases', async () => {
    await project.add(
      '.promptscript/phase.prs',
      '@meta { id: "f" syntax: "1.7.0" }\n' +
        '@skills { phase: { description: "P" content: "Phase." allowedTools: ["Bash"] } }\n'
    );
    await project.add(
      '.promptscript/skills/x/SKILL.md',
      skillFile('allowed-tools: [Read]\nlicense: MIT')
    );

    const { frontmatter, warnings } = await resolve(
      '@skills {\n  x: { license: "Apache-2.0" agent: "Plan" }\n  @use ./phase\n}'
    );

    expect(frontmatter).toMatchObject({
      'allowed-tools': ['Read', 'Bash'],
      license: 'Apache-2.0',
      agent: 'Plan',
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("Skill 'x': license in ");
  });

  it('should keep the references and the scripts of both files', async () => {
    await project.add('.promptscript/skills/x/a.md', 'A\n');
    await project.add('.promptscript/skills/x/run.sh', 'true\n');
    await project.add('.promptscript/b.md', 'B\n');
    await project.add(
      '.promptscript/skills/x/SKILL.md',
      skillFile('references: [a.md]\nscripts: [run.sh]')
    );

    const { skill, frontmatter } = await resolve(
      '@skills { x: { references: ["./b.md", "a.md"] scripts: ["./c.sh"] } }'
    );

    expect(skill['references']).toEqual(['a.md', './b.md']);
    const copied = (skill['resources'] as Record<string, Value>[]).map(
      (item) => item['relativePath']
    );
    expect(copied).toEqual(expect.arrayContaining(['a.md', 'b.md']));
    expect(skill['scripts']).toEqual(['run.sh', './c.sh']);
    // The frontmatter keeps the paths beside SKILL.md
    expect(frontmatter).toMatchObject({ references: ['a.md'], scripts: ['run.sh'] });
  });

  it('should not keep the references of an import next to a local file', async () => {
    await project.add('.promptscript/ext/x/i.md', 'I\n');
    await project.add(
      '.promptscript/ext/x/SKILL.md',
      '---\nname: x\ndescription: From the file\nreferences: [i.md]\n---\n\nImported.\n'
    );
    await project.add('.promptscript/skills/x/a.md', 'A\n');
    await project.add('.promptscript/skills/x/SKILL.md', skillFile('references: [a.md]'));

    const { skill } = await resolve('@use ./ext/x/SKILL.md');

    expect(skill['references']).toEqual(['a.md']);
  });

  it('should write a value with fields in a field', async () => {
    await project.add('.promptscript/skills/x/SKILL.md', skillFile('metadata: { owner: web }'));

    const { frontmatter } = await resolve(
      '@skills { x: { metadata: { owner: "web", links: { docs: "url" } } } }'
    );

    expect(frontmatter['metadata']).toEqual({ owner: 'web', links: { docs: 'url' } });
  });

  it('should place a written value in the .prs file', async () => {
    const path = await project.add('.promptscript/skills/x/SKILL.md', skillFile('license: MIT'));

    const { canonicalAst } = await project.resolve(
      '@skills {\n  x: {\n    compatibility: "Needs git"\n    license: "Apache-2.0"\n  }\n}',
      '1.7.0'
    );

    const block = canonicalAst.blocks.find(({ name }) => name === 'skills')!;
    const entry = block.body.entries.find((item) => item.type === 'FieldEntry');
    const node = entry?.type === 'FieldEntry' ? entry.value : undefined;
    const fields = node?.type === 'ObjectValueNode' ? node.fields : [];
    const raw = fields.find(({ name }) => name === '__rawFrontmatter')!.value;
    const parts = raw.loc[TEXT_PARTS]!.map(({ text, loc }) => [
      text.trim(),
      loc.file === path ? 'SKILL.md' : 'project.prs',
      loc.line,
    ]);
    expect(parts).toEqual([
      ['name: x\ndescription: From the file\nlicense:', 'SKILL.md', 2],
      ['"Apache-2.0"', 'project.prs', 5],
      ['', 'SKILL.md', 4],
      ['compatibility: "Needs git"', 'project.prs', 4],
      ['', 'SKILL.md', 4],
    ]);
  });
});
