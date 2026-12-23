import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resolver, type ResolvedAST } from '../resolver.js';
import { interpolateSkillContent } from '../skills.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

async function resolveSkill(
  prs: string,
  param = '    default: typescript\n'
): Promise<ResolvedAST> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-type-params-'));
  directories.push(root);
  const skill = join(root, '.promptscript', 'skills', 'review');
  mkdirSync(skill, { recursive: true });
  writeFileSync(
    join(skill, 'SKILL.md'),
    `---\nname: review\ndescription: d\nparams:\n  language:\n    type: string\n${param}---\nYou are a {{language}} code reviewer.\n`
  );
  writeFileSync(join(root, 'project.prs'), `@meta { id: "t" syntax: "1.6.0" }\n${prs}\n`);
  const resolver = new Resolver({
    registryPath: root,
    projectRoot: root,
    localPath: join(root, '.promptscript'),
  });
  return resolver.resolve(join(root, 'project.prs'));
}

describe('a type name in the params of a skill', () => {
  it.each([
    '@skills { review: { params: { language: string } } }',
    '@skills { review: { params: { language: string = "go" } } }',
    '@skills { review: { params: { a: 1, language: string } } }',
    '@skills { review: { language: string } }',
    '@skills { review: {} }\n@extend skills.review { params: { language: enum("go", "c") } }',
  ])('should not be bound as the argument: %s', async (prs) => {
    const result = await resolveSkill(prs);

    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({
      ast: {
        blocks: [
          {
            content: {
              properties: { review: { content: { value: 'You are a typescript code reviewer.' } } },
            },
          },
        ],
      },
    });
  });

  it('should leave a required parameter which only has a type unbound', async () => {
    const result = await resolveSkill('@skills { review: { params: { language: string } } }', '');

    // A missing required parameter skips the SKILL.md file, as before.
    expect(JSON.stringify(result)).not.toContain('code reviewer');
  });

  it.each([
    'params: { language: {{lang}} }',
    'params: { language: { name: string } }',
    'params: { language: [string] }',
  ])('should refuse an argument which is not a value: %s', async (params) => {
    await expect(resolveSkill(`@skills { review: { ${params} } }`)).rejects.toThrow(
      'cannot be inserted into a text'
    );
  });

  it('should insert the text of a text block argument', () => {
    const loc = { file: '/project/a.prs', line: 1, column: 1 };
    const text = { type: 'TextContent', value: 'go', loc };
    const params = [
      {
        type: 'ParamDefinition' as const,
        name: 'x',
        paramType: { kind: 'string' as const },
        optional: false,
        loc,
      },
    ];

    expect(interpolateSkillContent('{{x}}', params, { x: text })).toBe('go');
    expect(interpolateSkillContent('{{x}}', params, { x: [text] as never })).toBe('["go"]');
  });
});

describe('a type name as the default of a template parameter', () => {
  it('should not print the type with its position', async () => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-type-default-'));
    directories.push(root);
    writeFileSync(
      join(root, 'base.prs'),
      '@meta { id: "b" syntax: "1.6.0" params: { x: string = number } }\n@identity { """{{x}}""" }\n'
    );
    writeFileSync(
      join(root, 'project.prs'),
      '@meta { id: "t" syntax: "1.6.0" }\n@inherit ./base\n'
    );

    const outcome = await new Resolver({ registryPath: root, projectRoot: root })
      .resolve(join(root, 'project.prs'))
      .then(
        (result) => result.errors.map((error) => error.message).join(),
        (error: unknown) => String(error)
      );

    expect(outcome).toContain('cannot be inserted into a text');
  });
});
