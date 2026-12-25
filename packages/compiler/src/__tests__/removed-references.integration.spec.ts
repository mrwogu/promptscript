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
const ALL = ['a.md', 'extra.txt', 'refs/b.md'];
const LEFT = ['extra.txt', 'refs/b.md'];

describe('the output of a skill folder whose references change', () => {
  afterEach(removeTempProjects);

  /** The files next to the generated SKILL.md, and the references which it lists. */
  async function outputOf(files: Record<string, string>) {
    const sources = Object.entries(files).map(([name, text]) => [name, META + text]);
    const folder = Object.entries(FOLDER).map(([name, text]) => [`lib/r/${name}`, text]);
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
  ])('should have the files which are left: %s', async (_name, files, copied) => {
    expect(await outputOf(files)).toEqual({
      copied,
      listed: copied.filter((path) => path.endsWith('.md')),
      hasLicense: true,
    });
  });
});
