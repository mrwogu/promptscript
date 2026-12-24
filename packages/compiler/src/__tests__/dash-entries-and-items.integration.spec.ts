import { afterAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { Compiler } from '../compiler.js';
import { createTempProject, removeTempProjects } from './temp-project.js';

afterAll(removeTempProjects);

/** Compile one project through the parser, for one target. */
async function compileFiles(body: string, target: string): Promise<Map<string, string>> {
  const source = `@meta { id: "p" syntax: "1.6.0" }\n@identity { """Dev.""" }\n${body}\n`;
  const directory = createTempProject({ 'project.prs': source });
  const compiler = new Compiler({
    resolver: { registryPath: directory, projectRoot: directory, cache: false },
    formatters: [{ name: target, config: { version: 'full' } }],
  });
  const result = await compiler.compile(join(directory, 'project.prs'));
  expect(result.errors).toEqual([]);
  return new Map([...result.outputs.values()].map((output) => [output.path, output.content]));
}

async function compile(body: string, target: string): Promise<string[]> {
  return [...(await compileFiles(body, target)).values()];
}

const block = (name: string, lines: string): string => `@${name} {\n${lines}\n}`;
const ENTRY = '  - "ITEM"';
const PROMPT = (name: string): string =>
  `\n@prompts {\n  reply: { description: "R" compose: [${name}] user: "Hi" }\n}`;

const CASES: [string, (name: string) => string][] = [
  ['a list', (name) => block(name, `${ENTRY}\n  items: ["OWNI"]`)],
  ['a list above the entry', (name) => block(name, `  items: ["OWNI"]\n${ENTRY}`)],
  ['a string', (name) => block(name, `${ENTRY}\n  items: "OWNI"`)],
  [
    'added by @extend',
    (name) =>
      `${block(name, `${ENTRY}\n  b: "1"`)}\n${block(`extend ${name}`, '  items: ["OWNI"]')}`,
  ],
  [
    'added by a second @extend of a nested value',
    (name) =>
      `${block(name, '  a: { b: "1" }')}\n@extend ${name}.a {\n${ENTRY}\n}\n@extend ${name}.a {\n  items: ["OWNI"]\n}`,
  ],
  [
    'in a nested value',
    (name) =>
      `${block(name, '  a: { b: "1" }')}\n@extend ${name}.a {\n${ENTRY}\n  items: ["OWNI"]\n}`,
  ],
];

const count = (text: string, word: string): number => text.split(word).length - 1;

describe.each(Object.keys(BUILTIN_FORMATTERS))('%s', (target) => {
  it.each(CASES)('keeps the dash entries next to `items`: %s', async (_name, source) => {
    for (const name of ['standards', 'context', 'knowledge', 'restrictions']) {
      const prompts = target === 'bundle' || target === 'prompt-text' ? PROMPT(name) : '';
      const outputs = await compile(`${source(name)}${prompts}`, target);
      expect(outputs.join('\n'), `@${name}`).toContain('OWNI');
      for (const output of outputs) {
        if (!output.includes('OWNI')) continue;
        expect(count(output, 'ITEM'), `@${name}\n${output}`).toBe(count(output, 'OWNI'));
        // @restrictions lists its entries and `items` in the order of the source
        if (name === 'restrictions') continue;
        expect(output.indexOf('ITEM'), `@${name}\n${output}`).toBeLessThan(output.indexOf('OWNI'));
      }
    }
  });
});

describe.each(['standards.z', 'standards.a.q'])('@extend which creates %s', (path) => {
  it('keeps the dash entries next to `items`', async () => {
    const source = `${block('standards', '  a: { b: "1" }')}
@extend ${path} {\n${ENTRY}\n  items: "OWNI"\n}`;

    const [output] = await compile(source, 'claude');

    expect(output).toContain('items: ITEM, OWNI');
  });
});

describe('@extend of a map called `items`', () => {
  it('keeps the fields of the map next to a dash entry', async () => {
    const source = `${block('standards', '  a: { items: { base: "BASE" } }')}
@extend standards.a {\n${ENTRY}\n  items: { added: "ADDED" }\n}`;

    const [output] = await compile(source, 'claude');

    expect(output).toContain('items: ITEM, base: BASE, added: ADDED');
  });
});

describe('a guard called `items`', () => {
  it.each([
    ['claude', '.claude/rules/items.md'],
    ['github', '.github/instructions/items.instructions.md'],
  ])('stays next to a dash entry for %s', async (target, path) => {
    const guard = '{ description: "OWNI" content: "OWNC" applyTo: ["src/**"] }';

    const files = await compileFiles(block('guards', `  - "note"\n  items: ${guard}`), target);

    expect(files.get(path)).toContain('OWNC');
  });
});
