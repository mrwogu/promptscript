import { Validator } from '@promptscript/validator';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnose } from './diagnostics.js';

const META = '@meta {\n  id: "a"\n  syntax: "1.4.0"\n}\n';

const codes = (text: string, fileName = 'project.prs'): unknown[] =>
  diagnose(text, fileName).map((diagnostic) => diagnostic.code);

describe('diagnose', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('finds nothing in a good file', () => {
    expect(diagnose(`${META}\n@identity {\n  """\n  Hi\n  """\n}\n`, 'project.prs')).toEqual([]);
  });

  it('gives the code, the place, the severity and the suggestion of a finding', () => {
    expect(diagnose(`${META}\n@identty {\n  a: "b"\n}\n`, 'project.prs')).toEqual([
      {
        code: 'PS019',
        source: 'promptscript',
        severity: 2,
        message: 'Unknown block type @identty.\nDid you mean @identity?',
        range: { start: { line: 5, character: 0 }, end: { line: 5, character: 8 } },
      },
    ]);
  });

  it('shows only the syntax errors of a broken file', () => {
    const found = diagnose('@identty {\n  a: "b"\n}\n@standards {\n', 'project.prs');

    expect(found.map(({ code, severity }) => [code, severity])).toEqual([['PS1000', 1]]);
  });

  it.each(['@', '@meta {\n  id: "', '@use ./', '@extend standards.', '"""', '{{{'])(
    'does not throw on %j',
    (text) => {
      expect(diagnose(text, 'project.prs').length).toBeGreaterThan(0);
    }
  );

  it('asks for @meta only in project.prs', () => {
    const fragment = '@standards {\n  code: ["a"]\n}\n';

    expect(codes(fragment, 'file:///x/.promptscript/project.prs')).toEqual(['PS001']);
    expect(codes(fragment, 'file:///x/.promptscript/standards.prs')).toEqual([]);
  });

  it('leaves id and syntax to the parent of a file which inherits', () => {
    expect(codes('@meta { org: "x" }\n@inherit ./base\n')).toEqual([]);
    expect(codes('@meta { org: "x" }\n')).toEqual(['PS001', 'PS002']);
  });

  it.each([
    ['a required skill', '@skills {\n  a: { content: "x" requires: ["gone"] }\n}\n'],
    ['a required guard', '@guards {\n  a: { content: "x" requires: ["gone"] }\n}\n'],
  ])('does not report %s which another file can have', (_name, block) => {
    expect(codes(META + block)).toEqual([]);
  });

  it('still reports a cycle which the file has alone', () => {
    const block =
      '@skills {\n  a: { content: "x" requires: ["b"] }\n  b: { content: "x" requires: ["a"] }\n}\n';

    expect(codes(META + block)).toContain('PS016');
  });

  it.each([
    ['PS008', '@standards {}\n'],
    ['PS034', '@hooks {\n  a: { timeoutMs: 1000 }\n}\n'],
    ['PS035', '@mcpServers {\n  a: { timeoutMs: 1000 }\n}\n'],
  ])('reports %s only for a file without imports', (code, block) => {
    const meta = '@meta {\n  id: "a"\n  syntax: "1.5.0"\n}\n';

    expect(codes(meta + block)).toContain(code);
    expect(codes(`${meta}@use ./other\n${block}`)).not.toContain(code);
    expect(codes(`${meta}@extend identity {\n  """\n  x\n  """\n}\n${block}`)).not.toContain(code);
  });

  it('treats a @use inside a block as an import', () => {
    expect(
      codes(`${META}@standards {}\n@skills {\n  a: {\n    @use ./phase\n  }\n}\n`)
    ).not.toContain('PS008');
  });

  it.each([
    ['PS023', '@examples {\n  a: { output: "y" }\n}\n'],
    ['PS023', '@examples {\n  a: { input: "" output: "y" }\n}\n'],
    ['PS042', '@prompts {\n  p: { system: "S" }\n}\n'],
    [
      'PS042',
      '@prompts {\n  p: { description: "D" system: "S" inputs: { a: { type: "enum" } } }\n}\n',
    ],
    ['PS015', '@skills {\n  a: { content: "c" params: { p: { type: "enum" } } }\n}\n'],
    ['PS017', '@skills {\n  a: { content: "c" inputs: { p: { type: "enum" } } }\n}\n'],
    ['PS024', '@guards {\n  a: { content: "x" requires: ["b"] }\n  b: "y"\n}\n'],
    [
      'PS033',
      '@agents {\n  a: { description: "d" content: "c" targets: { claude: { tools: [] } } }\n}\n',
    ],
    ['PS034', '@hooks {\n  a: { event: "session-start" script: { interpreter: "node" } }\n}\n'],
    ['PS035', '@mcpServers {\n  a: { transport: "stdio" command: [] }\n}\n'],
  ])('reports %s only when no parent can give the other half', (code, block) => {
    const meta = '@meta {\n  id: "a"\n  syntax: "1.6.0"\n}\n';

    expect(codes(meta + block)).toContain(code);
    expect(codes(`${meta}@use ./base\n${block}`)).not.toContain(code);
    expect(codes(`@meta {\n  syntax: "1.6.0"\n}\n@inherit ./base\n${block}`)).not.toContain(code);
    expect(codes(`${meta}@extend identity {\n  """\n  x\n  """\n}\n${block}`)).not.toContain(code);
  });

  it.each([
    ['PS041', '@agents {\n  a: { description: "d" content: "c" model: "claude-3-7-sonnet" }\n}\n'],
    ['PS042', '@prompts {\n  p: { description: "D" user: "U" model: { ref: "sonnet" } }\n}\n'],
    [
      'PS042',
      '@prompts {\n  p: { description: "D" user: "U" model: { ref: "claude-sonnet-5-6" temperature: 1 } }\n}\n',
    ],
  ])('leaves %s which depends on the model catalog of the project out', (code, block) => {
    expect(codes(`@meta {\n  id: "a"\n  syntax: "1.6.0"\n}\n${block}`)).not.toContain(code);
  });

  it('reports a template variable only in a file without imports', () => {
    const meta = '@meta {\n  id: "a"\n  syntax: "1.6.0"\n}\n';
    const block = '@identity {\n  """\n  {{name}} {{a.b}}\n  """\n}\n';

    expect(codes(meta + block)).toEqual(['PS045', 'PS045']);
    expect(codes(`${meta}@use ./base\n${block}`)).toEqual([]);
  });

  it('knows that a parameter of the file binds a template variable', () => {
    const text =
      '@meta {\n  id: "a"\n  syntax: "1.6.0"\n  params: { name: string }\n}\n' +
      '@identity {\n  """\n  {{name}} {{other}}\n  """\n}\n';

    expect(diagnose(text, 'base.prs').map((found) => found.message.split(' ')[0])).toEqual([
      '{{other}}',
    ]);
  });

  it('keeps reporting a slot with a wrong namespace in a file with imports', () => {
    const text =
      '@meta {\n  id: "a"\n  syntax: "1.6.0"\n}\n@use ./base\n' +
      '@prompts {\n  p: { description: "D" user: "{{ns.message}} {{input.gone}}" }\n}\n';

    const found = diagnose(text, 'project.prs').filter(({ code }) => code === 'PS043');

    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain('uses the namespace "ns"');
  });

  it('leaves unknown names of onlyFor to the project, which can add targets', () => {
    const guard = (onlyFor: string): string =>
      `@meta {\n  id: "a"\n  syntax: "1.8.0"\n}\n@guards {\n  a: { content: "x" onlyFor: ${onlyFor} }\n}\n`;

    expect(codes(guard('["mine"]'))).toEqual([]);
    expect(codes(guard('[]'))).toEqual(['PS051']);
  });

  it('does not run the rules which need the project', () => {
    const block = '@skills {\n  a: { description: "d" }\n}\n';

    expect(codes(META + block)).toEqual([]);
  });

  it('does not miss a composed block which another file can have', () => {
    const block =
      '@prompts {\n  a: {\n    description: "d"\n    system: "s"\n    compose: ["identity"]\n  }\n}\n';
    const meta = '@meta {\n  id: "a"\n  syntax: "1.6.0"\n}\n';

    expect(diagnose(meta + block, 'project.prs').map((found) => found.message)).toEqual([]);
    expect(codes(meta + block.replace('"identity"', '"nope"'))).toEqual(['PS042']);
  });

  it('keeps quiet about a finding which quotes an environment variable', () => {
    const agent = '@agents {\n  a: { description: "d" content: "c" reasoningEffort: "${E}" }\n}\n';

    expect(codes(META + agent)).toEqual([]);
    expect(codes(META + agent.replace('${E}', 'huge'))).toEqual(['PS033']);
  });

  const agent = (field: string): string =>
    `@agents {\n  a: { description: "d" content: "c" ${field} }\n}\n`;
  const PARAMS = META.replace('\n}\n', '\n  params: { level: string }\n}\n');

  it.each([
    'reasoningEffort: "{{level}}"',
    'reasoningEffort: {{level}}',
    'reasoningEffort: "very {{level}} of 10"',
    'reasoningEffort: "${LEVEL_1}"',
    'sandboxMode: "${E}"',
    'tools: ["${A}, ${B}"]',
    'tools: ["Read 1, {{level}} 2"]',
    'nicknameCandidates: ["${N}", "${N}"]',
    'mcpServers: { s: { transport: "${T}" command: ["x"] } }',
  ])('keeps quiet about a value which gets its text later: %s', (field) => {
    expect(codes(PARAMS + agent(field))).toEqual([]);
  });

  it.each([
    '@hooks {\n  a: { event: "${E}" command: ["x"] }\n}\n',
    '@mcpServers {\n  s: { transport: "${T}" command: ["x"] }\n}\n',
  ])('keeps quiet about a later value in %j', (block) => {
    expect(codes(META + block)).toEqual([]);
  });

  it('reads @commands like the resolver does', () => {
    expect(codes(`${META}@commands {\n  "/a": "x"\n}\n@shortcuts {\n  "/b": "y"\n}\n`)).toEqual([]);
  });

  it('keeps a finding without a suggestion as it is', () => {
    vi.spyOn(Validator.prototype, 'validate').mockReturnValue({
      valid: false,
      errors: [],
      warnings: [],
      infos: [],
      all: [{ ruleId: 'PS999', ruleName: 'x', severity: 'info', message: 'plain' }],
    });

    expect(diagnose(META, 'project.prs')).toEqual([
      expect.objectContaining({ message: 'plain', severity: 3 }),
    ]);
  });
});
