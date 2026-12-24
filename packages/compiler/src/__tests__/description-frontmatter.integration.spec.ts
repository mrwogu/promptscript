import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const BROKEN = [
  'It\'s "x"',
  String.raw`It's C:\new\q`,
  'one\ntwo',
  'one\rtwo',
  'one\r\ntwo',
  'a\n---\nb',
  'a\n...\nb',
  'a: b',
  'a # b',
  '[x] y',
  '12',
  'true',
];

afterEach(removeTempProjects);

/** Compile one skill, agent, prompt and workflow with the description. */
async function compile(name: string, version: string, description: string) {
  // The source escapes are those of JSON
  const field = `description: ${JSON.stringify(description)}`;
  const root = createTempProject({
    'project.prs': `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@shortcuts {
  "/ask": { prompt: true ${field} content: "Ask." }
  "/flow": { steps: ["a"] ${field} content: "Run." }
}
@skills { s: { ${field} content: "Body." } }
@agents { a: { ${field} content: "Body." } }
`,
  });
  const compiler = createProjectCompiler(root, [{ name, config: { version } }]);
  const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));
  expect(errors).toEqual([]);
  return (path: string): { line: string; value: unknown } => {
    const content = outputs.get(path)?.content ?? '';
    // A raw CR is a line break for other YAML readers, and the CLI writes it as one
    expect(content).not.toContain('\r');
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(content)?.[1] ?? '';
    return {
      line: /^description: .*$/m.exec(frontmatter)?.[0] ?? '',
      value: (parseYaml(frontmatter) as { description?: unknown }).description,
    };
  };
}

const WRITERS = [
  ['claude', 'full', '.claude/skills/s/SKILL.md'],
  ['github', 'full', '.github/skills/s/SKILL.md'],
  ['github', 'full', '.github/prompts/ask.prompt.md'],
  ['github', 'full', '.github/agents/a.md'],
] as const;

describe('descriptions in frontmatter', () => {
  describe.each(WRITERS)('%s %s %s', (name, version, path) => {
    it.each(BROKEN)('keeps the value of %j', async (description) => {
      const read = await compile(name, version, description);

      expect(read(path).value).toBe(description);
    });
  });

  it.each([
    ['claude', '.claude/skills/s/SKILL.md', 'Plain text', "'Plain text'"],
    ['claude', '.claude/skills/s/SKILL.md', "It's here", `"It's here"`],
    ['github', '.github/prompts/ask.prompt.md', String.raw`C:\new`, String.raw`'C:\new'`],
    ['github', '.github/agents/a.md', 'Say "hi"', 'Say "hi"'],
    ['github', '.github/agents/a.md', "It's here", "It's here"],
    ['antigravity', '.agent/workflows/flow.md', 'one', '"one"'],
  ])('writes %s %s %j as before', async (name, path, description, written) => {
    const version = name === 'antigravity' ? 'frontmatter' : 'full';

    const read = await compile(name, version, description);

    expect(read(path)).toEqual({ line: `description: ${written}`, value: description });
  });

  describe.each(['flow', 'ask'])('the antigravity workflow %s', (workflow) => {
    it.each(BROKEN)('keeps the value of %j', async (description) => {
      const read = await compile('antigravity', 'frontmatter', description);

      expect(read(`.agent/workflows/${workflow}.md`).value).toBe(description);
    });
  });

  it.each(['one\ntwo', 'one\rtwo', 'one\r\ntwo', 'a\n---\nb'])(
    'keeps the title and description %j of antigravity rules',
    async (text) => {
      const value = JSON.stringify(text);
      const root = createTempProject({
        'project.prs': `@meta { id: "p" syntax: "1.6.0" name: ${value} }
@identity { """Dev.""" }
@guards { ts: { applyTo: ["**/*.ts"] description: ${value} content: "Use strict." } }
`,
      });
      const compiler = createProjectCompiler(root, [
        { name: 'antigravity', config: { version: 'frontmatter' } },
      ]);

      const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));

      expect(errors).toEqual([]);
      const read = (path: string): unknown =>
        parseYaml(/^---\n([\s\S]*?)\n---\n/.exec(outputs.get(path)?.content ?? '')?.[1] ?? '');
      expect(read('.agent/rules/project.md')).toMatchObject({ title: text });
      expect(read('.agent/rules/ts.md')).toMatchObject({ description: text });
    }
  );
});
