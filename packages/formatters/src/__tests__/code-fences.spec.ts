import { describe, expect, it } from 'vitest';
import type { BlockContent, Program } from '@promptscript/core';
import { isPromptTarget } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import { createFenceTracker } from '../code-fences.js';
import type { FormatOptions, FormatterOutput } from '../types.js';
import { createAstBuilders } from './ast-builders.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('fences.prs');
const loc = createLoc(1);

const text = (value: string): BlockContent => ({ type: 'TextContent', value, loc });
const program = (block: string, value: string): Program =>
  createProgram([createBlock(block, text(value), 1)]);

function render(name: string, ast: Program, options: FormatOptions): string {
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

describe('code in @identity', () => {
  it.each(cases)('$name $version keeps its indentation', ({ name, version }) => {
    const ast = program(
      'identity',
      'You are a dev.\n\n```python\ndef f():\n    return 1\n\n\n    # done\n```\n\n~~~\n__init__:\n  - key\n~~~'
    );

    const output = render(name, ast, { version });

    expect(output).toContain('def f():\n    return 1\n\n\n    # done\n');
    expect(output).toContain('~~~\n__init__:\n  - key\n~~~');
  });

  it.each(cases)('$name $version keeps it inside a list item', ({ name, version }) => {
    const ast = program(
      'identity',
      'You are a dev.\n\n- step:\n\n  ```python\n  if ready:\n      go()\n  ```'
    );

    const output = render(name, ast, { version });

    expect(output).toMatch(/^( *)if ready:\n\1 {4}go\(\)$/m);
  });
});

describe('a tilde line inside a backtick fence', () => {
  const fenced = 'Intro.\n\n````text\n~~~\n# not a heading\n```\n# nor this\n````';

  describe.each(['identity', 'context', 'knowledge', 'standards'])('in @%s', (block) => {
    it.each(cases)('$name $version leaves the code alone', ({ name, version }) => {
      const output = render(name, program(block, `## Title\n\n${fenced}`), { version });

      if (output.includes('not a heading')) {
        expect(output).toContain('~~~\n# not a heading\n```\n# nor this\n````');
      }
    });
  });

  it.each(['claude', 'cursor', 'github', 'factory', 'antigravity'])(
    '%s prints every block',
    (name) => {
      for (const block of ['identity', 'context', 'knowledge', 'standards']) {
        expect(render(name, program(block, fenced), {}), block).toContain('# not a heading');
      }
    }
  );
});

describe('a fence that opens on a list marker line', () => {
  const identity = (value: string): Program =>
    createProgram([createBlock('identity', { type: 'TextContent', value, loc }, 1)]);

  describe.each(['-', '1.'])('%s', (marker) => {
    const pad = ' '.repeat(marker.length + 1);
    const source = [
      'You are a dev.',
      '',
      `${marker} \`\`\`js`,
      `${pad}if (a) {`,
      `${pad}  b();`,
      `${pad}}`,
      `${pad}\`\`\``,
      '',
      '## After',
      '',
      '    TRAILING __name__',
    ].join('\n');

    it.each(cases)('$name $version closes it', ({ name, version }) => {
      const output = render(name, identity(source), { version });

      expect(output).toContain(
        `${marker} \`\`\`js\n${pad}if (a) {\n${pad}  b();\n${pad}}\n${pad}\`\`\``
      );
      expect(output).not.toContain('    TRAILING __name__\n```');
    });

    it.each(['claude', 'github', 'antigravity'])('%s treats the text below as text', (name) => {
      const output = render(name, identity(source), {});

      expect(output).toContain('\nTRAILING \\_\\_name\\_\\_');
    });
  });
});

describe('a fence in a list item with tabs', () => {
  it.each([
    ['after a space', '- '],
    ['after a tab', '-\t'],
  ])('ends at its closer when it opens %s', (_name, marker) => {
    // Arrange
    const ast = program(
      'identity',
      `Intro.\n\n${marker}\`\`\`js\n\tif (a) {\n\t\tb();\n\t}\n\t\`\`\`\n\nTRAILING __name__`
    );

    // Act
    const output = render('claude', ast, {});

    // Assert
    expect(output).toMatch(/if \(a\) \{\n\s+b\(\);\n/);
    expect(output).toContain(String.raw`TRAILING \_\_name\_\_`);
  });

  it('is code from the opener to the closer', () => {
    const track = createFenceTracker();

    const kinds = ['- ```js', '\ta', '\t```', '- p'].map((line) => track(line));

    expect(kinds).toEqual(['open', 'code', 'close', 'text']);
  });
});

describe('a fence left open in a list item', () => {
  it('ends with the item', () => {
    const ast = program('identity', 'Intro.\n\n- ```js\n  code()\n\nTRAILING __name__');

    const output = render('claude', ast, {});

    expect(output).toContain(String.raw`TRAILING \_\_name\_\_`);
  });
});
