import { describe, expect, it } from 'vitest';
import { diagnose } from './diagnostics.js';
import { formatEdits } from './format.js';
import { outline } from './outline.js';

const template = (params: string, block: string): string =>
  `@meta {\n  id: "a"\n  syntax: "1.8.0"\n  params: { ${params} }\n}\n${block}`;

const codes = (text: string): unknown[] => diagnose(text, 'base.prs').map(({ code }) => code);

const agent = (field: string): string =>
  `@agents {\n  a: { description: "d" content: "c" ${field} }\n}\n`;

describe('a template with parameters', () => {
  it.each([
    ['an agent field', agent('reasoningEffort: {{p}}')],
    ['the same field as a text', agent('reasoningEffort: "{{p}}"')],
    ['a part of a tool name', agent('tools: ["mcp__{{p}}"]')],
    ['a hook timeout', '@hooks {\n  a: { event: "stop" command: ["x"] timeoutMs: {{p}} }\n}\n'],
    ['a hook event', '@hooks {\n  a: { event: {{p}} command: ["x"] }\n}\n'],
    ['a hook command', '@hooks {\n  a: { event: "stop" command: ["{{p}}"] }\n}\n'],
    ['an MCP transport', '@mcpServers {\n  a: { transport: {{p}} command: ["x"] }\n}\n'],
    ['an MCP url', '@mcpServers {\n  a: { transport: "http" url: "{{p}}/mcp" }\n}\n'],
    [
      'a prompt model',
      '@prompts {\n  a: { description: "d" user: "u" model: { ref: {{p}} maxTokens: {{p}} } }\n}\n',
    ],
    [
      'a script path with a part',
      '@hooks {\n  a: { event: "stop" script: { path: "{{p}}/scripts/a.js" interpreter: "node" } }\n}\n',
    ],
    [
      'an interpreter with a part',
      '@hooks {\n  a: { event: "stop" script: { path: ".promptscript/scripts/a.js" interpreter: "py{{p}}" } }\n}\n',
    ],
  ])('does not judge %s before the value is bound', (_name, block) => {
    expect(codes(template('p: string', block))).toEqual([]);
  });

  it('still judges a value which holds no parameter', () => {
    const block = agent('reasoningEffort: {{p}} sandboxMode: "no"');

    expect(diagnose(template('p: string', block), 'base.prs').map((found) => found.code)).toEqual([
      'PS033',
    ]);
  });

  it.each([
    [
      'PS043',
      'a text with another placeholder',
      '@prompts {\n  a: { description: "d" user: "Hi {{p}} {{ns.message}}" }\n}\n',
    ],
    ['PS033', 'an agent with a field "value"', agent('value: {{p}} sandboxMode: "no"')],
    ['PS033', 'a map with a field "value"', agent('sandboxMode: "no" x: { value: "{{p}}" }')],
  ])('reports %s for %s', (code, _name, block) => {
    expect(codes(template('p: string', block))).toContain(code);
  });

  it('judges what stands beside a value with a part', () => {
    const block =
      '@hooks {\n  a: { event: "stop" script: { path: "{{p}}/a.js" interpreter: "cobol" } }\n}\n';

    const found = diagnose(template('p: string', block), 'base.prs');

    expect(found.map(({ message }) => message.split('\n')[0])).toEqual([
      expect.stringContaining('script interpreter'),
    ]);
  });

  it('judges a placeholder which no parameter binds', () => {
    expect(codes(template('p: string', agent('reasoningEffort: {{other}}')))).toContain('PS033');
  });
});

describe('a file with @extend', () => {
  const extended = (block: string): string =>
    `@meta {\n  id: "a"\n  syntax: "1.8.0"\n}\n@extend identity {\n  """\n  x\n  """\n}\n${block}`;

  it.each([
    ['PS033', agent('tools: 42')],
    ['PS033', agent('nicknameCandidates: [""]')],
    [
      'PS034',
      '@hooks {\n  a: { event: "stop" script: { path: "../bad.js" interpreter: "node" } }\n}\n',
    ],
    [
      'PS034',
      '@hooks {\n  a: { event: "stop" script: { path: ".promptscript/scripts/a.js" interpreter: 4 } }\n}\n',
    ],
    ['PS034', '@hooks {\n  a: { event: "stop" command: [""] }\n}\n'],
    ['PS035', '@mcpServers {\n  a: { transport: "stdio" command: 42 }\n}\n'],
    ['PS042', '@prompts {\n  p: { description: 42 user: "u" }\n}\n'],
    ['PS042', '@prompts {\n  p: { description: "d" user: "u" model: { ref: 42 } }\n}\n'],
    [
      'PS042',
      '@prompts {\n  p: { description: "d" user: "u" inputs: { a: { type: 42 description: "d" } } }\n}\n',
    ],
    ['PS015', '@skills {\n  a: { content: "c" params: { p: { type: "enum" options: 42 } } }\n}\n'],
    ...['false', '0', '""', 'null'].flatMap((options) => [
      [
        'PS015',
        `@skills {\n  a: { content: "c" params: { p: { type: "enum" options: ${options} } } }\n}\n`,
      ],
      [
        'PS017',
        `@skills {\n  a: { content: "c" inputs: { p: { type: "enum" options: ${options} } } }\n}\n`,
      ],
    ]),
  ])('reports %s for a wrong value which stands in the file', (code, block) => {
    expect(codes(extended(block))).toContain(code);
  });
});

describe('a map which looks like a node of the parser', () => {
  const types = [
    'TextContent',
    'ObjectContent',
    'ArrayContent',
    'MixedContent',
    'TemplateExpression',
    'TypeExpression',
    'Program',
  ];
  const maps = types.flatMap((type) => [
    `{ type: "${type}" value: 42 name: 1 kind: 2 properties: 3 elements: 4 inlineUses: [1] }`,
    `{ type: "${type}" value: "{{p}}" name: "p" kind: "{{p}}" loc: "{{p}}" }`,
  ]);
  const blocks = (map: string): string =>
    [
      `@context {\n  example: ${map}\n}`,
      `@standards {\n  code: [${map}]\n}`,
      `@agents {\n  a: { description: "d" content: "c" sandboxMode: "no" x: ${map} }\n}`,
      `@shortcuts {\n  "/a": ${map}\n}`,
      `@skills {\n  a: { content: "c" params: { p: ${map} } inputs: { i: ${map} } }\n}`,
      `@guards {\n  a: ${map}\n}`,
      `@knowledge ${map}`,
      `@hooks {\n  a: ${map}\n}`,
      `@mcpServers {\n  a: ${map}\n}`,
      `@prompts {\n  a: ${map}\n}`,
      `@examples {\n  a: ${map}\n}`,
      '',
    ].join('\n');

  it.each(maps)('does not break a rule or hide a finding: %s', (map) => {
    const text = template('p: string', blocks(map));

    expect(codes(text)).toContain('PS033');
    expect(() => formatEdits(text, 'base.prs')).not.toThrow();
    expect(() => outline(text, 'base.prs')).not.toThrow();
  });
});
