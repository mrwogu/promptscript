import { describe, expect, it } from 'vitest';
import type { BlockContent, Program } from '@promptscript/core';
import { createBlockBody, isPromptTarget } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import type { FormatOptions, FormatterOutput } from '../types.js';
import { createAstBuilders } from './ast-builders.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('knowledge.prs');
const loc = createLoc(1);

const program = (content: BlockContent): Program =>
  createProgram([createBlock('knowledge', content, 1)]);

const properties = {
  extra: 'FIELD_MARKER',
  apiDocs: ['ARRAY_MARKER'],
  nested: { inner: 'NESTED_MARKER' },
  strictMode: true,
};
const fieldsOnly = program({ type: 'ObjectContent', properties, loc });
const withText = program({
  type: 'MixedContent',
  text: { type: 'TextContent', value: '## Reference\n\nTEXT_MARKER', loc },
  properties,
  listItems: ['LIST_MARKER'],
  loc,
});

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

const FIELD_MARKERS = ['FIELD_MARKER', 'ARRAY_MARKER', 'NESTED_MARKER', 'Strict Mode'];

function expectOnce(output: string, markers: string[]): void {
  for (const marker of markers) {
    expect(output.split(marker), marker).toHaveLength(2);
  }
}

describe('@knowledge fields', () => {
  it.each(cases)('$name $version renders them', ({ name, version }) => {
    const output = render(name, fieldsOnly, { version });

    expect(output).toContain('Knowledge');
    for (const marker of FIELD_MARKERS) {
      expect(output, marker).toContain(marker);
    }
  });

  it.each(cases)('$name $version renders them next to text', ({ name, version }) => {
    const output = render(name, withText, { version });

    for (const marker of [...FIELD_MARKERS, 'TEXT_MARKER', 'LIST_MARKER']) {
      expect(output, marker).toContain(marker);
    }
  });

  it.each(['claude', 'cursor', 'github', 'factory', 'antigravity', 'codex'])(
    '%s prints each value once',
    (name) => {
      const output = render(name, withText, {});

      expectOnce(output, [...FIELD_MARKERS, 'TEXT_MARKER', 'LIST_MARKER']);
    }
  );

  it('lists dash entries without a label', () => {
    const dashed = program({
      type: 'ObjectContent',
      properties: { items: ['FIRST_MARKER', 'SECOND_MARKER'] },
      loc,
    });

    const output = render('claude', dashed, {});

    expect(output).toContain('- FIRST_MARKER');
    expect(output).toContain('- SECOND_MARKER');
    expect(output).not.toContain('Items:');
  });

  it('factory split rules put them in the knowledge rule', () => {
    const output = render('factory', fieldsOnly, {
      version: 'full',
      targetConfig: { rulesMode: 'split' },
    });

    expectOnce(output, FIELD_MARKERS);
  });

  it.each(['claude', 'cursor', 'github', 'factory', 'antigravity'])(
    '%s does not repeat a declared knowledge title',
    (name) => {
      const titled = program({
        type: 'MixedContent',
        text: { type: 'TextContent', value: 'TEXT_MARKER', loc },
        properties: { extra: 'FIELD_MARKER' },
        loc,
      });
      titled.blocks[0]!.canonicalBody = createBlockBody(
        [
          {
            type: 'PresentationEntry',
            title: 'TITLE_MARKER',
            source: 'explicit',
            loc,
            titleLoc: loc,
          },
        ],
        loc
      );

      expectOnce(render(name, titled, {}), ['TITLE_MARKER', 'TEXT_MARKER', 'FIELD_MARKER']);
    }
  );

  it('keeps the Knowledge title for fields under the XML convention', () => {
    const output = render('claude', fieldsOnly, { convention: 'xml' });

    expect(output).toContain('FIELD_MARKER');
  });
});
