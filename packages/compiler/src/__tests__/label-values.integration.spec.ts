import { afterAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const TARGETS = Object.keys(BUILTIN_FORMATTERS);
/** The prompt targets write an array as nested items. */
const isPrompt = (name: string): boolean => name === 'bundle' || name === 'prompt-text';

/** A list which is deeper than the last line of its text. */
const list = (name: string): string =>
  `"""\n    - ${name} a\n      - ${name} b\n    - ${name} c\n  End.\n"""`;

/** The list on lines of its own, with its levels. */
const written = (name: string): RegExp =>
  new RegExp(`[:,;](?:\\*\\*)?\\n( *)- ${name} a\\n\\1 {2}- ${name} b\\n\\1- ${name} c\\n *End\\.`);

async function compile(blocks: string, name: string, version = 'full'): Promise<string> {
  const source = [
    '@meta { id: "labels" syntax: "1.6.0" }',
    '@identity { """You are a developer.""" }',
    blocks,
    '@prompts { r: { description: "R" compose: [identity, context, standards] user: "Hi" } }',
  ].join('\n');
  const root = createTempProject({ 'project.prs': source });
  const compiler = createProjectCompiler(root, [{ name, config: { version } }]);
  const result = await compiler.compile(join(root, 'project.prs'));
  expect(result.errors).toEqual([]);
  const contents = [...result.outputs.values()].map(({ content }) => content);
  if (name !== 'bundle') return contents.join('\n');
  return contents
    .map((content) => JSON.parse(content) as { messages?: { content: string }[] })
    .flatMap(({ messages = [] }) => messages.map((message) => message.content))
    .join('\n');
}

afterAll(removeTempProjects);

describe('a block as the value of a known field', () => {
  it.each(TARGETS)('starts below its label in @standards for %s', async (name) => {
    const output = await compile(
      `@context { project: "P" }\n@standards {\n  git: { scope: ${list('Scope')} types: ["feat", ${list('Type')}] }\n` +
        `  config: { eslint: ${list('Lint')} viteRoot: ${list('Vite')} }\n` +
        `  diagrams: { types: ["flow", ${list('Diagram')}] }\n}`,
      name
    );

    expect(output).toMatch(written('Scope'));
    expect(output).toMatch(written('Lint'));
    expect(output).toMatch(written('Vite'));
    if (isPrompt(name)) return;
    expect(output).toMatch(written('Diagram'));
    // GitHub and Antigravity write the types as inline code
    if (name !== 'github' && name !== 'antigravity') expect(output).toMatch(written('Type'));
  });

  it.each(TARGETS)('starts below its label as a heading for %s', async (name) => {
    const output = await compile(
      `@context { runtime: "Node" }\n@standards { git: { scope: """\n# Scope\nOne.\n""" } config: { eslint: """\n# Lint\nTwo.\n""" } }`,
      name
    );

    expect(output).toMatch(/scope:\n *# Scope\n *One\./i);
    expect(output).toMatch(/eslint:\n *# Lint\n *Two\./i);
  });

  // GitHub and Antigravity write the format as the text of a link
  it.each(TARGETS.filter((name) => name !== 'github' && name !== 'antigravity'))(
    'starts below the label of the commit format for %s',
    async (name) => {
      const output = await compile(
        `@context { project: "P" }\n@standards { git: { format: ${list('Format')} } }`,
        name
      );

      expect(output).toMatch(written('Format'));
    }
  );

  it.each(TARGETS.filter((name) => !isPrompt(name)))(
    'starts on its own line in the tech stack for %s',
    async (name) => {
      const output = await compile(
        `@context { languages: ["TypeScript", ${list('Lang')}] runtime: ${list('Run')} }\n@standards { a: "b" }`,
        name
      );

      expect(output).toMatch(written('Lang'));
      expect(output).toMatch(/- Run a\n *- Run b\n *- Run c/);
      expect(output).not.toMatch(/[:,.](?:\*\*)? +- Run a/);
    }
  );

  it('does not take in the next label for antigravity', async () => {
    const output = await compile(
      `@context { techStack: ${list('Stack')} frameworks: ${list('Frame')} runtime: "Node" monorepo: { tool: ${list('Tool')} } }\n@standards { a: "b" }`,
      'antigravity'
    );

    expect(output).toMatch(written('Stack'));
    expect(output).toMatch(written('Frame'));
    expect(output).toMatch(written('Tool'));
    expect(output).toMatch(/End\.\n\n\*\*Runtime:\*\* Node\n\*\*Monorepo:\*\*\n/);
  });

  it('starts below the name of a command for antigravity', async () => {
    const output = await compile(
      `@context { a: "b" }\n@standards { a: "b" }\n@shortcuts { "/go": ${list('Go')} }`,
      'antigravity'
    );

    expect(output).toMatch(written('Go'));
  });

  it('starts below its label in a rule of the code style for claude', async () => {
    const output = await compile(
      `@context { a: "b" }\n@standards { typescript: { strictMode: true exports: true } naming: { files: ${list('File')} } }\n@guards { globs: ["**/*.ts"] }`,
      'claude'
    );

    expect(output).toContain(
      '- Strict TypeScript, no `any` types\n- Named exports only\n- Files:\n'
    );
    expect(output).toMatch(written('File'));
  });

  it('starts below its label in the configuration files of the context for cursor', async () => {
    const output = await compile(
      `@context { "configuration-files": { a: [${list('Conf')}, "x"] b: { c: ${list('Key')} } } }\n@standards { a: "b" }`,
      'cursor'
    );

    expect(output).toMatch(written('Conf'));
    expect(output).toMatch(written('Key'));
  });
});

describe('a value of one line of a known field', () => {
  it.each(TARGETS)('stays behind its label for %s', async (name) => {
    const output = await compile(
      `@context { languages: ["TypeScript", "Go"] }\n@standards { git: { scope: "- name" } config: { eslint: "base" viteRoot: "dir" } diagrams: { types: ["flow", "state"] } }`,
      name
    );

    expect(output).toMatch(/scope: - name$/im);
    expect(output).toMatch(/eslint: base/i);
    expect(output).toMatch(/vite ?root: dir/i);
    if (isPrompt(name)) return;
    expect(output).toContain('TypeScript, Go');
    expect(output).toContain('flow, state');
  });
});
