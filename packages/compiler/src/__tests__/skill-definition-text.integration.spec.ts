import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

/** The findings of the rules for the types of definitions. */
async function findings(map: string, statement: string): Promise<string[]> {
  const root = createTempProject({
    'project.prs': `@meta { id: "t" syntax: "1.6.0" }
@identity { """You are a dev.""" }
@skills { y: { description: "d" content: "c" ${map}: { n: """T""" } } }
${statement}
`,
  });
  const result = await createProjectCompiler(root, []).compile(join(root, 'project.prs'));
  return [...result.errors, ...result.warnings]
    .map(({ message }) => message)
    .filter((message) => message.includes('unknown type'));
}

afterEach(removeTempProjects);

describe('a definition of a skill which is a text with fields', () => {
  const maps = [
    ['params', 'parameter'],
    ['inputs', 'input'],
    ['outputs', 'output'],
  ] as const;
  const statements = (map: string, type: string): string[] => [
    `@extend skills.y.${map}.n {\n  """\n  D\n  """\n  type: "${type}"\n}`,
    `@extend skills.y.${map} { """D""" n: { type: "${type}" } }`,
    `@extend skills.y.${map}.n { type: "${type}" }`,
    `@extend skills.y.${map} { n: { type: "${type}" } }`,
  ];

  it.each(maps)('should check the type which is written into %s', async (map, kind) => {
    for (const statement of statements(map, 'bogus')) {
      expect(await findings(map, statement), statement).toEqual([
        expect.stringContaining(`${kind} "n" has unknown type "bogus"`),
      ]);
    }
    for (const statement of statements(map, 'string')) {
      expect(await findings(map, statement), statement).toEqual([]);
    }
  });
});
