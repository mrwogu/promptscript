import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { BlockContent, Program, Value } from '@promptscript/core';
import { isPromptTarget } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import type { FormatOptions, FormatterOutput } from '../types.js';
import { createAstBuilders } from './ast-builders.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('/leaked/path.prs');
const loc = createLoc(1);

/**
 * A text value, as the parser builds it (`"""..."""`), or the same text as a string. The
 * parser removes the common indentation, so an indented line is meant to be indented.
 */
type Wrap = (value: string) => Value;

const asTextBlock: Wrap = (value) => ({ type: 'TextContent', value, loc });
const asString: Wrap = (value) => value;

const object = (properties: Record<string, Value>): BlockContent => ({
  type: 'ObjectContent',
  properties,
  loc,
});

function buildProgram(t: Wrap): Program {
  const lines = (name: string): Value =>
    t(`${name} first\n    ${name} second\n      ${name} third`);
  return createProgram([
    createBlock(
      'context',
      object({
        note: lines('CONTEXT_FIELD'),
        list: ['plain', t('CONTEXT_ITEM')],
        nested: { inner: t('CONTEXT_NESTED') },
        architecture: t('CONTEXT_ARCH'),
        techStack: [t('CONTEXT_STACK')],
        languages: [t('CONTEXT_LANGUAGE')],
        runtime: t('CONTEXT_RUNTIME'),
        monorepo: { tool: t('CONTEXT_TOOL'), packageManager: t('CONTEXT_PM') },
      }),
      1
    ),
    createBlock(
      'standards',
      object({
        code: lines('CODE_FIELD'),
        arr: ['plain', t('CODE_ITEM')],
        obj: { deep: t('CODE_DEEP'), more: { deeper: [t('CODE_DEEPER')] } },
        typescript: { rule: lines('TS_RULE') },
        git: { format: t('GIT_FORMAT'), types: [t('GIT_TYPE')] },
        config: { eslint: t('CONFIG_ESLINT'), custom: t('CONFIG_CUSTOM') },
        documentation: { verifyBefore: t('DOC_ITEM') },
        diagrams: { format: t('DIAGRAM_FORMAT'), types: [t('DIAGRAM_TYPE')] },
      }),
      2
    ),
    createBlock('knowledge', object({ extra: t('KNOWLEDGE_FIELD') }), 3),
    createBlock('restrictions', object({ items: [lines('RESTRICTION_ITEM')] }), 4),
    createBlock('shortcuts', object({ '/single': t('SHORTCUT_TEXT') }), 5),
  ]);
}

function render(name: string, ast: Program, options: FormatOptions): string {
  const Formatter = BUILTIN_FORMATTERS[name as keyof typeof BUILTIN_FORMATTERS];
  const collect = (output: FormatterOutput): string =>
    [output.path, output.content, ...(output.additionalFiles ?? []).map(collect)].join('\n');
  return collect(new Formatter().format(ast, options));
}

const targets = Object.keys(BUILTIN_FORMATTERS).filter((name) => !isPromptTarget(name));
const cases = targets.flatMap((name) => {
  const Formatter = BUILTIN_FORMATTERS[name as keyof typeof BUILTIN_FORMATTERS];
  return Object.keys(Formatter.getSupportedVersions()).map((version) => ({ name, version }));
});

describe('text block values', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(cases)('$name $version renders them like strings', ({ name, version }) => {
    const output = render(name, buildProgram(asTextBlock), { version });

    expect(output).not.toMatch(/TextContent|\[object Object\]|leaked|loc:/);
    expect(output).toBe(render(name, buildProgram(asString), { version }));
  });

  it('factory split rules render them like strings', () => {
    const options: FormatOptions = { version: 'full', targetConfig: { rulesMode: 'split' } };

    const output = render('factory', buildProgram(asTextBlock), options);

    expect(output).not.toMatch(/TextContent|\[object Object\]|leaked|loc:/);
    expect(output).toBe(render('factory', buildProgram(asString), options));
  });

  it.each(['claude', 'cursor', 'github', 'factory', 'antigravity'])(
    '%s keeps every standards value and all of its lines',
    (name) => {
      const output = render(name, buildProgram(asTextBlock), { version: 'simple' });

      expect(output).toMatch(/^( *)- .*CODE_FIELD first\n\1 {6}CODE_FIELD second\n/m);
      for (const marker of [
        'CODE_FIELD first',
        'CODE_FIELD second',
        'CODE_ITEM',
        'CODE_DEEP',
        'CODE_DEEPER',
        'TS_RULE second',
        'GIT_FORMAT',
        'GIT_TYPE',
        'CONFIG_ESLINT',
        'DOC_ITEM',
        'DIAGRAM_FORMAT',
        'DIAGRAM_TYPE',
        'RESTRICTION_ITEM second',
        'SHORTCUT_TEXT',
      ]) {
        expect(output, marker).toContain(marker);
      }
    }
  );

  it('leaves expressions and null values as they are', () => {
    const ast = createProgram([
      createBlock(
        'standards',
        object({
          limits: {
            retries: { type: 'TypeExpression', kind: 'range', params: [1, 3], loc },
            stack: { type: 'TemplateExpression', name: 'framework', loc },
            none: null,
          },
        }),
        1
      ),
    ]);

    const output = render('claude', ast, {});

    expect(output).toContain('retries: range(1, 3)');
    expect(output).toContain('stack: {{framework}}');
    expect(output).not.toContain('none');
  });
});
