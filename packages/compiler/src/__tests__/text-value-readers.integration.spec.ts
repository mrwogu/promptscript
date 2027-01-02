import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const META = '@meta { id: "t" syntax: "1.7.0" }';
const SKILL_MD = `---
name: demo
description: Native
params:
  lang: { type: string, default: ts }
  level: { type: enum, options: [low, high], default: low }
  strict: { type: boolean, default: false }
inputs:
  file: { type: string, description: Native file }
---

Body {{lang}} {{level}} {{strict}}.
`;
const AGENT = 'description: "d" content: "c"';
const NODE = /(?:Text|Mixed|Object)Content|(?:Type|Template)Expression|\[object Object\]/;

interface Compiled {
  /** The outputs of the skill, or of the agent for Codex. */
  readonly files: string[];
  readonly errors: string[];
}

/** Compile a project, and check that no node and no path of the machine is in an output. */
async function compile(
  source: string,
  files: Record<string, string> = {},
  printed = /demo\/SKILL\.md$|a\.toml$/
): Promise<Compiled> {
  const root = createTempProject({ ...files, 'project.prs': `${META}\n${source}\n` });
  const formatters = ['claude', 'github', 'cursor', 'codex', 'factory'].map((name) => ({
    name,
    config: { version: 'full' },
  }));
  const result = await createProjectCompiler(root, formatters).compile(join(root, 'project.prs'));
  for (const { path, content } of result.outputs.values()) {
    expect(content, path).not.toMatch(NODE);
    expect(content, path).not.toContain(root);
  }
  return {
    files: [...result.outputs.values()]
      .filter(({ path }) => printed.test(path))
      .map(({ content }) => content),
    errors: result.errors.map(({ message }) => message),
  };
}

async function expectPrinted(source: string, expected: string[], files = {}): Promise<void> {
  const compiled = await compile(source, files);

  expect(compiled.errors).toEqual([]);
  expect(compiled.files.length).toBeGreaterThan(0);
  for (const content of compiled.files) {
    for (const text of expected) expect(content).toContain(text);
  }
}

afterEach(removeTempProjects);

describe('a text which a skill with a SKILL.md reads', () => {
  const native = { '.promptscript/skills/demo/SKILL.md': SKILL_MD };

  it.each([
    [
      'by name',
      '@skills { demo: { params: { lang: """go""" level: """high""" strict: """true""" } } }',
    ],
    [
      'by path',
      `@skills { demo: { } }
@extend skills.demo.params.lang { """go""" }
@extend skills.demo.params.level { """high""" }
@extend skills.demo.params.strict { """true""" }`,
    ],
    [
      'by path over a value',
      `@skills { demo: { params: { lang: "js" level: "low" strict: false } } }
@extend skills.demo.params.lang { """go""" }
@extend skills.demo.params.level { """high""" }
@extend skills.demo.params.strict { """true""" }`,
    ],
  ])('should fill the parameters: %s', async (_name, source) => {
    await expectPrinted(source, ['Body go high true.'], native);
  });

  it.each([
    [
      'by name',
      '@skills { demo: { params: { lang: """go""" } } }\n@extend skills.demo { params: { lang: { description: """D""" } } }',
    ],
    [
      'by path',
      '@skills { demo: { params: { lang: """go""" } } }\n@extend skills.demo.params.lang.description { """D""" }',
    ],
  ])('should print an argument with a description as plain data: %s', async (_name, source) => {
    await expectPrinted(source, ['Body {"description":"D"} '], native);
  });

  it.each([
    ['by name', '@skills { demo: { description: """New D""" } }'],
    ['by path', '@skills { demo: { } }\n@extend skills.demo.description { """New D""" }'],
    ['of a skill only on disk', '@extend skills.demo.description { """New D""" }'],
  ])('should replace the description: %s', async (_name, source) => {
    await expectPrinted(source, ['description: "New D"'], native);
  });

  it('should keep the description for an empty text', async () => {
    await expectPrinted('@skills { demo: { description: """ """ } }', ['Native'], native);
  });
});

describe('a text in an MCP server of an agent', () => {
  const codex = async (source: string): Promise<string> => {
    const { files, errors } = await compile(source);
    expect(errors).toEqual([]);
    return files.find((content) => content.includes('developer_instructions')) ?? '';
  };

  it.each([
    [
      'by name',
      `@agents { a: { ${AGENT} mcpServers: { q: { command: """U""" env: { LEVEL: """T""" } } } } }`,
    ],
    [
      'by path',
      `@agents { a: { ${AGENT} } }
@extend agents.a.mcpServers.q.command { """U""" }
@extend agents.a.mcpServers.q.env.LEVEL { """T""" }`,
    ],
    [
      'in targets by name',
      `@agents { a: { ${AGENT} targets: { codex: { mcpServers: { q: { command: """U""" env: { LEVEL: """T""" } } } } } } }`,
    ],
    [
      'in targets by path',
      `@agents { a: { ${AGENT} } }
@extend agents.a.targets.codex.mcpServers.q.command { """U""" }
@extend agents.a.targets.codex.mcpServers.q.env.LEVEL { """T""" }`,
    ],
  ])('should be a string: %s', async (_name, source) => {
    expect(await codex(source)).toContain('[mcp_servers.q]\ncommand = "U"\nenv = { LEVEL = "T" }');
  });

  it.each([
    ['by name', `@agents { a: { ${AGENT} mcpServers: { q: """T""" } } }`],
    ['by path', `@agents { a: { ${AGENT} } }\n@extend agents.a.mcpServers.q { """T""" }`],
  ])('should not make a table of a server which is a text: %s', async (_name, source) => {
    expect(await codex(source)).not.toContain('mcp_servers');
  });
});

describe('a text in a composed phase', () => {
  const phase = (source: string): Record<string, string> => ({
    'ph.prs': `${META}
@skills {
  ph: {
    description: """PD"""
    content: """PC"""
    allowedTools: ["""Read"""]
    inputs: { file: { type: """string""" description: """F""" } }
  }
}
${source}`,
  });
  const PARENT = '@skills {\n  demo: { description: "d" content: "c" }\n  @use ./ph\n}';

  it.each([
    ['by name', '@standards { q: { r: "s" t: """ST""" } p: """P""" }'],
    ['by path', '@standards { q: { r: "s" } p: """P""" }\n@extend standards.q.t { """ST""" }'],
  ])('should be a string: %s', async (_name, source) => {
    await expectPrinted(PARENT, ['- q: r: s, t: ST', '- p: P'], phase(source));
  });

  it('should give the skill its tools', async () => {
    const { files } = await compile(PARENT, phase('@standards { p: "P" }'));

    expect(files.some((content) => content.includes('- Read'))).toBe(true);
  });

  it('should be the field "text" when it has fields', async () => {
    await expectPrinted(
      PARENT,
      ['- p: text: P, a: A'],
      phase('@standards { p: """P""" }\n@extend standards.p { a: """A""" }')
    );
  });

  it('should keep its text, its fields and its dash entries', async () => {
    const source = '@standards { """P""" a: "A" }\n@knowledge { b: "B" items: ["I"]\n  - "D"\n}';

    await expectPrinted(PARENT, ['P\n\n- a: A', '- b: B\n- D\n- I'], phase(source));
  });
});

describe('the lists of a composed phase', () => {
  const FIELDS = `
  - "Never one"
  - "Never two"
  Codes: ["Strict", "No any"]
  Limits: { cpu: 90 names: ["n1", "n2"] }
  Nested: [["a", "b"], ["c"]]
  Maps: [{ name: "n3" tags: ["t1"] }, { name: "n4" }]
  Single: "One"`;
  const LINES = [
    '- Never one',
    '- Never two',
    '- Codes: Strict, No any',
    '- Limits: cpu: 90, names: n1, n2',
    '- Nested: a, b, c',
    '- Maps: name: n3, tags: t1, name: n4',
    '- Single: One',
  ];
  const listLines = (content: string): Set<string> =>
    new Set(content.split('\n').filter((line) => line.startsWith('- ')));

  it.each(['restrictions', 'standards', 'knowledge'])('should have all of @%s', async (name) => {
    const ph = `${META}\n@skills { ph: { description: "p" } }\n@${name} {${FIELDS}\n}\n`;
    const parent = '@skills {\n  demo: { description: "d" content: "c" }\n  @use ./ph\n}';

    const { files, errors } = await compile(parent, { 'ph.prs': ph });

    expect(errors).toEqual([]);
    expect(files.length).toBeGreaterThan(0);
    for (const content of files) expect(listLines(content)).toEqual(new Set(LINES));
  });

  it('should be written as in the file of the agent', async () => {
    const { files } = await compile(`@knowledge {${FIELDS}\n}`, {}, /CLAUDE\.md$|project\.mdc$/);

    expect(files).toHaveLength(2);
    for (const content of files) expect(listLines(content)).toEqual(new Set(LINES));
  });
});
