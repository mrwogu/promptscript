import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resolver, type ResolvedAST } from '../resolver.js';
import { interpolateSkillContent, resolveNativeSkills } from '../skills.js';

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

  it.each([
    '@skills { review: { params: { language: string } } }',
    '@skills { review: { params: { language: string = "go" } } }',
    '@skills { review: { params: { a: 1, language: string } } }',
    '@skills { review: { params: { language: range(1..5) } } }',
    '@skills { review: { language: string } }',
    '@skills { review: {} }\n@extend skills.review { params: { language: string } }',
    '@skills { review: {} }\n@extend skills.review { language: string }',
    '@skills { review: {} }',
  ])('should report a required parameter which got no value: %s', async (prs) => {
    await expect(resolveSkill(prs, '')).rejects.toMatchObject({
      name: 'ResolveError',
      message: expect.stringContaining(
        "Missing required skill parameter: language of skill 'review'"
      ),
      location: { file: expect.stringContaining('SKILL.md') },
    });
  });

  it.each(['params: { language: { name: string } }', 'params: { language: [string] }'])(
    'should refuse an argument which is not a value: %s',
    async (params) => {
      await expect(resolveSkill(`@skills { review: { ${params} } }`)).rejects.toThrow(
        'cannot be inserted into a text'
      );
    }
  );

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

describe('a skill argument which a parent takes from its parameters', () => {
  async function resolveChild(
    args: string,
    meta: string,
    child: string,
    param: string,
    entry = 'p.prs'
  ): Promise<ResolvedAST> {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-template-arg-'));
    directories.push(root);
    const skill = join(root, '.promptscript', 'skills', 'review');
    mkdirSync(skill, { recursive: true });
    writeFileSync(
      join(skill, 'SKILL.md'),
      `---\nname: review\ndescription: d\nparams:\n  language:\n    type: string\n${param}---\nBODY {{language}} end.\n`
    );
    writeFileSync(
      join(root, 'b.prs'),
      `@meta { id: "b" syntax: "1.6.0" params: { ${meta} } }\n@skills { review: { ${args} } }\n`
    );
    writeFileSync(join(root, 'p.prs'), `@meta { id: "p" syntax: "1.6.0" }\n${child}\n`);
    const resolver = new Resolver({
      registryPath: root,
      projectRoot: root,
      localPath: join(root, '.promptscript'),
    });
    return resolver.resolve(join(root, entry));
  }

  const required = '';
  const defaulted = '    default: ts\n';

  it.each([
    ['params: { language: {{lang}} }', 'lang: string', '@inherit ./b(lang: "py")', 'py'],
    ['params: { language: {{lang}} }', 'lang: string', '@use ./b(lang: "py")', 'py'],
    ['language: {{lang}}', 'lang: string', '@inherit ./b(lang: "py")', 'py'],
    ['params: { language: {{lang}} }', 'lang: string = "rs"', '@inherit ./b', 'rs'],
    ['params: { language: { n: {{lang}} } }', 'lang: string', '@use ./b(lang: "py")', '{"n":"py"}'],
    ['', 'lang: string = "rs"', '@inherit ./b\n@skills { review: { language: "go" } }', 'go'],
  ])('should insert the value: %s, %s, %s', async (args, meta, child, value) => {
    for (const param of [required, defaulted]) {
      const result = await resolveChild(args, meta, child, param);

      expect(result.errors).toEqual([]);
      const inJson = JSON.stringify(value).slice(1, -1);
      expect(JSON.stringify(result)).toContain(`BODY ${inJson} end.`);
    }
  });

  it('should report a template which nothing fills', async () => {
    await expect(resolveChild('language: {{nope}}', '', '@inherit ./b', required)).rejects.toThrow(
      'Nothing fills {{nope}}'
    );
  });

  it('should keep the error of a parent which could not be filled', async () => {
    const result = await resolveChild(
      'language: {{nope}}',
      'lang: string = "rs"',
      '@inherit ./b',
      required
    );

    expect(result.errors.map((error) => error.message).join()).toContain('{{nope}}');
  });

  it('should report a required parameter which the child does not give either', async () => {
    await expect(resolveChild('', 'lang: string = "rs"', '@inherit ./b', required)).rejects.toThrow(
      "Missing required skill parameter: language of skill 'review'"
    );
  });
});

describe('a template inside a skill argument', () => {
  it('should be reported when nothing fills it', async () => {
    await expect(
      resolveSkill('@skills { review: { params: { language: [1, { n: {{nope}} }] } } }')
    ).rejects.toThrow('Nothing fills {{nope}}');
  });
});

describe('a SKILL.md which fails to load', () => {
  it.each([new Error('boom'), 'boom'])('should be reported with its skill: %s', async (failure) => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-broken-skill-'));
    directories.push(root);
    const skill = join(root, '@skills', 'review');
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, 'SKILL.md'), '---\nname: review\ndescription: d\n---\nbody\n');
    const loc = { file: join(root, 'p.prs'), line: 1, column: 1 };
    const ast = {
      type: 'Program' as const,
      blocks: [
        {
          type: 'Block' as const,
          name: 'skills',
          content: { type: 'ObjectContent' as const, properties: { review: {} }, loc },
          loc,
        },
      ],
      uses: [],
      extends: [],
      loc,
    };

    await expect(
      resolveNativeSkills(ast, root, loc.file, undefined, {
        isGeneratedCopy: () => {
          throw failure;
        },
      })
    ).rejects.toThrow("Failed to load skill 'review'");
  });
});

describe('a SKILL.md which cannot be read', () => {
  it('should be skipped', async () => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-directory-skill-'));
    directories.push(root);
    mkdirSync(join(root, '@skills', 'review', 'SKILL.md'), { recursive: true });
    const loc = { file: join(root, 'p.prs'), line: 1, column: 1 };
    const ast = {
      type: 'Program' as const,
      blocks: [
        {
          type: 'Block' as const,
          name: 'skills',
          content: { type: 'ObjectContent' as const, properties: { review: {} }, loc },
          loc,
        },
      ],
      uses: [],
      extends: [],
      loc,
    };

    await expect(resolveNativeSkills(ast, root, loc.file)).resolves.toBe(ast);
  });
});
