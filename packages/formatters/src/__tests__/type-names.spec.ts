import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { createAstBuilders } from './ast-builders.js';
import { renderTarget, TARGET_CASES } from './render-targets.js';

const FILE = '/home/someone/project/types.prs';
const { createBlock, createLoc, createProgram } = createAstBuilders(FILE);
const loc = createLoc(1);

const STRING: Value = { type: 'TypeExpression', kind: 'string', loc };
const RANGE: Value = {
  type: 'TypeExpression',
  kind: 'range',
  constraints: { min: 1, max: 5 },
  loc,
};
const ENUM: Value = {
  type: 'TypeExpression',
  kind: 'enum',
  constraints: { options: ['p', 'a "b"'] },
  loc,
};

const SLOT: Value = { type: 'TemplateExpression', name: 'team', loc };

/** Every position a formatter reads, with a type name as the value. */
const values = (value: Value): Record<string, Value> => ({
  flat: value,
  list: [value],
  nested: { deep: { deeper: value } },
});

const program = (blocks: Record<string, Record<string, Value>>): Program =>
  createProgram(
    Object.entries(blocks).map(([name, properties]) =>
      createBlock(name, { type: 'ObjectContent', properties, loc }, 1)
    )
  );

const everywhere = (value: Value): Program =>
  program({
    identity: values(value),
    context: {
      ...values(value),
      languages: [value],
      runtime: value,
      monorepo: { tool: value, packageManager: value },
      architecture: value,
    },
    standards: {
      ...values(value),
      git: { format: value, types: value, extra: value },
      config: { eslint: value, viteRoot: value, extra: value },
      documentation: { verifyBefore: value, extra: value },
      diagrams: { format: value, types: value, extra: value },
      errors: value,
    },
    knowledge: values(value),
    restrictions: { ...values(value), items: [value] },
    examples: { one: { description: value, input: value, output: value } },
    shortcuts: {
      '/flat': value,
      '/full': { description: value, prompt: true, content: value, steps: [value] },
    },
    skills: {
      demo: {
        ...values(value),
        description: value,
        content: value,
        argumentHint: value,
        metadata: { extra: value },
        allowedTools: [value],
      },
    },
    agents: {
      helper: {
        ...values(value),
        description: value,
        content: 'Help.',
        model: value,
        tools: [value],
        mcpServers: { local: { command: value, env: { KEY: value } } },
      },
    },
    guards: {
      globs: [value],
      api: { applyTo: ['src/**'], description: value, content: value, extra: value },
    },
    workflows: { flow: { description: value, steps: [value] } },
    hooks: { check: { event: 'pre-tool-use', command: value, extra: value } },
    mcpServers: { local: { command: value, args: [value], env: { KEY: value } } },
  });

/** The section keys only, which every target prints as text. */
const standards = program({
  standards: {
    flat: STRING,
    list: [ENUM],
    code: { min: RANGE },
    nested: { deep: { deeper: ENUM } },
  },
  restrictions: { limit: RANGE },
  knowledge: { kind: ENUM },
});

describe('a type name as a value', () => {
  it.each(TARGET_CASES)('$name $version never prints its node', ({ name, version }) => {
    for (const value of [STRING, RANGE, ENUM, SLOT]) {
      const output = renderTarget(name, everywhere(value), { version });

      expect(output).not.toMatch(/TypeExpression|TemplateExpression|\[object Object\]/);
      expect(output).not.toContain(FILE);
    }
  });

  it.each(TARGET_CASES)('$name $version prints the text of the source', ({ name, version }) => {
    const output = renderTarget(name, standards, { version });

    expect(output).toMatch(/^- string$/m);
    expect(output).toMatch(/^- enum\("p", "a \\"b\\""\)$/m);
    expect(output).toMatch(/^- (?:min|Min): range\(1\.\.5\)$/m);
    expect(output).toMatch(/^- deep: deeper: enum\("p", "a \\"b\\""\)$/im);
    expect(output).toMatch(/^- (?:limit|Limit): range\(1\.\.5\)$/m);
    expect(output).toMatch(/^- (?:kind|Kind): enum\("p", "a \\"b\\""\)$/m);
  });
});
