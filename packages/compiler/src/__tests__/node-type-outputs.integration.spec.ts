import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { FormatterRegistry } from '@promptscript/formatters';
import { Resolver } from '@promptscript/resolver';
import { createValidator } from '@promptscript/validator';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';

/** A project with a map in each block, which has a field called `type`. */
const files = (type: string): Record<string, string> => ({
  'base.prs': `@meta { id: "base" syntax: "1.6.0" params: { team: string } }
@identity { """You help.""" }
@context { service: { type: "${type}" owner: "{{team}}" note: """Noted.""" } }
@standards {
  code: { type: "${type}" naming: """kebab""" }
  testing: [{ type: "${type}" tool: "vitest" }]
  git: { type: "${type}" format: "Conventional" }
  documentation: { type: "${type}" inline: true }
  diagrams: { type: "${type}" format: "Mermaid" }
}
@knowledge { api: { type: "${type}" style: "REST" kind: "public" name: "Orders" } }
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
  const { ast } = await new Resolver({
    registryPath: root,
    projectRoot: root,
    localPath: join(root, '.promptscript'),
  }).resolve(entry);
  if (!ast) throw new Error('No program');

  const written: Record<string, string> = {};
  for (const name of FormatterRegistry.list()) {
    for (const version of ['simple', 'multifile', 'full']) {
      const main = FormatterRegistry.get(name)?.format(ast, { version });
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

const NODE_TYPES = [
  'TextContent',
  'ObjectContent',
  'ArrayContent',
  'MixedContent',
  'TypeExpression',
  'TemplateExpression',
];

describe('the outputs for maps with a field called type', () => {
  it.each(NODE_TYPES)(
    'should be the same for "%s" as for any other value',
    async (type) => {
      const expected = await outputs('OtherKind');

      expect(Object.values(expected).join()).toContain('Review the code.');
      expect(await outputs(type)).toEqual(expected);
    },
    60_000
  );
});

/** A project with a finding in each map, which has a field called `type`. */
const FINDINGS = (type: string): string => `${META}
@identity { """You help.""" }
@skills {
  missing: { type: "${type}" description: "d" content: "c" requires: ["nope"] }
  own: { type: "${type}" description: "d" content: "c" requires: ["own"] }
  one: { type: "${type}" description: "d" content: "c" requires: ["two"] }
  two: { type: "${type}" description: "d" content: "c" requires: ["one"] }
  fields: {
    type: "${type}"
    description: "d"
    content: "c"
    params: { type: "${type}" size: { type: "enum" } kind: { type: "${type}" } }
    inputs: { type: "${type}" size: { type: "enum" } kind: { type: "${type}" } }
    outputs: { type: "${type}" size: { type: "enum" } kind: { type: "${type}" } }
    examples: { type: "${type}" first: { type: "${type}" output: "o" } }
  }
}
@guards {
  a: { type: "${type}" applyTo: ["*.ts"] content: "c" requires: ["nope"] }
}
@examples { second: { type: "${type}" input: "i" } }
`;

/** The findings of the rules. */
async function findings(type: string): Promise<string[]> {
  const root = createTempProject({ 'project.prs': FINDINGS(type) });
  const resolver = new Resolver({ registryPath: root, projectRoot: root });
  const { ast } = await resolver.resolve(join(root, 'project.prs'));
  if (!ast) throw new Error('No program');
  return createValidator()
    .validate(ast)
    .all.map(({ ruleId, message }) => `${ruleId} ${message.replaceAll(type, 'TYPE')}`);
}

describe('the findings for maps with a field called type', () => {
  it.each(NODE_TYPES)('should be the same for "%s" as for any other value', async (type) => {
    const expected = await findings('OtherKind');

    const rules = expected.map((finding) => finding.split(' ')[0]);
    expect(new Set(rules)).toEqual(new Set(['PS015', 'PS016', 'PS017', 'PS023', 'PS024']));
    expect(await findings(type)).toEqual(expected);
  });
});
