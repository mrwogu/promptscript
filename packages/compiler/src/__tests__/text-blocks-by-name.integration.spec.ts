import { afterAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { createProjectCompiler, removeTempProjects, sharedTempProject } from './temp-project.js';

type Quote = (text: string) => string;

const string: Quote = (text) => `"${text}"`;
const block: Quote = (text) => `"""${text}"""`;

/** The outputs of a project by path, without the time of the compile. */
async function outputs(source: string, target: string, version: string): Promise<string[]> {
  const root = sharedTempProject({
    'project.prs': `@meta { id: "t" syntax: "1.7.0" }\n${source}\n`,
  });
  const compiler = createProjectCompiler(root, [{ name: target, config: { version } }]);
  const result = await compiler.compile(join(root, 'project.prs'));
  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map(
    ({ path, content }) => `${path}\n${content.replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'TIME')}`
  );
}

afterAll(removeTempProjects);

describe('a text block in a field which holds one string', () => {
  const agent = 'description: "d" content: "c"';
  const shortcut = 'description: "d" content: "c"';

  it.each<[string, string, string, (quote: Quote) => string, string]>([
    [
      'isolation of an agent',
      'claude',
      'full',
      (q) => `@agents { a: { ${agent} isolation: ${q('worktree')} } }`,
      'isolation: worktree',
    ],
    [
      'context of a skill',
      'claude',
      'full',
      (q) => `@skills { s: { ${agent} context: ${q('fork')} } }`,
      'context: fork',
    ],
    [
      'fields of a plugin',
      'cursor',
      'full',
      (q) =>
        `@plugins { p: { version: ${q('1.0.0')} source: ${q('npm')} url: ${q('https://u.v')} description: ${q('PD')} skills: [${q('s')}] references: [${q('r')}] } }`,
      '"description": "PD"',
    ],
    [
      'type and mode of a shortcut',
      'github',
      'full',
      (q) => `@shortcuts { "/x": { ${shortcut} type: ${q('prompt')} mode: ${q('agent')} } }`,
      'mode: agent',
    ],
    [
      'steps of a shortcut',
      'antigravity',
      'simple',
      (q) => `@shortcuts { "/x": { ${shortcut} steps: ${q('One')} } }`,
      '1. One',
    ],
    [
      'activation of the guards',
      'antigravity',
      'frontmatter',
      (q) => `@guards { activation: ${q('manual')} }`,
      'activation: "manual"',
    ],
    ...['globs', 'glob', 'files'].map(
      (name): [string, string, string, (quote: Quote) => string, string] => [
        `${name} of the guards`,
        'antigravity',
        'frontmatter',
        (q) => `@guards { ${name}: ${q('**/*.ts')} }`,
        'globs: ["**/*.ts"]',
      ]
    ),
    ...['claude', 'github', 'cursor'].map(
      (target): [string, string, string, (quote: Quote) => string, string] => [
        `a list of globs for ${target}`,
        target,
        'multifile',
        (q) =>
          `@standards { typescript: { a: "Strict" } }\n@guards { globs: [${q('**/*.ts')}, ${q('**/*.test.ts')}] }`,
        '**/*.ts',
      ]
    ),
  ])('should give the same as the string: %s', async (_name, target, version, source, printed) => {
    const expected = await outputs(source(string), target, version);
    expect(expected.join('\n')).toContain(printed);

    expect(await outputs(source(block), target, version)).toEqual(expected);
  });
});
