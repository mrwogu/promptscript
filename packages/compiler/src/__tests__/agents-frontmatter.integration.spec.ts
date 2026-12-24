import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

async function compileAgentsFile(meta: string, version = 'full'): Promise<string> {
  const root = createTempProject({
    'project.prs': `@meta {\n  id: "p"\n  syntax: "1.6.0"\n${meta}\n}\n\n@identity {\n  """\n  Dev.\n  """\n}\n`,
  });
  // A variable, since the compiler type of a target config does not list the option
  const config = { version, agentsFrontmatter: 'experimental' };
  const compiler = createProjectCompiler(root, [{ name: 'codex', config }]);
  const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));
  expect(errors).toEqual([]);
  return outputs.get('AGENTS.md')!.content;
}

const frontmatter = (content: string): unknown =>
  parseYaml(/^---\n([\s\S]*?)\n---\n/.exec(content)![1]!);

afterEach(removeTempProjects);

describe('AGENTS.md frontmatter from parsed source', () => {
  it.each(['simple', 'multifile', 'full'])('starts the %s output', async (version) => {
    const content = await compileAgentsFile(
      '  description: "A: \\"quoted\\" # text"\n  tags: [frontend, "Web UI", "web-ui"]',
      version
    );

    expect(frontmatter(content)).toEqual({
      description: 'A: "quoted" # text',
      tags: ['frontend', 'web-ui'],
    });
  });

  it('reads text blocks', async () => {
    const content = await compileAgentsFile(
      '  description: """\n    First line\n    --- second\n  """\n  tags: ["""Data"""]'
    );

    expect(frontmatter(content)).toEqual({
      description: 'First line\n--- second',
      tags: ['data'],
    });
  });

  it.each([
    ['U+007F', '\u007f', String.raw`\u007f`],
    ['U+0085', '\u0085', String.raw`\u0085`],
  ])('escapes %s in the description', async (_name, char, escaped) => {
    const content = await compileAgentsFile(`  description: "a${char}b"`);

    expect(content).toContain(`description: "a${escaped}b"`);
    expect(frontmatter(content)).toEqual({ description: `a${char}b` });
  });

  it('cuts a long description at 200 characters', async () => {
    const content = await compileAgentsFile(`  description: "${'😀'.repeat(201)}"`);

    expect(frontmatter(content)).toEqual({ description: '😀'.repeat(200) });
  });

  it('writes no frontmatter without a description or tags', async () => {
    const content = await compileAgentsFile('  team: "a"');

    expect(content).not.toMatch(/^---/);
  });
});
