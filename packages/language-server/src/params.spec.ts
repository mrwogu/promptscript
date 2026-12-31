import { describe, expect, it } from 'vitest';
import { diagnose } from './diagnostics.js';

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
  ])('does not judge %s before the value is bound', (_name, block) => {
    expect(codes(template('p: string', block))).toEqual([]);
  });

  it('still judges a value which holds no parameter', () => {
    const block = agent('reasoningEffort: {{p}} sandboxMode: "no"');

    expect(diagnose(template('p: string', block), 'base.prs').map((found) => found.code)).toEqual([
      'PS033',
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
  ])('reports %s for a wrong value which stands in the file', (code, block) => {
    expect(codes(extended(block))).toContain(code);
  });
});
