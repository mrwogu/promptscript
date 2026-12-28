import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const META = '@meta { id: "t" syntax: "1.7.0" }\n';
const IMPORT = '@use ./lib/r\n';
const REMOVE = '@extend skills.r { references: ["!./a.md"] }\n';
const FOLDER = {
  'SKILL.md':
    '---\nname: r\ndescription: R\nreferences:\n  - a.md\n  - refs/b.md\nlicense: MIT\n---\n\nBody\n',
  'a.md': 'a',
  'refs/b.md': 'b',
  'extra.txt': 'extra',
};
const RUN = {
  'SKILL.md':
    '---\nname: r\ndescription: R\nreferences:\n  - run.sh\nscripts:\n  - run.sh\n---\n\nBody\n',
  'run.sh': 'echo',
};
const ALL = ['a.md', 'extra.txt', 'refs/b.md'];
const LEFT = ['extra.txt', 'refs/b.md'];

describe('the output of a skill folder whose references change', () => {
  afterEach(removeTempProjects);

  /** The files next to the generated SKILL.md, and the references which it lists. */
  async function outputOf(
    files: Record<string, string>,
    skillFiles: Record<string, string> = FOLDER,
    place = 'lib/r'
  ) {
    const sources = Object.entries(files).map(([name, text]) => [name, META + text]);
    const folder = Object.entries(skillFiles).map(([name, text]) => [`${place}/${name}`, text]);
    const root = createTempProject(Object.fromEntries([...folder, ...sources]));
    const compiler = createProjectCompiler(root, ['claude']);
    const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));
    expect(errors).toEqual([]);

    const start = '.claude/skills/r/';
    const paths = [...outputs.values()]
      .flatMap((output) => [output, ...(output.additionalFiles ?? [])])
      .filter(({ path }) => path.startsWith(start));
    const text = paths.find(({ path }) => path.endsWith('SKILL.md'))?.content ?? '';
    return {
      copied: [...new Set(paths.map(({ path }) => path.slice(start.length)))]
        .filter((path) => path !== 'SKILL.md')
        .sort((left, right) => left.localeCompare(right)),
      listed: ['a.md', 'refs/b.md'].filter((path) => text.includes(path)),
      hasLicense: text.includes('license: MIT'),
      runs: text.split('run.sh').length - 1,
    };
  }

  it.each<[string, Record<string, string>, string[]]>([
    ['no change', { 'project.prs': IMPORT }, ALL],
    ['a removed path', { 'project.prs': IMPORT + REMOVE }, LEFT],
    [
      'an @override',
      { 'project.prs': `${IMPORT}@override skills.r.references { ["refs/b.md"] }\n` },
      LEFT,
    ],
    [
      'a removed path and another content',
      { 'project.prs': `${IMPORT}${REMOVE}@extend skills.r { content: "New" }\n` },
      LEFT,
    ],
    [
      'a path which a base removed',
      { 'base.prs': IMPORT + REMOVE, 'project.prs': '@inherit ./base\n' },
      LEFT,
    ],
    [
      'a path which a base removed and the project adds',
      {
        'base.prs': IMPORT + REMOVE,
        'project.prs': '@inherit ./base\n@extend skills.r { references: ["a.md"] }\n',
      },
      ALL,
    ],
    [
      'a path which a base with another content removed and the project adds',
      {
        'base.prs': `${IMPORT}${REMOVE}@extend skills.r { content: "New" }\n`,
        'project.prs': '@inherit ./base\n@extend skills.r { references: ["a.md"] }\n',
      },
      ALL,
    ],
    [
      'a path which a base with another content removed and a phase adds',
      {
        'base.prs': `${IMPORT}${REMOVE}@extend skills.r { content: "New" }\n`,
        'ph.prs': '@skills { ph: { description: "d" content: "c" references: ["./a.md"] } }\n',
        'project.prs': '@inherit ./base\n@extend skills {\n  @use ./ph\n}\n',
      },
      ALL,
    ],
    [
      'a path which is removed, added again and has another content in one file',
      {
        'project.prs': `${IMPORT}@extend skills.r { content: "New" }\n${REMOVE}@extend skills.r { references: ["./a.md"] }\n`,
      },
      ALL,
    ],
  ])('should have the files which are left: %s', async (_name, files, copied) => {
    expect(await outputOf(files)).toMatchObject({
      copied,
      listed: copied.filter((path) => path.endsWith('.md')),
      hasLicense: true,
    });
  });

  describe('with a SKILL.md of the project for the same skill', () => {
    const OWN = {
      '.promptscript/skills/r/SKILL.md':
        '---\nname: r\ndescription: Own\nreferences: [a.md, c.md]\n---\n\nOwn\n',
      '.promptscript/skills/r/a.md': 'own a',
      '.promptscript/skills/r/c.md': 'own c',
    };
    const OVERRIDE = '@override skills.r.references { ["c.md"] }\n';

    it.each<[string, string, string, boolean]>([
      ['a base removes it', REMOVE, '@inherit ./base\n', true],
      ['a used file removes it', REMOVE, '@use ./base\n', true],
      ['a base overrides the list', OVERRIDE, '@inherit ./base\n', true],
      [
        'a base removes it and the project another one',
        REMOVE,
        '@inherit ./base\n@extend skills.r { references: ["!refs/b.md"] }\n',
        true,
      ],
      ['the project removes it too', REMOVE, `@inherit ./base\n${REMOVE}`, false],
      ['the project overrides the list too', REMOVE, `@inherit ./base\n${OVERRIDE}`, false],
      ['the project removes it', '', `@inherit ./base\n${REMOVE}`, false],
    ])('should have its own file unless the project removes it: %s', async (...row) => {
      const [, change, entry, isKept] = row;
      const root = createTempProject({
        ...Object.fromEntries(
          Object.entries(FOLDER).map(([name, text]) => [`lib/r/${name}`, text])
        ),
        ...OWN,
        'base.prs': META + IMPORT + change,
        'project.prs': META + entry,
      });

      const { outputs, errors } = await createProjectCompiler(root, ['claude']).compile(
        join(root, 'project.prs')
      );

      expect(errors).toEqual([]);
      const files = [...outputs.values()].flatMap((output) => [
        output,
        ...(output.additionalFiles ?? []),
      ]);
      const contentOf = (name: string): string | undefined =>
        files.find(({ path }) => path === `.claude/skills/r/${name}`)?.content;
      expect(contentOf('a.md')?.trim()).toBe(isKept ? 'own a' : undefined);
      expect(contentOf('c.md')?.trim()).toBe('own c');
      expect(contentOf('SKILL.md')?.includes('a.md')).toBe(isKept);
    });
  });

  const noReference = '@extend skills.r { references: ["!run.sh"] }\n';
  it.each([
    ['of the SKILL.md', IMPORT + noReference],
    [
      'of the SKILL.md with another content',
      `${IMPORT}${noReference}@extend skills.r { content: "New" }\n`,
    ],
  ])('should keep a script which leaves only the references: %s', async (_name, entry) => {
    const { copied, runs } = await outputOf({ 'project.prs': entry }, RUN);

    expect(copied).toEqual(['run.sh', 'scripts/run.sh']);
    expect(runs).toBe(1);
  });

  it('should keep a removed reference which an @extend adds to the scripts', async () => {
    const entry = `${IMPORT}@extend skills.r { references: ["!a.md"] scripts: ["a.md"] }\n`;

    expect((await outputOf({ 'project.prs': entry })).copied).toContain('a.md');
  });

  it('should leave out a file of a skill folder of the project which a base declares', async () => {
    const files = {
      'base.prs': '@skills { r: {} }\n',
      'project.prs': `@inherit ./base\n${REMOVE}`,
    };

    const { copied, listed } = await outputOf(files, FOLDER, '.promptscript/skills/r');

    expect(copied).toEqual(LEFT);
    expect(listed).toEqual(['refs/b.md']);
  });
});
