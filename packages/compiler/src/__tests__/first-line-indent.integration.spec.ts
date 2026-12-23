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
