import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { FormatterRegistry } from '@promptscript/formatters';
import { Resolver } from '@promptscript/resolver';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';

/** A project with a map in each block, which has a field called `type`. */
const files = (type: string): Record<string, string> => ({
  'base.prs': `@meta { id: "base" syntax: "1.6.0" params: { team: string } }
@identity { """You help.""" }
@context { service: { type: "${type}" owner: "{{team}}" } }
@standards {
  code: { type: "${type}" naming: "kebab" }
  testing: [{ type: "${type}" tool: "vitest" }]
  git: { type: "${type}" format: "Conventional" }
  documentation: { type: "${type}" inline: true }
  diagrams: { type: "${type}" format: "Mermaid" }
}
@knowledge { api: { type: "${type}" style: "REST" } }
@shortcuts {
  "/review": { type: "${type}" description: "Review" content: """Review the code.""" }
  "/ask": { type: "${type}" description: "Ask" prompt: true content: """Ask first.
Then write.""" }
}
@guards {
  low: { type: "${type}" applyTo: ["*.ts"] description: "Low" content: "Low rule" }
  top: { type: "${type}" applyTo: ["*.md"] description: "Top" requires: ["low"] content: "Top rule" }
}
@examples { one: { type: "${type}" description: "One" input: "in" output: "out" } }
@agents {
  helper: {
    type: "${type}"
    description: "Helps"
    content: """Help."""
    tools: ["Read"]
    targets: { claude: { type: "${type}" model: "opus" } factory: { tools: ["Execute"] } }
  }
}
@skills {
  s: {
    type: "${type}"
    description: "Skill"
    content: """Do it."""
    params: { type: "${type}" language: "go" }
    metadata: { type: "${type}" owner: "docs" }
    examples: { one: { type: "${type}" input: "i" output: "o" } }
  }
}
`,
  'project.prs': `${META}
@inherit ./base(team: "Docs")
@extend context.service { region: "eu" }
@extend standards.code { files: "short" }
@extend skills.s.metadata { level: "high" }
@extend skills.s { license: "MIT" }
`,
});

/** What each formatter writes in each of its versions, by formatter, version and path. */
async function outputs(type: string): Promise<Record<string, string>> {
  const root = createTempProject(files(type));
  const entry = join(root, 'project.prs');
  const compiled = await createProjectCompiler(root, [{ name: 'claude' }]).compile(entry);
  expect(compiled.errors).toEqual([]);
  const { canonicalAst } = await new Resolver({
    registryPath: root,
    projectRoot: root,
    localPath: join(root, '.promptscript'),
  }).resolve(entry);
  if (!canonicalAst) throw new Error('No program');

  const written: Record<string, string> = {};
  for (const name of FormatterRegistry.list()) {
    for (const version of ['simple', 'multifile', 'full']) {
      const main = FormatterRegistry.get(name)?.format(canonicalAst, { version });
      for (const output of main ? [main, ...(main.additionalFiles ?? [])] : []) {
        written[`${name} ${version} ${output.path}`] = output.content
          .replaceAll(type, 'TYPE')
          .replaceAll(root, 'ROOT');
      }
    }
  }
  return written;
}

afterEach(removeTempProjects);

describe('the outputs for maps with a field called type', () => {
  it.each([
    'TextContent',
    'ObjectContent',
    'ArrayContent',
    'MixedContent',
    'TypeExpression',
    'TemplateExpression',
  ])('should be the same for "%s" as for any other value', async (type) => {
    const expected = await outputs('OtherKind');

    expect(Object.values(expected).join()).toContain('Review the code.');
    expect(await outputs(type)).toEqual(expected);
  });
});
