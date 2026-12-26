import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { ClaudeFormatter } from '../formatters/claude.js';
import { CodexFormatter } from '../formatters/codex.js';
import { CursorFormatter } from '../formatters/cursor.js';
import { GrokFormatter } from '../formatters/grok.js';
import type { Formatter, FormatterOutput } from '../types.js';
import { createAstBuilders } from './ast-builders.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('agents.prs');
const loc = createLoc(1);
const block = (value: string): Value => ({ type: 'TextContent', value, loc });
const template = (name: string): Value => ({ type: 'TemplateExpression', name, loc });

function agent(fields: Record<string, Value>): Program {
  const content = {
    type: 'ObjectContent' as const,
    properties: { helper: { description: 'd', content: 'c', ...fields } },
    loc,
  };
  return createProgram([createBlock('agents', content, 1)]);
}

function agentFile(formatter: Formatter, ast: Program): string {
  const output = formatter.format(ast, { version: 'full' });
  const files = (file: FormatterOutput): FormatterOutput[] => [
    file,
    ...(file.additionalFiles ?? []).flatMap(files),
  ];
  return files(output).find((file) => /agents\/helper\.\w+$/.test(file.path))!.content;
}

const fields: Array<[string, () => Formatter, string, string]> = [
  ['codex', () => new CodexFormatter(), 'description', 'Reviews code.'],
  ['codex', () => new CodexFormatter(), 'model', 'gpt-5'],
  ['codex', () => new CodexFormatter(), 'reasoningEffort', 'high'],
  ['codex', () => new CodexFormatter(), 'sandboxMode', 'read-only'],
  ['cursor', () => new CursorFormatter(), 'model', 'inherit'],
  ['claude', () => new ClaudeFormatter(), 'tools', 'Read, Grep'],
  ['claude', () => new ClaudeFormatter(), 'disallowedTools', 'Write'],
  ['grok', () => new GrokFormatter(), 'tools', 'Read, Grep'],
  ['grok', () => new GrokFormatter(), 'disallowedTools', 'Write'],
];

describe.each(fields)('%s agent %s', (_, formatter, field, value) => {
  it('reads a text block as it reads a string', () => {
    const expected = agentFile(formatter(), agent({ [field]: value }));

    const actual = agentFile(formatter(), agent({ [field]: block(value) }));

    expect(actual).toBe(expected);
  });
});

describe('codex agent TOML', () => {
  const codex = (fields: Record<string, Value>): string =>
    agentFile(new CodexFormatter(), agent(fields));

  it('keeps the items of a list that are text blocks', () => {
    const output = codex({ nicknameCandidates: [block('Ann')], skills: [block('review')] });

    expect(output).toContain('nickname_candidates = ["Ann"]');
    expect(output).toContain('config = ["review"]');
  });

  it('prints the text blocks of an MCP server as strings', () => {
    const output = codex({
      mcpServers: {
        files: { url: block('https://x.y'), env: { TOKEN: block('T') }, args: [block('-y')] },
        named: block('text'),
      },
    });

    expect(output).toContain('url = "https://x.y"');
    expect(output).toContain('env = { TOKEN = "T" }');
    expect(output).toContain('args = ["-y"]');
    expect(output).not.toContain('named');
    expect(output).not.toContain('TextContent');
  });

  it('prints a parameter that is not bound by its name', () => {
    const output = codex({ description: template('role'), content: template('task') });

    expect(output).toContain('description = "{{role}}"');
    expect(output).toContain('developer_instructions = "{{task}}"');
  });

  it('escapes line breaks and control characters of a one line value', () => {
    const output = codex({ description: "a \"b\" \\c\n'''d'''\r\u0001" });

    expect(output).toContain(String.raw`description = "a \"b\" \\c\n'''d'''\r\u0001"` + '\n');
  });

  it('escapes backslashes and quotes of a value with several lines', () => {
    const output = codex({ content: block('C:\\dir \\d\n"""x""" \'\'\'y\'\'\'\u0001\n"end"') });

    expect(output).toContain(
      'developer_instructions = """\n' +
        String.raw`C:\\dir \\d` +
        '\n' +
        String.raw`\"\"\"x\"\"\" '''y'''\u0001` +
        '\n"end""""\n'
    );
  });
});
