import { describe, expect, it } from 'vitest';
import { compile } from '../index.js';

const META = '@meta { id: "t" syntax: "1.7.0" }';
const AGENT = 'description: "d" content: "c"';
const NODE = /(?:Text|Mixed|Object)Content|(?:Type|Template)Expression|\[object Object\]/;

/** The outputs of a project for Codex and Claude as one text, without a node in it. */
async function outputs(source: string, files: Record<string, string> = {}): Promise<string> {
  const project = { 'project.prs': `${META}\n${source}\n`, ...files };
  const formatters = ['claude', 'codex'].map((name) => ({ name, config: { version: 'full' } }));
  const result = await compile(new Map(Object.entries(project)), 'project.prs', { formatters });
  expect(result.errors).toEqual([]);
  const text = [...result.outputs.values()].map(({ content }) => content).join('\n');
  expect(text).not.toMatch(NODE);
  return text;
}

describe('a text in an MCP server of an agent', () => {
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
      'in targets by path',
      `@agents { a: { ${AGENT} } }
@extend agents.a.targets.codex.mcpServers.q.command { """U""" }
@extend agents.a.targets.codex.mcpServers.q.env.LEVEL { """T""" }`,
    ],
  ])('should be a string: %s', async (_name, source) => {
    expect(await outputs(source)).toContain(
      '[mcp_servers.q]\ncommand = "U"\nenv = { LEVEL = "T" }'
    );
  });
});

describe('a text in a composed phase', () => {
  const PARENT = '@skills {\n  demo: { description: "d" content: "c" }\n  @use ./ph\n}';
  const phase = (source: string): Record<string, string> => ({
    'ph.prs': `${META}
@skills {
  ph: {
    description: """PD"""
    content: """PC"""
    allowedTools: ["""Read"""]
    inputs: { file: { type: """string""" description: """F""" } }
    outputs: { log: { type: "string" } }
  }
}
${source}`,
  });

  it.each([
    ['by name', '@standards { q: { r: "s" t: """ST""" } p: """P""" }'],
    ['by path', '@standards { q: { r: "s" } p: """P""" }\n@extend standards.q.t { """ST""" }'],
  ])('should be a string: %s', async (_name, source) => {
    const text = await outputs(PARENT, phase(source));

    expect(text).toContain('- q: r: s, t: ST\n- p: P');
    expect(text).toContain('Read');
  });

  it('should be the field "text" when it has fields', async () => {
    const source = '@standards { p: """P""" }\n@extend standards.p { a: """A""" }';

    expect(await outputs(PARENT, phase(source))).toContain('- p: text: P, a: A');
  });

  it('should keep its text, its fields and its dash entries', async () => {
    const source = '@standards { """P""" a: "A" }\n@knowledge { b: "B" items: ["I"]\n  - "D"\n}';

    const text = await outputs(PARENT, phase(source));

    expect(text).toContain('P\n\n- a: A');
    expect(text).toContain('- b: B\n- D\n- I');
  });

  it('should have its lists as lines', async () => {
    const source =
      '@restrictions {\n  - "A"\n  - "B"\n}\n@standards { c: ["C", "D"] e: [["E"], ["F"]] }';

    const text = await outputs(PARENT, phase(source));

    expect(text).toContain('### Restrictions\n\n- A\n- B\n');
    expect(text).toContain('### Standards\n\n- c: C, D\n- e: E, F\n');
  });
});
