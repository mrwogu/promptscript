import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const GLOBS = ['**/a"b.ts', String.raw`**\c.ts`, '**/d\n---\ne.ts', '**/*.{ts,tsx}'];

afterEach(removeTempProjects);

describe('globs in the frontmatter of rule files', () => {
  it.each([
    ['claude', '.claude/rules/ts.md', 'paths', 'full'],
    ['github', '.github/instructions/ts.instructions.md', 'applyTo', 'full'],
    ['cursor', '.cursor/rules/ts.mdc', 'globs', 'full'],
    ['antigravity', '.agent/rules/project.md', 'globs', 'frontmatter'],
  ])('keep their value for %s', async (name, path, key, version) => {
    // The source escapes are those of JSON
    const list = GLOBS.map((glob) => JSON.stringify(glob)).join(', ');
    const guards =
      name === 'antigravity'
        ? `activation: "glob"\n  globs: [${list}]`
        : `ts: { applyTo: [${list}], content: "Use strict." }`;
    const root = createTempProject({
      'project.prs': `@meta { id: "p" syntax: "1.6.0" }\n@identity { """Dev.""" }\n@guards {\n  ${guards}\n}\n`,
    });
    const compiler = createProjectCompiler(root, [{ name, config: { version } }]);

    const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));

    expect(errors).toEqual([]);
    const content = outputs.get(path)?.content ?? '';
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(content)?.[1] ?? '';
    expect(parseYaml(frontmatter)).toMatchObject({ [key]: GLOBS });
  });
});
