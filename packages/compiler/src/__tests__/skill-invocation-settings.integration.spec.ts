import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const TARGETS = ['codex', 'factory', 'opencode', 'windsurf'];
const HIDDEN = '{ disableModelInvocation: true userInvocable: false }';
const SHOWN = '{ disableModelInvocation: false userInvocable: true }';

const skillMd = (...lines: string[]): string =>
  ['---', 'name: y', 'description: d', ...lines, '---', '', 'Body.', ''].join('\n');

afterEach(removeTempProjects);

/** The settings in the skill file of each target. */
async function settings(files: Record<string, string>, body: string): Promise<string[][]> {
  const root = createTempProject({
    ...files,
    'project.prs': `@meta { id: "t" syntax: "1.7.0" }\n${body}\n`,
  });
  const compiler = createProjectCompiler(
    root,
    TARGETS.map((name) => ({ name, config: { version: 'full' } }))
  );
  const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));
  expect(errors).toEqual([]);
  const skills = [...outputs].filter(([path]) => path.endsWith('skills/y/SKILL.md'));
  expect(skills).toHaveLength(TARGETS.length);
  // Both read the setting in another place than the common fields
  if (body.includes(HIDDEN)) {
    expect(outputs.has('.agents/skills/y/agents/openai.yaml')).toBe(true);
    expect(outputs.get('.windsurf/skills/y/SKILL.md')?.content).toContain('triggers: [user]');
  }
  return skills.map(([, { content }]) =>
    content
      .split('\n')
      .filter((line) => /^(?:user-invocable|disable-model-invocation):/.test(line))
      .sort((a, b) => a.localeCompare(b))
  );
}

describe('the invocation settings of a .prs file for a skill with a SKILL.md', () => {
  it.each<[string, string, string, (setting: string) => string]>([
    ['local', '.promptscript/skills/y/SKILL.md', '', (setting) => `@skills { y: ${setting} }`],
    [
      'imported',
      'imp/y/SKILL.md',
      '@use ./imp/y/SKILL.md\n',
      (setting) => `@extend skills.y ${setting}`,
    ],
  ])('should win over a %s file for each target', async (_name, path, use, body) => {
    const hiddenFile = skillMd('disable-model-invocation: true', 'user-invocable: false');
    const quoted = skillMd('disable-model-invocation: "true"', 'user-invocable: "false"');

    const added = await settings({ [path]: skillMd() }, use + body(HIDDEN));
    const unquoted = await settings({ [path]: quoted }, use + body(HIDDEN));
    const replaced = await settings({ [path]: hiddenFile }, use + body(SHOWN));

    const hidden = ['disable-model-invocation: true', 'user-invocable: false'];
    const shown = ['disable-model-invocation: false', 'user-invocable: true'];
    expect(added).toEqual(TARGETS.map(() => hidden));
    expect(unquoted).toEqual(TARGETS.map(() => hidden));
    expect(replaced).toEqual(TARGETS.map(() => shown));
  });

  it.each([
    ['one mapping', '{ name: y, description: d }'],
    ['an end marker', 'name: y\ndescription: d\n...'],
  ])('should win over a file whose frontmatter has %s', async (_name, frontmatter) => {
    const file = `---\n${frontmatter}\n---\n\nBody.\n`;

    const added = await settings(
      { '.promptscript/skills/y/SKILL.md': file },
      `@skills { y: ${HIDDEN} }`
    );

    expect(added).toEqual(
      TARGETS.map(() => ['disable-model-invocation: true', 'user-invocable: false'])
    );
  });
});
