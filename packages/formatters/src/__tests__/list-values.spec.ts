import { describe, expect, it } from 'vitest';
import type { Block, BlockContent, Program, Value } from '@promptscript/core';
import { isPromptTarget } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import type { FormatOptions, FormatterOutput } from '../types.js';
import { createAstBuilders } from './ast-builders.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('lists.prs');
const loc = createLoc(1);

const object = (properties: Record<string, Value>): BlockContent => ({
  type: 'ObjectContent',
  properties,
  loc,
});
const text = (value: string): Value => ({ type: 'TextContent', value, loc }) as Value;
const block = (name: string, properties: Record<string, Value>): Block =>
  createBlock(name, object(properties), 1);
const program = (...blocks: Block[]): Program => createProgram(blocks);

function render(name: string, ast: Program, options: FormatOptions = {}): string {
  const Formatter = BUILTIN_FORMATTERS[name as keyof typeof BUILTIN_FORMATTERS];
  const collect = (output: FormatterOutput): string =>
    [output.content, ...(output.additionalFiles ?? []).map(collect)].join('\n');
  return collect(new Formatter().format(ast, options));
}

const cases = Object.keys(BUILTIN_FORMATTERS)
  .filter((name) => !isPromptTarget(name))
  .flatMap((name) => {
    const Formatter = BUILTIN_FORMATTERS[name as keyof typeof BUILTIN_FORMATTERS];
    const versions = Object.keys(Formatter.getSupportedVersions());
    return [undefined, ...versions].map((version) => ({ name, version }));
  });

/** Lines at column 0 that are inside a fence, read as CommonMark reads them. */
function swallowedLines(markdown: string): string[] {
  let fence = '';
  let column = 0;
  const swallowed: string[] = [];
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim();
    const indent = line.length - line.trimStart().length;
    if (fence && column > 0 && trimmed && indent < column) fence = '';
    const open = /^( *)((?:[-*+]|\d+\.) +)?(`{3,}|~{3,})/.exec(line);
    if (!fence && open) {
      fence = open[3]!;
      column = (open[1]?.length ?? 0) + (open[2]?.length ?? 0);
    } else if (fence && trimmed.startsWith(fence) && !trimmed.slice(fence.length).trim()) {
      fence = '';
    } else if (fence && indent === 0 && trimmed.startsWith('#')) {
      swallowed.push(line);
    }
  }
  return fence && column === 0 ? [...swallowed, 'unclosed fence'] : swallowed;
}

const fenced = text('```js\nif (a) {\n  b();\n}\n```');
const after = block('restrictions', { items: ['AFTER_MARKER'] });

const sources: Array<[string, Program]> = [
  ['@knowledge field', program(block('knowledge', { api: fenced }), after)],
  ['@knowledge entry', program(block('knowledge', { items: [fenced] }), after)],
  [
    '@standards documentation',
    program(block('standards', { documentation: { api: fenced } }), after),
  ],
  ['@standards git', program(block('standards', { git: { branch: fenced } }), after)],
  ['@standards config', program(block('standards', { config: { extra: fenced } }), after)],
  ['@standards diagrams', program(block('standards', { diagrams: { extra: fenced } }), after)],
  ['@standards code key', program(block('standards', { api: { usage: fenced } }), after)],
  ['@standards array item', program(block('standards', { code: ['a', fenced] }), after)],
];

describe.each(sources)('a fenced value in %s', (_, ast) => {
  it.each(cases)('$name $version stays inside its list item', ({ name, version }) => {
    const output = render(name, ast, { version });

    expect(swallowedLines(output)).toEqual([]);
    if (output.includes('b();')) {
      expect(output).toMatch(/^( +)if \(a\) \{\n\1 {2}b\(\);\n\1\}$/m);
    }
  });
});

describe('diagrams.example', () => {
  const ast = program(
    block('standards', { diagrams: { example: text('```mermaid\ngraph TD\n  A --> B\n```') } })
  );

  it.each(['github', 'antigravity'])('%s indents it once', (name) => {
    const output = render(name, ast);

    expect(output).toContain('- Example:\n  ```mermaid\n  graph TD\n    A --> B\n  ```');
  });
});
