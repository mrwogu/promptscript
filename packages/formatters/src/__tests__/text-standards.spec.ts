import { describe, expect, it } from 'vitest';
import type { Program } from '@promptscript/core';
import { isPromptTarget } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import type { FormatOptions, FormatterOutput } from '../types.js';
import { createAstBuilders } from './ast-builders.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('text.prs');

const text = (value: string): { type: 'TextContent'; value: string; loc: typeof loc } => ({
  type: 'TextContent',
  value,
  loc,
});
const loc = createLoc(1);

const VERSIONS = ['simple', 'multifile', 'full'] as const;

function render(name: string, ast: Program, options: FormatOptions): string {
  const Formatter = BUILTIN_FORMATTERS[name as keyof typeof BUILTIN_FORMATTERS];
  const collect = (output: FormatterOutput): string =>
    [output.content, ...(output.additionalFiles ?? []).map(collect)].join('\n');
  return collect(new Formatter().format(ast, options));
}

function supportedVersions(name: string): string[] {
  const Formatter = BUILTIN_FORMATTERS[name as keyof typeof BUILTIN_FORMATTERS];
  const supported = Object.keys(Formatter.getSupportedVersions());
  return VERSIONS.filter((version) => supported.includes(version));
}

// Prompt targets render only @prompt blocks, so they never render standards alone.
const cases = Object.keys(BUILTIN_FORMATTERS)
  .filter((name) => !isPromptTarget(name))
  .flatMap((name) => [undefined, ...supportedVersions(name)].map((version) => ({ name, version })));

const LEGACY_TEXT = `## Testing rules

  Always write tests TEXT_MARKER.

  - Keep BULLET_MARKER short`;

describe('@standards text form', () => {
  const textOnly = createProgram([createBlock('standards', text(LEGACY_TEXT), 1)]);
  const textWithKeys = createProgram([
    createBlock(
      'standards',
      {
        type: 'MixedContent',
        text: text(LEGACY_TEXT),
        properties: { security: ['Validate KEY_MARKER'] },
        loc,
      },
      1
    ),
  ]);

  it.each(cases)('$name $version keeps the text', ({ name, version }) => {
    const output = render(name, textOnly, { version });

    expect(output).toContain('TEXT_MARKER');
    expect(output).toContain('BULLET_MARKER');
  });

  it.each(cases)('$name $version keeps the text next to keys', ({ name, version }) => {
    const output = render(name, textWithKeys, { version });

    expect(output).toContain('TEXT_MARKER');
    expect(output).toContain('BULLET_MARKER');
    expect(output).toContain('KEY_MARKER');
  });

  it('factory split rules keep the text next to keys', () => {
    const output = render('factory', textWithKeys, {
      version: 'full',
      targetConfig: { rulesMode: 'split' },
    });

    expect(output).toContain('TEXT_MARKER');
    expect(output).toContain('KEY_MARKER');
  });
});

describe('@standards sections written as a list or a string', () => {
  const ast = createProgram([
    createBlock(
      'standards',
      {
        type: 'ObjectContent',
        properties: {
          git: ['GIT_MARKER'],
          config: 'CONFIG_MARKER',
          documentation: ['DOC_MARKER'],
          diagrams: ['DIAGRAM_MARKER'],
        },
        loc,
      },
      1
    ),
  ]);

  it.each(cases)('$name $version keeps them', ({ name, version }) => {
    const output = render(name, ast, { version });

    for (const marker of ['GIT_MARKER', 'CONFIG_MARKER', 'DOC_MARKER', 'DIAGRAM_MARKER']) {
      expect(output, marker).toContain(marker);
    }
  });
});

describe('custom keys of @standards sections', () => {
  const ast = createProgram([
    createBlock(
      'standards',
      {
        type: 'ObjectContent',
        properties: {
          git: { branch: 'GIT_MARKER' },
          config: { prettier: 'CONFIG_MARKER' },
          documentation: { adr: 'DOC_MARKER' },
          diagrams: { style: 'DIAGRAM_MARKER' },
        },
        loc,
      },
      1
    ),
  ]);

  it.each(cases)('$name $version keeps them', ({ name, version }) => {
    const output = render(name, ast, { version });

    for (const marker of ['GIT_MARKER', 'CONFIG_MARKER', 'DOC_MARKER', 'DIAGRAM_MARKER']) {
      expect(output, marker).toContain(marker);
    }
  });
});

describe('@standards keys that replace a built-in default', () => {
  const ast = createProgram([
    createBlock(
      'standards',
      {
        type: 'ObjectContent',
        properties: {
          git: { format: 'Gitmoji', reference: 'https://example.com/REF_MARKER' },
          diagrams: { format: 'Mermaid', example: 'graph TD\n  EXAMPLE_MARKER --> B' },
        },
        loc,
      },
      1
    ),
  ]);

  it.each(cases)('$name $version keeps the values', ({ name, version }) => {
    const output = render(name, ast, { version: version ?? 'simple' });
    expect(output).toContain('REF_MARKER');
    expect(output).toContain('EXAMPLE_MARKER');
  });

  it.each(['github', 'antigravity'])('%s uses them instead of the defaults', (name) => {
    const output = render(name, ast, {});

    expect(output.split('REF_MARKER')).toHaveLength(2);
    expect(output.split('EXAMPLE_MARKER')).toHaveLength(2);
    expect(output).not.toContain('conventionalcommits.org');
    expect(output).not.toContain('flowchart LR');
  });

  it.each(['github', 'antigravity'])('%s lists a reference without a format', (name) => {
    const withoutFormat = createProgram([
      createBlock(
        'standards',
        { type: 'ObjectContent', properties: { git: { reference: 'REF_MARKER' } }, loc },
        1
      ),
    ]);

    expect(render(name, withoutFormat, {})).toContain('Reference: REF_MARKER');
  });
});
