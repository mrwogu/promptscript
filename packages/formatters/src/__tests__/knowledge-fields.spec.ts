import { describe, expect, it } from 'vitest';
import type { BlockContent, Program } from '@promptscript/core';
import { createBlockBody } from '@promptscript/core';
import { createAstBuilders } from './ast-builders.js';
import { renderTarget, TARGET_CASES } from './render-targets.js';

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

const FIELD_MARKERS = ['FIELD_MARKER', 'ARRAY_MARKER', 'NESTED_MARKER', 'Strict Mode'];

function expectOnce(output: string, markers: string[]): void {
  for (const marker of markers) {
    expect(output.split(marker), marker).toHaveLength(2);
  }
}

describe('@knowledge fields', () => {
  it.each(TARGET_CASES)('$name $version renders them', ({ name, version }) => {
    const output = renderTarget(name, fieldsOnly, { version });

    expect(output).toContain('Knowledge');
    for (const marker of FIELD_MARKERS) {
      expect(output, marker).toContain(marker);
    }
  });

  it.each(TARGET_CASES)('$name $version renders them next to text', ({ name, version }) => {
    const output = renderTarget(name, withText, { version });

    for (const marker of [...FIELD_MARKERS, 'TEXT_MARKER', 'LIST_MARKER']) {
      expect(output, marker).toContain(marker);
    }
  });

  it.each(['claude', 'cursor', 'github', 'factory', 'antigravity', 'codex'])(
    '%s prints each value once',
    (name) => {
      const output = renderTarget(name, withText, {});

      expectOnce(output, [...FIELD_MARKERS, 'TEXT_MARKER', 'LIST_MARKER']);
    }
  );

  it('lists dash entries without a label', () => {
    const dashed = program({
      type: 'ObjectContent',
      properties: { items: ['FIRST_MARKER', 'SECOND_MARKER'] },
      loc,
    });

    const output = renderTarget('claude', dashed, {});

    expect(output).toContain('- FIRST_MARKER');
    expect(output).toContain('- SECOND_MARKER');
    expect(output).not.toContain('Items:');
  });

  it('factory split rules put them in the knowledge rule', () => {
    const output = renderTarget('factory', fieldsOnly, {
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

      expectOnce(renderTarget(name, titled, {}), ['TITLE_MARKER', 'TEXT_MARKER', 'FIELD_MARKER']);
    }
  );

  it.each(['claude', 'github', 'cursor', 'antigravity', 'factory'])(
    '%s keeps inline code in the text as written',
    (name) => {
      const ast = program({ type: 'TextContent', value: 'Call `__init__` or __x__.', loc });

      const output = renderTarget(name, ast, {});

      expect(output.split('\n')).toContain('Call `__init__` or \\_\\_x\\_\\_.');
    }
  );

  describe('escaping', () => {
    const properties = { extra: '__tests__', glob: 'src/*' };
    const escaped = String.raw`- Extra: \_\_tests\_\_
- Glob: src/\*`;
    const untitled = program({ type: 'ObjectContent', properties, loc });
    const titled = program({
      type: 'MixedContent',
      text: { type: 'TextContent', value: 'TEXT_MARKER', loc },
      properties,
      loc,
    });
    titled.blocks[0]!.canonicalBody = createBlockBody(
      [{ type: 'PresentationEntry', title: 'Title', source: 'explicit', loc, titleLoc: loc }],
      loc
    );
    const split = { version: 'full', targetConfig: { rulesMode: 'split' } } as const;

    it.each([
      ['claude', 'untitled', untitled, {}],
      ['claude', 'titled', titled, {}],
      ['github', 'titled', titled, {}],
      ['factory', 'titled', titled, {}],
      ['factory split', 'untitled', untitled, split],
      ['factory split', 'titled', titled, split],
    ])('%s escapes %s fields', (name, _title, ast, options) => {
      const output = renderTarget(name.split(' ')[0]!, ast, options);

      expect(output).toContain(escaped);
    });

    it.each([
      ['claude', {}],
      ['factory', split],
    ])('%s keeps them as written with verbatimMarkdown', (name, options) => {
      const output = renderTarget(name, titled, { ...options, verbatimMarkdown: true });

      expect(output).toContain('- Extra: __tests__\n- Glob: src/*');
    });

    it('factory split escapes the values of a standards topic', () => {
      const ast = createProgram([
        createBlock(
          'standards',
          { type: 'ObjectContent', properties: { naming: ['__name__', '`__x__` in src/*'] }, loc },
          1
        ),
      ]);

      const output = renderTarget('factory', ast, split);

      expect(output).toContain(String.raw`- \_\_name\_\_`);
      expect(output.split('\n')).toContain('- `__x__` in src/\\*');
    });
  });

  it('keeps the Knowledge title for fields under the XML convention', () => {
    const output = renderTarget('claude', fieldsOnly, { convention: 'xml' });

    expect(output).toContain('FIELD_MARKER');
  });
});
