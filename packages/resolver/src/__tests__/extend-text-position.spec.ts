import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resolver, type ResolvedAST } from '../resolver.js';
import { parseSkillMd } from '../skills.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

async function resolveProject(source: string): Promise<{ entry: string; result: ResolvedAST }> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-text-position-'));
  directories.push(root);
  const entry = join(root, 'project.prs');
  writeFileSync(entry, `@meta { id: "t" syntax: "1.4.0" }\n${source}\n`);
  const resolver = new Resolver({ registryPath: root, projectRoot: root });
  return { entry, result: await resolver.resolve(entry) };
}

const TEXT = '@standards {\n  a: """\nplain\n  """\n}';

describe('writing over a text value', () => {
  it.each([
    ['standards.a { loc: "here" }', 'here'],
    ['standards.a { loc!: "here" }', 'here'],
    ['standards.a { loc: { city: "x" } }', { city: 'x' }],
  ])('should keep the position of the text with @extend %s', async (extension, loc) => {
    const { entry, result } = await resolveProject(`${TEXT}\n@extend ${extension}`);

    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({
      ast: {
        blocks: [
          {
            content: {
              properties: {
                a: {
                  text: { value: 'plain', loc: { file: entry, line: 4 } },
                  properties: { loc },
                },
              },
            },
          },
        ],
      },
    });
  });

  it.each([
    '@extend standards.a.value { rule: "x" }',
    '@extend standards.a.value { - "x" }',
    '@extend standards.a { value: ["x"] }',
    '@extend standards.a { value: null }',
    '@extend standards.a { value!: { rule: "x" } }',
    '@extend standards { a: { value: { rule: "x" } } }',
    '@extend standards.a.value {\n  """new"""\n  rule: "x"\n}',
    '@override standards.a.value { rule: "x" }',
    '@override standards.a.value { null }',
    '@override standards.a.value { ["x"] }',
  ])('should refuse something that is not text: %s', async (statement) => {
    // An @extend throws and an @override reports, as their other failures do.
    const messages = await resolveProject(`${TEXT}\n${statement}`).then(
      ({ result }) => result.errors.map((error) => error.message).join(),
      (error: unknown) => String(error)
    );

    expect(messages).toContain('The value of a text can only be replaced with text');
  });
});

describe('replacing a text with !', () => {
  it.each(['', '\n  b: "x"'])('should not merge the new value into the old text', async (more) => {
    const { result } = await resolveProject(
      `@standards {\n  a: """old"""${more}\n}\n@extend standards { a!: { value: 5 } }`
    );

    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({
      ast: { blocks: [{ content: { properties: { a: { value: 5 } } } }] },
    });
  });
});

describe('a default in SKILL.md frontmatter', () => {
  const skill = (field: string, loc: string): string =>
    `---\nname: s\ndescription: d\n${field}:\n  a:\n    type: string\n    default:\n      b:\n        loc: ${loc}\n---\nx\n`;

  it.each(['params', 'inputs', 'outputs'])(
    'should refuse the keys reserved for source positions in %s',
    (field) => {
      expect(() => parseSkillMd(skill(field, '{ file: x, line: 1 }'), 'SKILL.md')).toThrow(
        'reserved for source positions'
      );
    }
  );

  it('should accept other keys under loc', () => {
    expect(() => parseSkillMd(skill('params', '{ city: x }'), 'SKILL.md')).not.toThrow();
  });
});
