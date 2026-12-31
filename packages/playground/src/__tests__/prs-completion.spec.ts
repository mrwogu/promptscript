import { describe, it, expect } from 'vitest';
import { compile } from '@promptscript/browser-compiler';
import { BLOCK_TYPES, EDITOR_CATALOGUE } from '@promptscript/core';
import { createPrsCompletionProvider } from '../utils/prs-language';

interface Suggestion {
  label: string;
  insertText: string;
  range: { startColumn: number; endColumn: number };
}

const monaco = {
  languages: {
    CompletionItemKind: { Keyword: 14, Field: 3 },
    CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
  },
};

/** Ask for completions with the cursor at the end of the text. */
function complete(text: string): Suggestion[] {
  const lines = text.split('\n');
  const line = lines[lines.length - 1]!;
  const column = line.length + 1;
  const word = line.split(/[^\w-]/).at(-1)!;
  const model = {
    getWordUntilPosition: () => ({ word, startColumn: column - word.length, endColumn: column }),
    getValueInRange: () => text,
  };
  const provider = createPrsCompletionProvider(monaco as never);
  const result = provider.provideCompletionItems(
    model as never,
    { lineNumber: lines.length, column } as never,
    {} as never,
    {} as never
  ) as { suggestions: Suggestion[] };
  return result.suggestions;
}

/** The text of a snippet when the user keeps all its placeholders. */
function expand(snippet: string): string {
  return snippet.replace(/\$\{\d+:((?:[^{}]|\{\{[^}]*\}\}|\$\{\d+:[^}]*\})*)\}/g, (_, value) =>
    expand(value)
  );
}

describe('PRS completion', () => {
  const suggestions = complete('');

  it('offers every block and every directive', () => {
    const labels = suggestions.map((s) => s.label);
    for (const name of [...BLOCK_TYPES, 'meta', 'inherit', 'use', 'extend', 'override', 'header']) {
      expect(labels).toContain(`@${name}`);
    }
    expect(new Set(labels).size).toBe(labels.length);
  });

  for (const { name, snippet: insertText, snippetVersion } of EDITOR_CATALOGUE) {
    const label = `@${name}`;
    const META = `@meta { id: "test" syntax: "${snippetVersion}" }\n`;
    const IMPORTED = `${META}@standards { testing: ["Jest"] }\n`;
    it(`inserts a ${label} which compiles`, async () => {
      expect(suggestions.find((item) => item.label === label)?.insertText).toBe(insertText);
      const snippet = expand(insertText);
      expect(snippet).not.toContain('${');
      const sources: Record<string, string> = {
        '@meta': snippet,
        '@inherit': `${META}${snippet}`,
        '@use': `${META}${snippet}`,
        '@extend': `${META}@inherit ./base\n${snippet}`,
        '@override': `${META}@inherit ./base\n${snippet}`,
        '@header': `${META}@standards {\n  ${snippet}\n  testing: ["Jest"]\n}`,
      };

      const result = await compile(
        {
          'project.prs': sources[label] ?? `${META}${snippet}`,
          'base.prs': IMPORTED,
          'rules.prs': IMPORTED,
        },
        'project.prs',
        { formatters: [{ name: 'claude' }, { name: 'bundle' }] }
      );

      expect(result.errors).toEqual([]);
    });
  }

  it.each([
    '@meta { id: "a" }\n\n@',
    '@context {\n  @',
    '@use ./rules\n@',
    '@extend standards.testing { a: 1 }\n@',
  ])('offers each directive after an @ in the middle of a file: %j', (text) => {
    expect(complete(text).map((item) => item.label)).toEqual(suggestions.map((s) => s.label));
  });

  it('offers fields at the right level', () => {
    expect(complete('@meta { sy')).toContainEqual(
      expect.objectContaining({ label: 'syntax', insertText: 'syntax: ', detail: 'string' })
    );
    expect(complete('@guards { ')).toContainEqual(expect.objectContaining({ label: 'globs' }));
    expect(complete('@guards { api: { ')).toContainEqual(
      expect.objectContaining({ label: 'applyTo' })
    );
    expect(complete('@hooks { lint: { ev')).toContainEqual(
      expect.objectContaining({ label: 'event' })
    );
    expect(complete('@hooks { ').map((item) => item.label)).toEqual(
      suggestions.map((s) => s.label)
    );
  });

  it('inserts just the target after @extend and leaves paths alone', () => {
    expect(complete('@extend st').map((item) => item.insertText)).toEqual(BLOCK_TYPES);
    expect(complete('@inherit @')).toEqual([]);
    expect(complete('@use ./')).toEqual([]);
  });

  it('replaces a typed "@" with the directive, so it is not doubled', () => {
    for (const text of ['@', '@me', '  @me']) {
      const meta = complete(text).find((s) => s.label === '@meta')!;
      expect(meta.range.startColumn).toBe(text.indexOf('@') + 1);
      expect(meta.range.endColumn).toBe(text.length + 1);
    }
    expect(complete('me')[0]!.range.startColumn).toBe(1);
  });

  it.each([
    ['a text block', '@identity {\n  """\n  Use @'],
    ['a string', '@standards {\n  code: ["ping @'],
    ['a comment', '# see @'],
    ['an email address', '  owner: a@'],
  ])('offers nothing inside %s', (_, text) => {
    expect(complete(text)).toEqual([]);
  });

  it('offers directives again after a text block', () => {
    expect(complete('@identity {\n  """\n  x\n  """\n}\n@').length).toBeGreaterThan(0);
  });
});
