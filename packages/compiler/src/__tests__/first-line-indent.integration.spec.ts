import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const META = '@meta { id: "indent" syntax: "1.5.0" }';

/** A text block that starts with indented code. */
const code = (name: string): string =>
  ['"""', `        ${name}1;`, `        ${name}2;`, '', `    About ${name}.`, '  """'].join('\n');
const written = (name: string): string => `    ${name}1;\n    ${name}2;\n\nAbout ${name}.`;

async function compile(files: Record<string, string>, target: string): Promise<string> {
  const root = createTempProject(files);
  const compiler = createProjectCompiler(root, [{ name: target, config: { version: 'full' } }]);
  const result = await compiler.compile(join(root, 'project.prs'));
  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map(({ content }) => content).join('\n');
}

afterEach(removeTempProjects);

describe('code on the first line of a text block', () => {
  it.each(['claude', 'gemini', 'cursor', 'codex', 'factory'])(
    'should keep its indent in the context for %s',
    async (target) => {
      const files = { 'project.prs': `${META}\n@context {\n  ${code('ctx')}\n}\n` };

      expect(await compile(files, target)).toContain(written('ctx'));
    }
  );

  it.each(['claude', 'github', 'factory', 'opencode', 'cursor'])(
    'should keep its indent in a command for %s',
    async (target) => {
      const source = `${META}\n@shortcuts {\n  "/go": { prompt: true, description: "Go", content: ${code('cmd')} }\n}\n`;

      expect(await compile({ 'project.prs': source }, target)).toContain(written('cmd'));
    }
  );

  it.each(['claude', 'github', 'factory', 'opencode', 'codex'])(
    'should keep its indent in a skill for %s',
    async (target) => {
      const source = `${META}\n@skills {\n  deploy: { description: "Deploy", content: ${code('skill')} }\n}\n`;

      expect(await compile({ 'project.prs': source }, target)).toContain(written('skill'));
    }
  );

  it('should not change a fence of a skill with a deeper closer', async () => {
    const body = '```\nls\n    ```\n  - a';
    const source = `${META}\n@skills {\n  s: { description: "S", content: """\n${body}\n""" }\n}\n`;

    expect(await compile({ 'project.prs': source }, 'claude')).toContain(body);
  });

  it('should keep its indent when texts are merged', async () => {
    const files = {
      'base.prs': `@meta { id: "base" syntax: "1.5.0" }\n@context {\n  ${code('base')}\n}\n`,
      'project.prs': `${META}\n@use ./base\n@context {\n  ${code('own')}\n}\n@extend context {\n  ${code('more')}\n}\n`,
    };

    const text = await compile(files, 'claude');

    expect(text).toContain(written('base'));
    expect(text).toContain(written('own'));
    expect(text).toContain(written('more'));
  });

  it.each(['claude', 'github', 'gemini', 'factory', 'cursor', 'antigravity'])(
    'should not write it inside a one-line summary for %s',
    async (target) => {
      const source = `${META}\n@shortcuts {\n  "/text": ${code('text')}\n  "/body": { content: ${code('body')} }\n}\n`;

      const text = await compile({ 'project.prs': source }, target);

      expect(text).toContain('body1;');
      expect(text).not.toMatch(/\/(?:text|body).* {4}(?:text|body)1;/);
    }
  );

  it.each(['claude', 'github', 'factory', 'opencode', 'cursor', 'antigravity'])(
    'should not start a description with it for %s',
    async (target) => {
      const source = [
        META,
        `@skills {\n  deploy: { description: ${code('skill')}, content: "Deploy." }\n}`,
        `@agents {\n  helper: { description: ${code('agent')}, content: "Help." }\n}`,
        `@shortcuts {\n  "/go": { prompt: true, description: ${code('cmd')}, content: "Go." }\n}`,
        `@guards {\n  web: { applyTo: ["src/**"], description: ${code('guard')}, content: "Web." }\n}`,
      ].join('\n');

      const text = await compile({ 'project.prs': source }, target);

      expect(text).toMatch(/(?:skill|agent|cmd|guard)1;/);
      expect(text).not.toMatch(/ {4}(?:skill|agent|cmd|guard)1;/);
    }
  );
});

/** The messages of a bundle, or the output as written. */
function textIn(output: string, target: string): string {
  if (target !== 'bundle') return output;
  const files = output.split(/\n(?=\{)/).map((file) => JSON.parse(file) as unknown);
  const isPrompt = (file: unknown): file is { messages: { content: string }[] } =>
    typeof file === 'object' && file !== null && 'messages' in file;
  return files
    .filter(isPrompt)
    .flatMap(({ messages }) => messages.map((m) => m.content))
    .join('\n');
}

describe('the indentation of a list in a text block', () => {
  const targets = ['claude', 'github', 'cursor', 'factory', 'antigravity', 'prompt-text', 'bundle'];
  // A target can move a list as a whole, so its levels count from the first item
  const lists: [string, string[], RegExp][] = [
    [
      'a first item deeper than the last line',
      ['    - Build', '      - Test', '    - Ship', '  End.'],
      /^( *)- Build\n\1 {2}- Test\n\1- Ship\n+End\.$/m,
    ],
    [
      'a first item with a fence',
      ['    - ```make', '      all:', '      ```', '    - Ship', '  End.'],
      /^( *)- ```make\n\1 {2}all:\n\1 {2}```\n\1- Ship\n+End\.$/m,
    ],
    ['a tab below spaces', ['  - Build', '', '\tText.'], /^- Build\n\n {2}Text\.$/m],
    [
      'a recipe below spaces',
      ['  - Build', '', '\t```make', '\tall:', '\t\tgo', '\t```'],
      /^- Build\n\n {2}```make\n {2}all:\n {2}\tgo\n {2}```$/m,
    ],
  ];

  it.each(targets.flatMap((target) => lists.map((list) => [target, ...list] as const)))(
    'should be kept in %s for %s',
    async (target, _name, lines, expected) => {
      const source = [
        '@meta { id: "indent" syntax: "1.6.0" }',
        '@identity { """You are a developer.""" }',
        `@context {\n"""\n${lines.join('\n')}\n"""\n}`,
        '@prompts { r: { description: "R" compose: [context] user: "Hi" } }',
      ].join('\n');

      const output = await compile({ 'project.prs': source }, target);

      expect(textIn(output, target)).toMatch(expected);
    }
  );

  const blocks = ['context', 'knowledge', 'standards: code', 'restrictions'];

  it.each(targets.flatMap((target) => blocks.map((block) => [target, block] as const)))(
    'should be kept below the label of a field in %s for @%s',
    async (target, block) => {
      const [name, field] = block.split(': ');
      const notes = 'notes: """\n    - Build\n      - Test\n    - Ship\n  End.\n"""';
      const source = [
        '@meta { id: "indent" syntax: "1.6.0" }',
        '@identity { """You are a developer.""" }',
        `@${name} {\n${field ? `${field}: { ${notes} }` : notes}\n}`,
        `@prompts { r: { description: "R" compose: [${name}] user: "Hi" } }`,
      ].join('\n');

      const output = await compile({ 'project.prs': source }, target);

      expect(textIn(output, target)).toMatch(
        /notes:\n( +)- Build\n\1 {2}- Test\n\1- Ship\n +End\.$/im
      );
    }
  );

  it.each(
    targets.flatMap((target) => [
      [target, 'heading', '## Rules\nText.', /notes:\n( +)## Rules\n\1Text\.$/im],
      [target, 'table', '| a | b |\n| - | - |', /notes:\n\n( +)\| a \| b \|\n\1\| -+ \| -+ \|$/im],
      [target, 'thematic break', '---\nText.', /notes:\n\n( +)---\n\1Text\.$/im],
      [target, 'quote', '> a\n> b', /notes:\n( +)> a\n\1> b$/im],
    ])
  )('should start below the label of a field in %s for a %s', async (target, _name, text, want) => {
    const source = [
      '@meta { id: "indent" syntax: "1.6.0" }',
      '@identity { """You are a developer.""" }',
      `@context {\n  notes: """\n${text}\n"""\n}`,
      '@prompts { r: { description: "R" compose: [context] user: "Hi" } }',
    ].join('\n');

    const output = await compile({ 'project.prs': source }, target);

    expect(textIn(output, target)).toMatch(want);
  });
});
