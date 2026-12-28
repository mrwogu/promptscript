import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Logger, ObjectContent, Program } from '@promptscript/core';
import { parse } from 'yaml';
import { Resolver } from '../resolver.js';
import { resolveNativeSkills } from '../skills.js';

const META = (id: string): string => `@meta { id: "${id}" syntax: "1.6.0" }\n`;

describe('skills declared in .prs and found in .promptscript/skills', () => {
  let root: string;
  let local: string;
  let warnings: string[];

  const logger: Logger = {
    verbose: () => undefined,
    debug: () => undefined,
    warn: (message: string) => {
      warnings.push(message);
    },
  };

  async function writeSkill(name: string, frontmatter: string): Promise<void> {
    await mkdir(join(local, 'skills', name), { recursive: true });
    await writeFile(
      join(local, 'skills', name, 'SKILL.md'),
      `---\n${frontmatter}\n---\nBody of ${name}.`
    );
  }

  async function resolveProject(
    files: Record<string, string>
  ): Promise<{ errors: string[]; skills: Record<string, Record<string, unknown>> }> {
    for (const [file, content] of Object.entries(files)) {
      await writeFile(join(local, file), content);
    }
    const resolver = new Resolver({ registryPath: root, localPath: local, cache: false, logger });
    const result = await resolver.resolve(join(local, 'project.prs'));
    const block = result.ast?.blocks.find((b) => b.name === 'skills');
    return {
      errors: result.errors.map((error) => error.message),
      skills: ((block?.content as ObjectContent | undefined)?.properties ?? {}) as Record<
        string,
        Record<string, unknown>
      >,
    };
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-skill-merge-'));
    local = join(root, '.promptscript');
    warnings = [];
    await writeSkill('x', 'name: x\ndescription: X from md');
    await writeSkill('y', 'name: y\ndescription: Y from md');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('should merge @skills from two imported fragments with the found skills', async () => {
    const { errors, skills } = await resolveProject({
      'a.prs': `${META('a')}@skills {\n  x: { description: "X from a" }\n}\n`,
      'b.prs': `${META('b')}@skills {\n  y: { description: "Y from b" }\n}\n`,
      'project.prs': `${META('project')}@use ./a\n@use ./b\n`,
    });

    expect(errors).toEqual([]);
    expect(Object.keys(skills).sort()).toEqual(['x', 'y']);
    expect(skills['x']?.['description']).toBe('X from a');
    expect(skills['y']?.['description']).toBe('Y from b');
    expect((skills['y']?.['content'] as { value: string }).value).toBe('Body of y.');
  });

  it('should still add found skills that no file declares', async () => {
    const { errors, skills } = await resolveProject({
      'skills.prs': `${META('skills')}@skills {\n  x: { description: "X from prs" }\n}\n`,
      'project.prs': `${META('project')}@use ./skills\n`,
    });

    expect(errors).toEqual([]);
    expect(skills['y']?.['description']).toBe('Y from md');
  });

  it('should use the .prs description in the raw frontmatter and warn once', async () => {
    await writeSkill('x', 'name: x\ndescription: >-\n  X from md,\n  folded.\nlicense: MIT');
    const { skills } = await resolveProject({
      'a.prs': `${META('a')}@skills {\n  x: { description: "X from prs" }\n}\n`,
      'project.prs': `${META('project')}@use ./a\n`,
    });

    expect(skills['x']?.['description']).toBe('X from prs');
    expect(skills['x']?.['__rawFrontmatter']).toBe(
      'name: x\ndescription: "X from prs"\nlicense: MIT'
    );
    expect(warnings.filter((w) => w.includes("Skill 'x'"))).toHaveLength(1);
    expect(warnings[0]).toContain('Using the .prs description');
  });

  it('should not warn when both descriptions are the same', async () => {
    const { skills } = await resolveProject({
      'project.prs': `${META('project')}@skills {\n  x: { description: "X from md" }\n}\n`,
    });

    expect(skills['x']?.['__rawFrontmatter']).toBe('name: x\ndescription: X from md');
    expect(warnings).toEqual([]);
  });

  it('should keep the SKILL.md description when .prs has none', async () => {
    const { skills } = await resolveProject({
      'project.prs': `${META('project')}@skills {\n  x: {}\n}\n`,
    });

    expect(skills['x']?.['description']).toBe('X from md');
    expect(warnings).toEqual([]);
  });

  it.each([
    ['inherited', '@inherit ./ext/skills/base\n'],
    ['used', '@use ./ext/skills/base\n'],
  ])('should use the local SKILL.md and not the one of an %s layer', async (_how, take) => {
    const shared = join(local, 'ext', 'skills', 'x', 'SKILL.md');
    await mkdir(join(local, 'ext', 'skills', 'x'), { recursive: true });
    await writeFile(shared, '---\nname: x\ndescription: X shared\n---\nShared body.');

    const { errors, skills } = await resolveProject({
      'ext/skills/base.prs': `${META('base')}@skills {\n  x: {}\n}\n`,
      'project.prs': `${META('project')}${take}`,
    });

    expect(errors).toEqual([]);
    expect(skills['x']?.['description']).toBe('X from md');
    expect(skills['x']?.['__rawFrontmatter']).toContain('description: X from md');
    expect(warnings).toEqual([]);
  });

  it('should use the local SKILL.md and not an imported one', async () => {
    const imported = join(local, 'ext', 'x', 'SKILL.md');
    await mkdir(join(local, 'ext', 'x'), { recursive: true });
    await writeFile(imported, '---\nname: x\ndescription: X imported\n---\nImported body.');

    const { errors, skills } = await resolveProject({
      'project.prs': `${META('project')}@use ./ext/x/SKILL.md\n`,
    });

    expect(errors).toEqual([]);
    expect(skills['x']?.['description']).toBe('X from md');
    expect(skills['x']?.['__rawFrontmatter']).toContain('description: X from md');
    expect(warnings).toEqual([]);
  });

  it('should name the .prs file which writes the description of a SKILL.md', async () => {
    await mkdir(join(local, 'ext', 'skills', 'x'), { recursive: true });
    await writeFile(
      join(local, 'ext', 'skills', 'x', 'SKILL.md'),
      '---\nname: x\ndescription: X shared\n---\nShared body.'
    );

    await resolveProject({
      'ext/skills/base.prs': `${META('base')}@skills {\n  x: { description: "X shared" }\n}\n`,
      'project.prs': `${META('project')}@inherit ./ext/skills/base\n`,
    });

    expect(warnings).toEqual([
      `Skill 'x': description in ${join(local, 'ext', 'skills', 'base.prs')}:3 differs from ` +
        `${join(local, 'skills', 'x', 'SKILL.md')}:3. Using the .prs description. ` +
        'To use the one of SKILL.md, remove it from the .prs file.',
    ]);
  });

  it('should use the contract of the local SKILL.md and not the one of another layer', async () => {
    const shared = join(local, 'ext', 'skills', 'x', 'SKILL.md');
    await mkdir(join(local, 'ext', 'skills', 'x'), { recursive: true });
    await writeFile(
      shared,
      '---\nname: x\ndescription: X from md\ninputs:\n  log: { description: shared }\n---\nShared body.'
    );
    await writeSkill(
      'x',
      'name: x\ndescription: X from md\ninputs:\n  log: { description: local }'
    );

    const { errors, skills } = await resolveProject({
      'ext/skills/base.prs': `${META('base')}@skills {\n  x: {}\n}\n`,
      'mid.prs': `${META('mid')}@use ./ext/skills/base\n`,
      'project.prs': `${META('project')}@inherit ./mid\n`,
    });

    expect(errors).toEqual([]);
    expect(skills['x']?.['inputs']).toMatchObject({ log: { description: 'local' } });
    expect(warnings).toEqual([]);
  });

  describe('inputs and outputs', () => {
    const NATIVE = [
      'name: x',
      'description: X from md',
      'inputs:',
      '  log:',
      '    description: from md',
      '    type: string',
      '  level: { description: Level, type: number, required: true }',
      'license: MIT',
    ].join('\n');

    function rawFrontmatter(skills: Record<string, Record<string, unknown>>): string {
      return skills['x']?.['__rawFrontmatter'] as string;
    }

    function project(skill: string): Record<string, string> {
      return { 'project.prs': `${META('project')}@skills {\n  x: {\n${skill}\n  }\n}\n` };
    }

    it('should write the .prs inputs into the raw frontmatter and warn', async () => {
      await writeSkill('x', NATIVE);
      const { errors, skills } = await resolveProject(
        project('inputs: { log: { description: "from prs", type: "string" } }')
      );

      expect(errors).toEqual([]);
      expect(rawFrontmatter(skills)).toBe(
        [
          'name: x',
          'description: X from md',
          'inputs:',
          '  log:',
          '    description: "from prs"',
          '    type: "string"',
          'license: MIT',
        ].join('\n')
      );
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("Skill 'x': inputs in");
      expect(warnings[0]).toContain('Using the .prs inputs.');
    });

    it('should write outputs at the end of the frontmatter', async () => {
      await writeSkill('x', 'name: x\noutputs:\n  report:\n    description: from md');
      const { skills } = await resolveProject(
        project(`outputs: {
          report: { description: """From "prs": yes""", type: "enum", options: ["a", "b"], default: "a" }
        }`)
      );

      expect(parse(rawFrontmatter(skills))).toEqual({
        name: 'x',
        outputs: {
          report: {
            description: 'From "prs": yes',
            type: 'enum',
            options: ['a', 'b'],
            default: 'a',
          },
        },
      });
    });

    it('should keep the SKILL.md definition of a field that did not change', async () => {
      await writeSkill('x', NATIVE);
      const { skills } = await resolveProject(
        project(`inputs: {
          log: { description: "from prs", type: "string" }
          level: { description: "Level", type: "number" }
        }`)
      );

      expect(parse(rawFrontmatter(skills))).toMatchObject({
        inputs: {
          log: { description: 'from prs' },
          level: { description: 'Level', type: 'number', required: true },
        },
        license: 'MIT',
      });
    });

    it('should keep the raw text when both contracts are the same', async () => {
      await writeSkill('x', NATIVE);
      const { skills } = await resolveProject(
        project(`inputs: {
          level: { type: "number", description: "Level" }
          log: { description: "from md" }
        }`)
      );

      expect(rawFrontmatter(skills)).toBe(NATIVE);
      expect(warnings).toEqual([]);
    });

    it('should add a contract that SKILL.md does not have without a warning', async () => {
      const { skills } = await resolveProject(
        project('inputs: { log: { description: "from prs", type: "string" } }')
      );

      expect(rawFrontmatter(skills)).toBe(
        [
          'name: x',
          'description: X from md',
          'inputs:',
          '  log:',
          '    description: "from prs"',
          '    type: "string"',
        ].join('\n')
      );
      expect(warnings).toEqual([]);
    });

    it('should warn once when an imported fragment sets the contract', async () => {
      await writeSkill('x', NATIVE);
      const { skills } = await resolveProject({
        'a.prs': `${META('a')}@skills {\n  x: { inputs: { log: { description: "from a", type: "string" } } }\n}\n`,
        'project.prs': `${META('project')}@use ./a\n`,
      });

      expect(parse(rawFrontmatter(skills))).toMatchObject({
        inputs: { log: { description: 'from a' } },
      });
      expect(warnings).toHaveLength(1);
    });

    it('should write the description and both contracts at once', async () => {
      await writeSkill('x', 'inputs: { log: { description: old } }\nname: x\ndescription: old');
      const { skills } = await resolveProject(
        project(`description: "new"
          inputs: { log: { description: "in", type: "string" } }
          outputs: { report: { description: "out", type: "string" } }`)
      );

      expect(parse(rawFrontmatter(skills))).toEqual({
        name: 'x',
        description: 'new',
        inputs: { log: { description: 'in', type: 'string' } },
        outputs: { report: { description: 'out', type: 'string' } },
      });
      expect(warnings).toHaveLength(2);
    });

    it('should write a contract changed by @extend', async () => {
      await writeSkill('x', NATIVE);
      const { errors, skills } = await resolveProject({
        'a.prs': `${META('a')}@skills {\n  x: { description: "X from a" }\n}\n`,
        'project.prs': `${META('project')}@use ./a as base\n@extend base.skills.x {\n  inputs: { log: { description: "extended", type: "string" } }\n}\n`,
      });

      expect(errors).toEqual([]);
      expect(parse(rawFrontmatter(skills))).toMatchObject({
        description: 'X from a',
        inputs: { log: { description: 'extended' } },
      });
      expect(warnings.filter((w) => w.includes(': description in'))).toHaveLength(1);
      expect(warnings.filter((w) => w.includes(': inputs in'))).toHaveLength(1);
    });

    it.each([
      ['a flow mapping', '{ name: x, inputs: { log: { description: old } }, license: MIT }'],
      ['a flow mapping without inputs', '{ name: x, license: MIT }'],
      ['an empty value', 'name: x\ninputs:\nlicense: MIT'],
      ['an empty value with a comment', 'name: x\ninputs: # todo\nlicense: MIT'],
      ['a trailing comment', 'name: x\ninputs: { log: { description: old } } # note\nlicense: MIT'],
      ['a quoted key', 'name: x\n"inputs":\n  log:\n    description: old\n\nlicense: MIT'],
      ['an explicit key', 'name: x\n? inputs\n: log: { description: old }\nlicense: MIT'],
      ['a document end marker', 'name: x\nlicense: MIT\n...'],
      ['an indented mapping', '  name: x\n  inputs:\n    log:\n      type: number\n  license: MIT'],
      ['an indented mapping without inputs', '  name: x\n  license: MIT'],
      ['CRLF line ends', 'name: x\r\ninputs:\r\n  log:\r\n    type: number\r\nlicense: MIT'],
    ])('should write valid YAML for %s', async (_name, frontmatter) => {
      await writeSkill('x', frontmatter);
      const { errors, skills } = await resolveProject(
        project('inputs: { log: { description: "a: b # c", type: "string" } }')
      );

      expect(errors).toEqual([]);
      expect(parse(rawFrontmatter(skills))).toEqual({
        name: 'x',
        inputs: { log: { description: 'a: b # c', type: 'string' } },
        license: 'MIT',
      });
    });

    it('should write a key PromptScript does not read when only that key changed', async () => {
      await writeSkill('x', NATIVE);
      const { skills } = await resolveProject(
        project(`inputs: {
          log: { description: "from md", type: "string" }
          level: { description: "Level", type: "number", required: false }
        }`)
      );

      expect(parse(rawFrontmatter(skills))).toMatchObject({
        inputs: { level: { description: 'Level', type: 'number', required: false } },
      });
      expect(warnings).toHaveLength(1);
    });

    it('should keep the SKILL.md contract when a .prs field is not an object', async () => {
      await writeSkill('x', NATIVE);
      const { skills } = await resolveProject(project('inputs: { log: "text" }'));

      expect(rawFrontmatter(skills)).toBe(NATIVE);
    });

    it('should not write the contract of a registry SKILL.md into the local one', async () => {
      await mkdir(join(root, '@skills', 'x'), { recursive: true });
      await writeFile(
        join(root, '@skills', 'x', 'SKILL.md'),
        '---\nname: x\ndescription: X from md\ninputs:\n  reg: { description: registry }\n---\nRegistry body.'
      );
      await writeSkill('x', NATIVE);
      const { errors, skills } = await resolveProject({
        'project.prs': `${META('project')}@use @skills/x/SKILL.md\n`,
      });

      expect(errors).toEqual([]);
      expect((skills['x']?.['content'] as { value: string }).value).toBe('Body of x.');
      expect(rawFrontmatter(skills)).toBe(NATIVE);
    });

    describe('the .prs file in the warning', () => {
      const CONTRACT = 'inputs: { log: { description: "from prs" } }';
      const USE = '@use ./ext/imported/SKILL.md\n';
      const OTHER =
        'name: imported\ndescription: d\ninputs:\n  log:\n    description: local\n  level:\n    description: local\nlicense: MIT';

      it.each([
        [
          'an @extend of an imported skill',
          {
            'project.prs': `${META('project')}${USE}@extend skills.imported { ${CONTRACT} description: "Mine" }\n`,
          },
          { inputs: 'project.prs', description: 'project.prs' },
        ],
        [
          'an @extend in a parent',
          {
            'base.prs': `${META('base')}${USE}@extend skills.imported { ${CONTRACT} }\n`,
            'project.prs': `${META('project')}@inherit ./base\n`,
          },
          { inputs: 'base.prs' },
        ],
        [
          'an @extend of the skill of a parent',
          {
            'base.prs': `${META('base')}@skills { x: {} }\n`,
            'project.prs': `${META('project')}@inherit ./base\n@extend skills.x { ${CONTRACT} }\n`,
          },
          { inputs: 'project.prs' },
        ],
        [
          'two files which set one value each',
          {
            'base.prs': `${META('base')}@skills { x: { ${CONTRACT} } }\n`,
            'project.prs': `${META('project')}@inherit ./base\n@skills { x: { description: "Mine" } }\n`,
          },
          { inputs: 'base.prs', description: 'project.prs' },
        ],
        [
          'an @extend of one field of a contract',
          {
            'base.prs': `${META('base')}@skills { x: { ${CONTRACT} } }\n`,
            'project.prs': `${META('project')}@inherit ./base\n@extend skills.x.inputs.log { description: "Mine" }\n`,
          },
          { inputs: 'project.prs' },
        ],
        [
          'a field added to an import which a local file also has',
          {
            'project.prs': `${META('project')}${USE}@skills { imported: { inputs: { new: { description: "Mine" } } } }\n`,
          },
          { inputs: 'project.prs' },
          OTHER,
        ],
        [
          'an @extend which adds a field to a contract',
          {
            'base.prs': `${META('base')}@skills { x: { ${CONTRACT} } }\n`,
            'project.prs': `${META('project')}@inherit ./base\n@extend skills.x { inputs: { new: { description: "Mine" } } }\n`,
          },
          { inputs: 'project.prs' },
        ],
      ])('should be the one with the value for %s', async (_name, files, expected, other = '') => {
        await mkdir(join(local, 'ext', 'imported'), { recursive: true });
        await writeFile(
          join(local, 'ext', 'imported', 'SKILL.md'),
          `---\n${NATIVE.replace('name: x', 'name: imported')}\n---\nBody.`
        );
        await writeSkill('x', NATIVE);
        if (other) await writeSkill('imported', other);

        const { errors } = await resolveProject(files);

        expect(errors).toEqual([]);
        const last = warnings.slice(-Object.keys(expected).length);
        expect(last).toHaveLength(Object.keys(expected).length);
        for (const [key, file] of Object.entries(expected)) {
          const place = `: ${key} in ${join(local, file)}:`;
          expect(last.some((text) => /^\d+ differ/.test(text.split(place)[1] ?? ''))).toBe(true);
        }
      });
    });

    it.each([
      [
        'a described field',
        'log: { description: shared, type: string }',
        'log: { description: "shared", type: "string" }',
        { log: { description: 'shared', type: 'string' } },
      ],
      [
        'a list of options',
        'log: { type: enum, options: [low, high] }',
        'log: { type: "enum", options: ["low", "high"] }',
        { log: { type: 'enum', options: ['low', 'high'] } },
      ],
      [
        'a field with only a list',
        'log: { options: [low, high] }',
        'log: { options: ["low", "high"] }',
        { log: { options: ['low', 'high'] } },
      ],
    ])(
      'should write a .prs contract that is the same as the registry one, %s',
      async (_form, native, prs, expected) => {
        await mkdir(join(root, '@skills', 'x'), { recursive: true });
        await writeFile(
          join(root, '@skills', 'x', 'SKILL.md'),
          `---\nname: x\ndescription: X from md\ninputs:\n  ${native}\n---\nRegistry body.`
        );
        await writeSkill('x', NATIVE);
        const { errors, skills } = await resolveProject({
          'project.prs': `${META('project')}@use @skills/x/SKILL.md\n@skills {\n  x: { inputs: { ${prs} } }\n}\n`,
        });

        expect(errors).toEqual([]);
        expect(parse(rawFrontmatter(skills))).toMatchObject({ inputs: expected });
        expect(warnings.filter((w) => w.includes(': inputs in'))).toHaveLength(1);
      }
    );

    it('should keep the field of the local file and not the registry one when @extend adds a field', async () => {
      await mkdir(join(root, '@skills', 'x'), { recursive: true });
      await writeFile(
        join(root, '@skills', 'x', 'SKILL.md'),
        '---\nname: x\ndescription: X from md\ninputs:\n  log: { description: registry }\n---\nBody.'
      );
      await writeSkill('x', NATIVE);
      const { errors, skills } = await resolveProject({
        'project.prs': `${META('project')}@use @skills/x/SKILL.md\n@extend skills.x {\n  inputs: { more: { description: "from prs" } }\n}\n`,
      });

      expect(errors).toEqual([]);
      expect(parse(rawFrontmatter(skills))['inputs']).toMatchObject({
        log: { description: 'from md' },
        more: { description: 'from prs' },
      });
    });

    describe('with a parameter in the contract of the file', () => {
      const FILLED = [
        'name: x',
        'description: Reviews {{language}}',
        'inputs:',
        '  log:',
        '    description: Log of {{language}}',
        '    required: true',
        'params: { language: { type: string, default: go } }',
      ].join('\n');

      it('should fill it without a warning', async () => {
        await writeSkill('x', FILLED);
        const { errors, skills } = await resolveProject(project('language: "rust"'));

        expect(errors).toEqual([]);
        expect(rawFrontmatter(skills)).toContain('    description: Log of rust\n');
        expect(skills['x']?.['inputs']).toMatchObject({ log: { description: 'Log of rust' } });
        expect(warnings).toEqual([]);
      });

      it('should fill the rest of the frontmatter next to a .prs contract', async () => {
        await writeSkill('x', FILLED);
        const { errors, skills } = await resolveProject(
          project('language: "rust"\n    inputs: { log: { description: "from prs" } }')
        );

        expect(errors).toEqual([]);
        expect(parse(rawFrontmatter(skills))).toMatchObject({
          description: 'Reviews rust',
          inputs: { log: { description: 'from prs' } },
        });
        expect(warnings).toHaveLength(1);
      });

      it('should keep its filled form when @extend adds a field', async () => {
        await mkdir(join(local, 'ext', 'imported'), { recursive: true });
        await writeFile(
          join(local, 'ext', 'imported', 'SKILL.md'),
          `---\n${FILLED.replace('name: x', 'name: imported')}\n---\nBody.`
        );
        const { errors, skills } = await resolveProject({
          'project.prs': `${META('project')}@use ./ext/imported/SKILL.md\n@extend skills.imported {\n  language: "rust"\n  inputs: { more: { description: "from prs" } }\n}\n`,
        });

        expect(errors).toEqual([]);
        expect(parse(skills['imported']?.['__rawFrontmatter'] as string)['inputs']).toEqual({
          log: { description: 'Log of rust', required: true },
          more: { description: 'from prs' },
        });
      });

      describe('and a field of the project next to it', () => {
        const PARENT = '@meta { id: "base" syntax: "1.6.0" params: { lang: string } }\n';
        const USE = '@use ./ext/imported/SKILL.md\n';
        const ADD = 'inputs: { more: { description: "from prs" } }';

        it.each([
          [
            'one @extend sets both',
            {
              'project.prs': `${META('project')}${USE}@extend skills.imported { language: "rust" ${ADD} }\n`,
            },
            'Log of rust',
          ],
          [
            'the parameter comes in a later file',
            {
              'base.prs': `${META('base')}${USE}@extend skills.imported { ${ADD} }\n`,
              'project.prs': `${META('project')}@inherit ./base\n@extend skills.imported { language: "rust" }\n`,
            },
            'Log of rust',
          ],
          [
            'a parent with parameters adds the field',
            {
              'base.prs': `${PARENT}${USE}@extend skills.imported { language: {{lang}} ${ADD} }\n`,
              'project.prs': `${META('project')}@inherit ./base(lang: "py")\n`,
            },
            'Log of py',
          ],
        ])('should fill both forms the same when %s', async (_name, files, description) => {
          await mkdir(join(local, 'ext', 'imported'), { recursive: true });
          await writeFile(
            join(local, 'ext', 'imported', 'SKILL.md'),
            `---\n${FILLED.replace('name: x', 'name: imported')}\n---\nBody.`
          );

          const { errors, skills } = await resolveProject(files);

          const expected = { log: { description }, more: { description: 'from prs' } };
          expect(errors).toEqual([]);
          expect(skills['imported']?.['inputs']).toMatchObject(expected);
          expect(parse(skills['imported']?.['__rawFrontmatter'] as string)['inputs']).toMatchObject(
            expected
          );
        });

        it('should keep a name without a value in the field of the file', async () => {
          await mkdir(join(local, 'ext', 'imported'), { recursive: true });
          await writeFile(
            join(local, 'ext', 'imported', 'SKILL.md'),
            `---\n${FILLED.replace('name: x', 'name: imported').replace('Log of', 'Log {{other}} of')}\n---\nBody.`
          );

          const { errors, skills } = await resolveProject({
            'base.prs': `${PARENT}${USE}@extend skills.imported { ${ADD} }\n`,
            'project.prs': `${META('project')}@inherit ./base(lang: "py")\n`,
          });

          expect(errors).toEqual([]);
          expect(skills['imported']?.['inputs']).toMatchObject({
            log: { description: 'Log {{other}} of go' },
          });
        });
      });
    });

    it('should write a type expression and a template as plain text', async () => {
      await writeSkill('x', NATIVE);
      const loc = { file: join(local, 'project.prs'), line: 1, column: 1 };
      const program: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc,
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            loc,
            content: {
              type: 'ObjectContent',
              loc,
              properties: {
                x: {
                  inputs: {
                    log: {
                      description: { type: 'TemplateExpression', name: 'text', loc },
                      type: { type: 'TypeExpression', kind: 'range', loc },
                    },
                    level: {
                      type: {
                        type: 'TypeExpression',
                        kind: 'enum',
                        constraints: { options: ['a', 'b'] },
                        loc,
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      };

      const resolved = await resolveNativeSkills(program, root, loc.file, local);

      const skills = (resolved.blocks[0]?.content as ObjectContent).properties as Record<
        string,
        Record<string, unknown>
      >;
      expect(parse(rawFrontmatter(skills))).toMatchObject({
        inputs: {
          log: { description: '{{text}}', type: 'number' },
          level: { type: 'enum', options: ['a', 'b'] },
        },
      });
    });
  });

  describe('content overridden by SKILL.md', () => {
    it('should warn once and name SKILL.md when SKILL.md wins over differing .prs content', async () => {
      const { errors, skills } = await resolveProject({
        'a.prs': `${META('a')}@skills {\n  x: { content: """Inline from a""" }\n}\n`,
        'project.prs': `${META('project')}@use ./a\n`,
      });

      expect(errors).toEqual([]);
      expect((skills['x']?.['content'] as { value: string }).value).toBe('Body of x.');
      expect(warnings).toEqual([
        `Skill 'x': content in ${join(local, 'a.prs')} differs from ` +
          `${join(local, 'skills', 'x', 'SKILL.md')}. Using ${join(local, 'skills', 'x', 'SKILL.md')}.`,
      ]);
    });

    it('should not warn when .prs content matches the SKILL.md body', async () => {
      const { errors } = await resolveProject({
        'project.prs': `${META('project')}@skills {\n  x: { content: """Body of x.""" }\n}\n`,
      });

      expect(errors).toEqual([]);
      expect(warnings).toEqual([]);
    });

    it('should not warn when @extend appends to SKILL.md content', async () => {
      const { errors, skills } = await resolveProject({
        'project.prs': `${META('project')}@extend skills.x.content {\n  """Extra note."""\n}\n`,
      });

      expect(errors).toEqual([]);
      expect((skills['x']?.['content'] as { value: string }).value).toContain('Body of x.');
      expect((skills['x']?.['content'] as { value: string }).value).toContain('Extra note.');
      expect(warnings).toEqual([]);
    });

    it('should not warn when @extend replaces SKILL.md content', async () => {
      const { errors, skills } = await resolveProject({
        'project.prs': `${META('project')}@extend skills.x {\n  content: """Replacement."""\n}\n`,
      });

      expect(errors).toEqual([]);
      expect((skills['x']?.['content'] as { value: string }).value).toBe('Replacement.');
      expect(warnings).toEqual([]);
    });

    it('should not warn when @extend replaces the content of an import', async () => {
      const { errors, skills } = await resolveProject({
        'a.prs': `${META('a')}@skills {\n  x: { content: """Inline from a""" }\n}\n`,
        'project.prs': `${META('project')}@use ./a\n\n@extend skills.x {\n  content: """Replacement."""\n}\n`,
      });

      expect(errors).toEqual([]);
      expect((skills['x']?.['content'] as { value: string }).value).toBe('Replacement.');
      expect(warnings).toEqual([]);
    });

    it('should name the file of the ignored text when another file appends to it', async () => {
      await mkdir(join(local, 'fragments', 'skills'), { recursive: true });
      const { errors, skills } = await resolveProject({
        'fragments/skills/base.prs': `${META('base')}@skills {\n  x: { content: """Inline from base""" }\n}\n`,
        'project.prs': `${META('project')}@use ./fragments/skills/base\n\n@extend skills.x.content {\n  """Extra note."""\n}\n`,
      });

      expect(errors).toEqual([]);
      expect((skills['x']?.['content'] as { value: string }).value).toContain('Extra note.');
      expect((skills['x']?.['content'] as { value: string }).value).toContain('Body of x.');
      expect(warnings).toEqual([
        `Skill 'x': content in ${join(local, 'fragments', 'skills', 'base.prs')} differs from ` +
          `${join(local, 'skills', 'x', 'SKILL.md')}. Using ${join(local, 'skills', 'x', 'SKILL.md')}.`,
      ]);
    });

    it('should not warn when the .prs content is empty', async () => {
      const { errors, skills } = await resolveProject({
        'project.prs': `${META('project')}@skills {\n  x: { content: "" }\n}\n`,
      });

      expect(errors).toEqual([]);
      expect((skills['x']?.['content'] as { value: string }).value).toBe('Body of x.');
      expect(warnings).toEqual([]);
    });

    it('should not warn when SKILL.md has an empty body and .prs content is kept', async () => {
      await mkdir(join(local, 'skills', 'empty'), { recursive: true });
      await writeFile(
        join(local, 'skills', 'empty', 'SKILL.md'),
        '---\nname: empty\ndescription: Empty body\n---\n'
      );

      const { errors, skills } = await resolveProject({
        'project.prs': `${META('project')}@skills {\n  empty: { content: """From prs.""" }\n}\n`,
      });

      expect(errors).toEqual([]);
      expect((skills['empty']?.['content'] as { value: string }).value).toBe('From prs.');
      expect(warnings).toEqual([]);
    });
  });

  describe('dropped fields when local SKILL.md overrides an imported skill', () => {
    const use = '@use ./lib/review\n';
    const imported = [
      'name: review',
      'description: Shared review',
      'license: MIT',
      'compatibility: node',
      "argument-hint: '<file>'",
      'context: fork',
      'agent: reviewer',
      'model: opus',
      'user-invocable: false',
      'disable-model-invocation: true',
      'metadata: { owner: platform, team: core }',
      'allowed-tools: [Read, Grep]',
    ].join('\n');
    const ours = 'name: review\ndescription: Our review';

    async function writeImport(frontmatter = imported): Promise<void> {
      const dir = join(local, 'lib', 'review');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'SKILL.md'), `---\n${frontmatter}\n---\nShared body.`);
    }

    it.each([
      ['directory', use],
      ['file', '@use ./lib/review/SKILL.md\n'],
      ['parent', '@inherit ./base\n'],
    ])('should warn once about all dropped fields for a %s', async (_, statement) => {
      await writeImport();
      await writeSkill('review', ours);

      const { errors, skills } = await resolveProject({
        'base.prs': META('base') + use,
        'project.prs': META('project') + statement,
      });

      expect(errors).toEqual([]);
      expect(skills['review']?.['__rawFrontmatter']).toBe(ours);
      const localPath = join(local, 'skills', 'review', 'SKILL.md');
      const importedPath = join(local, 'lib', 'review', 'SKILL.md');
      expect(warnings).toEqual([
        `Skill 'review': ${localPath} replaces ${importedPath} and does not have its ` +
          'license, compatibility, argument-hint, context, agent, model, ' +
          'user-invocable, disable-model-invocation, metadata (owner, team), ' +
          `allowed-tools (Read, Grep). Add them to ${localPath} to keep them.`,
      ]);
    });

    it('should report only missing fields and entries after local and .prs overrides', async () => {
      await writeImport(`${imported}\ncustom-flag: false`);
      await writeSkill(
        'review',
        [
          ours,
          'license: Apache-2.0',
          'user-invocable: false',
          'metadata: { owner: app }',
          'allowed-tools: Read Edit',
        ].join('\n')
      );

      const { errors } = await resolveProject({
        'project.prs': META('project') + use + '@skills { review: { model: "sonnet" } }\n',
      });

      expect(errors).toEqual([]);
      expect(warnings).toEqual([
        expect.stringContaining(
          'does not have its compatibility, argument-hint, context, agent, ' +
            'disable-model-invocation, metadata (team), allowed-tools (Grep), custom-flag. Add'
        ),
      ]);
    });

    it('should warn even when the only dropped fields are invocation flags', async () => {
      await writeImport(`${ours}\nuser-invocable: false\ndisable-model-invocation: true`);
      await writeSkill('review', ours);

      const { errors, skills } = await resolveProject({ 'project.prs': META('project') + use });

      expect(errors).toEqual([]);
      expect(skills['review']?.['__rawFrontmatter']).toBe(ours);
      expect(warnings).toEqual([
        expect.stringContaining('does not have its user-invocable, disable-model-invocation. Add'),
      ]);
    });

    it('should warn for dropped explicit false flags and silence them when restored in .prs', async () => {
      await writeImport(
        [
          ours,
          'user-invocable: false',
          'disable-model-invocation: false',
          'custom-flag: false',
        ].join('\n')
      );
      await writeSkill('review', ours);

      const { errors } = await resolveProject({
        'project.prs':
          META('project') +
          use +
          '@skills { review: { userInvocable: false disableModelInvocation: false } }\n',
      });

      expect(errors).toEqual([]);
      expect(warnings).toEqual([expect.stringContaining('does not have its custom-flag. Add')]);
    });

    it('should account for metadata restored in .prs and ignore empty metadata mappings', async () => {
      await writeImport(`${ours}\nmetadata: { owner: platform, team: core }`);
      await writeSkill('review', ours);

      const { errors } = await resolveProject({
        'project.prs':
          META('project') + use + '@skills { review: { metadata: { owner: "app" } } }\n',
      });

      expect(errors).toEqual([]);
      expect(warnings).toEqual([expect.stringContaining('does not have its metadata (team). Add')]);

      warnings.length = 0;
      await writeImport(`${ours}\nmetadata: {}`);
      const emptyResult = await resolveProject({ 'project.prs': META('project') + use });
      expect(emptyResult.errors).toEqual([]);
      expect(warnings).toEqual([]);
    });

    it('should skip intentionally removed tools and recognize string allowedTools in .prs', async () => {
      await writeImport(`${ours}\nlicense: MIT\nallowed-tools: [Read, Grep, Edit]`);
      await writeSkill('review', ours);

      const removedResult = await resolveProject({
        'project.prs':
          META('project') + use + '@extend skills.review { allowedTools: ["!Grep"] }\n',
      });

      expect(removedResult.errors).toEqual([]);
      expect(warnings).toEqual([
        expect.stringContaining('does not have its license, allowed-tools (Read, Edit). Add'),
      ]);

      warnings.length = 0;
      const stringResult = await resolveProject({
        'project.prs':
          META('project') + use + '@skills { review: { allowedTools: "Read, Edit" } }\n',
      });

      expect(stringResult.errors).toEqual([]);
      expect(warnings).toEqual([
        expect.stringContaining('does not have its license, allowed-tools (Grep). Add'),
      ]);
    });

    it('should keep the imported frontmatter without a warning for a body-only file', async () => {
      await writeImport();
      await mkdir(join(local, 'skills', 'review'), { recursive: true });
      await writeFile(join(local, 'skills', 'review', 'SKILL.md'), 'Our body only.');

      const { errors, skills } = await resolveProject({ 'project.prs': META('project') + use });

      expect(errors).toEqual([]);
      expect(skills['review']?.['__rawFrontmatter']).toBe(imported);
      expect(warnings).toEqual([]);
    });
  });
});
