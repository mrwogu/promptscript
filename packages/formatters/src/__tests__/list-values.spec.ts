import { describe, expect, it } from 'vitest';
import type { Block, BlockContent, Program, Value } from '@promptscript/core';
import { createBlockBody, isPromptTarget } from '@promptscript/core';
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

describe('git.reference', () => {
  const git = (reference: string): Program =>
    program(block('standards', { git: { format: 'FMT', reference } }));

  it.each(['github', 'antigravity'])('%s links a URL', (name) => {
    const output = render(name, git('https://example.com/commits'));

    expect(output).toContain('[FMT](https://example.com/commits)');
    expect(output).not.toContain('Reference:');
  });

  it.each(['github', 'antigravity'])('%s links a path', (name) => {
    expect(render(name, git('docs/commits.md'))).toContain('[FMT](docs/commits.md)');
  });

  it.each(['github', 'antigravity'])('%s lists text that is not a link', (name) => {
    const output = render(name, git('See the wiki.'));

    expect(output).toContain('[FMT](https://www.conventionalcommits.org/)');
    expect(output).toContain('- Reference: See the wiki.');
  });
});

describe('known keys with another shape', () => {
  const ast = program(
    block('standards', {
      git: { types: 'GIT_TYPES', scope: { id: 'SCOPE_ID' }, example: { id: 'EXAMPLE_ID' } },
      diagrams: { types: 'DIAGRAM_TYPES' },
      config: { eslint: { ext: 'ESLINT_EXT' }, viteRoot: { id: 'VITE_ID' } },
    })
  );
  const markers = ['GIT_TYPES', 'SCOPE_ID', 'EXAMPLE_ID', 'DIAGRAM_TYPES', 'ESLINT_EXT', 'VITE_ID'];

  it.each(['claude', 'cursor', 'github', 'factory', 'antigravity', 'opencode'])(
    '%s prints each value once',
    (name) => {
      const output = render(name, ast);

      for (const marker of markers) {
        expect(output.split(marker), marker).toHaveLength(2);
      }
      expect(output).not.toMatch(/(ESLint|Vite root|Scope): *$/m);
    }
  );
});

describe('@knowledge fields under a declared title', () => {
  const knowledge = createBlock(
    'knowledge',
    {
      type: 'MixedContent',
      text: { type: 'TextContent', value: 'Intro.\n\n## Sub\n\nSub text.', loc },
      properties: { api: 'FIELD_MARKER' },
      loc,
    },
    1
  );
  knowledge.canonicalBody = createBlockBody(
    [
      {
        type: 'PresentationEntry',
        title: 'My Notes',
        source: 'explicit',
        loc,
        titleLoc: loc,
      },
    ],
    loc
  );
  const ast = createProgram([knowledge]);

  it.each(['claude', 'cursor', 'github', 'factory', 'antigravity', 'opencode'])(
    '%s puts them above the subsections',
    (name) => {
      const output = render(name, ast);

      expect(output.indexOf('FIELD_MARKER')).toBeGreaterThan(-1);
      expect(output.indexOf('FIELD_MARKER')).toBeLessThan(output.indexOf('Sub text.'));
      expect(output.indexOf('FIELD_MARKER')).toBeLessThan(output.indexOf('## Sub'));
    }
  );
});

describe('list values', () => {
  it('keeps blank lines of a value empty', () => {
    const value = text('```sh\none\n\ntwo\n```');

    const output = render('claude', program(block('knowledge', { api: value })));

    expect(output).toContain('- Api:\n  ```sh\n  one\n\n  two\n  ```');
  });

  it('cursor lists @context git-commits entries', () => {
    const output = render(
      'cursor',
      program(block('context', { 'git-commits': { format: 'FMT_MARKER' } }))
    );

    expect(output).toContain('- format: FMT_MARKER');
  });
});
