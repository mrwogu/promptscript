import { describe, expect, it } from 'vitest';
import { BrowserCompiler } from '../compiler.js';
import { VirtualFileSystem } from '../virtual-fs.js';

/** The whole feature is checked with both compilers in a spec of the CLI. */
async function compile(
  source: string,
  targets: string[],
  requiredGuards: string[] = [],
  projectTargets: { name: string }[] = []
) {
  const fs = new VirtualFileSystem({
    'base.prs': `@meta { id: "base" syntax: "1.8.0" }
@skills { s: { description: "S" content: "Do." onlyFor: ["claude"] } }`,
    'project.prs': `@meta { id: "t" syntax: "1.8.0" }\n@inherit ./base\n${source}`,
  });
  const compiler = new BrowserCompiler({
    fs,
    formatters: targets,
    validator: { requiredGuards, targets: projectTargets },
  });
  const { outputs, errors, warnings } = await compiler.compile('project.prs');
  return { paths: [...outputs.keys()], errors, warnings };
}

describe('onlyFor in the browser', () => {
  it('writes the skill only for its targets', async () => {
    const { paths, errors } = await compile('', ['claude', 'codex']);

    expect(errors).toEqual([]);
    expect(paths).toContain('.claude/skills/s/SKILL.md');
    expect(paths).not.toContain('.agents/skills/s/SKILL.md');
  });

  it('warns about a target of the project which this compile leaves out', async () => {
    const { warnings } = await compile(
      '@extend skills.s { onlyFor: ["codex"] }',
      ['codex'],
      [],
      [{ name: 'codex' }, { name: 'amp' }]
    );

    expect(warnings.map(({ message }) => message)).toEqual([
      expect.stringContaining("'amp' reads '.agents/skills/s/SKILL.md' too"),
    ]);
  });

  it('replaces the list, and warns about a target which reads the file too', async () => {
    const { paths, warnings } = await compile('@extend skills.s { onlyFor: ["codex"] }', [
      'claude',
      'codex',
      'amp',
    ]);

    expect(paths).toContain('.agents/skills/s/SKILL.md');
    expect(paths).not.toContain('.claude/skills/s/SKILL.md');
    expect(warnings.map(({ ruleName }) => ruleName)).toContain('only-for-shared-file');
  });

  it('knows its targets when it checks a required guard', async () => {
    const { errors } = await compile(
      '@guards { g: { applyTo: ["a/**"] content: "G." onlyFor: ["claude"] } }',
      ['claude', 'codex'],
      ['g']
    );

    expect(errors.map(({ code }) => code)).toEqual(['PS004']);
  });
});
