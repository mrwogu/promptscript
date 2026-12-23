import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import type { CompilerOptions } from '../types.js';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

type FormatterEntry = NonNullable<CompilerOptions['formatters']>[number];

const SOURCE = `@meta { id: "type-names" syntax: "1.6.0" }
@identity { """You are a dev.""" }
@context { x: string runtime: number deep: { v: "v" er: { v: "v" r: range(1..5) } } }
@standards {
  x: string
  code: { z: range(1..5), e: enum("p", "q") }
  nested: { v: "v" deep: { v: "v" er: enum("p", "q") } }
  git: { v: "v" format: string }
  config: { v: "v" eslint: string }
  documentation: { v: "v" a: boolean }
  diagrams: { v: "v" format: string }
}
@knowledge { k: string n: { v: "v" d: enum("p", "q") } }
@restrictions { r: range(-1..5) }
@guards { g: { applyTo: ["src/**"] description: "D" content: number } }
@agents { helper: { description: "Helps" content: "Help." model: string } }
@skills { demo: { description: "D" content: number metadata: { v: "v" a: string } } }
@prompts { reply: { description: "Reply" compose: [context, standards, knowledge] user: "Hi" } }
`;

const CASES = [
  ...Object.keys(BUILTIN_FORMATTERS).flatMap((name) =>
    [undefined, 'full'].map(
      (version) => [`${name} ${version ?? 'default'}`, { name, version }] as const
    )
  ),
  ['factory split', { name: 'factory', version: 'multifile', rulesMode: 'split' }] as const,
];

afterEach(removeTempProjects);

/** Every file of a target, and the directory of the source. */
async function compile(
  name: string,
  config: Record<string, unknown>
): Promise<{ root: string; output: string }> {
  const root = createTempProject({ '.promptscript/project.prs': SOURCE });
  const entry = { name, config } as FormatterEntry;
  const result = await createProjectCompiler(root, [entry]).compile(
    `${root}/.promptscript/project.prs`
  );

  expect(result.errors).toEqual([]);
  return { root, output: [...result.outputs.values()].map((file) => file.content).join('\n') };
}

describe('type names as values', () => {
  it.each(CASES)('%s prints no node and no local path', async (_label, { name, ...config }) => {
    const { root, output } = await compile(name, config);

    expect(output).not.toBe('');
    expect(output).not.toMatch(/TypeExpression|\[object Object\]/);
    expect(output).not.toContain(root);
  });

  it('prints the text of the source at every level', async () => {
    const { output } = await compile('claude', {});

    expect(output).toContain('- string\n');
    expect(output).toContain('- z: range(1..5)\n- e: enum("p", "q")');
    expect(output).toContain('- deep: v: v, er: enum("p", "q")');
    expect(output).toMatch(/- [Rr]: range\(-1\.\.5\)/);
  });

  it.each(['bundle', 'prompt-text'])('%s has the same text in the system message', async (name) => {
    const { output } = await compile(name, {});
    const text = output.replaceAll(String.raw`\"`, '"').replaceAll(String.raw`\n`, '\n');

    expect(text).toContain('- x: string\n- runtime: number\n');
    expect(text).toContain('    - r: range(1..5)\n');
    expect(text).toContain('- code:\n  - z: range(1..5)\n  - e: enum("p", "q")\n');
    expect(text).toContain('- k: string\n');
  });
});
