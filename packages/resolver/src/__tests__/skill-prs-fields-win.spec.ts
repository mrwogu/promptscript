import { describe, expect, it } from 'vitest';
import {
  blockBodyToContent,
  noopLogger,
  TEXT_PARTS,
  type CanonicalProgram,
  type Value,
} from '@promptscript/core';
import { parse } from 'yaml';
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

    it.each([
      ['an empty list', 'allowedTools: []', 'allowed-tools: [Read]', { 'allowed-tools': [] }, 1],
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
      expect(warnings).toEqual([]);
    });

    it('should win over the local file and the import together', async () => {
      await project.add('.promptscript/ext/x/SKILL.md', IMPORTED);
      await project.add('.promptscript/skills/x/SKILL.md', skillFile('allowed-tools: [Read]'));

      const { skill, frontmatter, warnings } = await resolve(`@use ./ext/x/SKILL.md\n${TOOLS}`);

      expect(skill['allowedTools']).toEqual(['Bash']);
      expect(frontmatter).toMatchObject({ 'allowed-tools': ['Bash'] });
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/\/skills\/x\/SKILL\.md:4\. Using the \.prs allowedTools\./);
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
      // The parent warns about its own value first
      expect(warnings).toHaveLength(2);
      expect(warnings[1]).toContain('project.prs:3 differs from');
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
    await project.add(
      '.promptscript/skills/x/SKILL.md',
      skillFile('references: [a.md]\nscripts: [run.sh]')
    );

    const { skill, frontmatter } = await resolve(
      '@skills { x: { references: ["./b.md", "a.md"] scripts: ["./c.sh"] } }'
    );

    expect(skill['references']).toEqual(['a.md', './b.md']);
    expect(skill['scripts']).toEqual(['run.sh', './c.sh']);
    // Only the files beside SKILL.md are written with the skill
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
