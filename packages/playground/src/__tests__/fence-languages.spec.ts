import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { FENCE_LANGUAGES, diffThemeRules, registerDiffLanguage } from '../utils/fence-languages';
import { prsLanguageDefinition } from '../utils/prs-language';

interface Grammar {
  repository: Record<string, { begin?: string }>;
}

const grammar = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../../../apps/vscode/syntaxes/promptscript.tmLanguage.json'),
    'utf-8'
  )
) as Grammar;

/** Fence names of the VS Code extension and the docs site. */
const grammarNames = Object.entries(grammar.repository)
  .filter(([rule]) => rule.startsWith('fenced-'))
  .flatMap(([, { begin = '' }]) => /\(([\w|]+)\)/.exec(begin)?.[1]?.split('|') ?? []);

type FenceRule = [RegExp, { next: string; nextEmbedded?: string }];

const isFenceRule = (rule: unknown): rule is FenceRule =>
  Array.isArray(rule) && typeof rule[1] === 'object' && 'nextEmbedded' in rule[1];

/** Language which the first matching rule of a text block gives to the code. */
function embeddedLanguage(state: string, line: string): string | undefined {
  for (const [pattern, action] of prsLanguageDefinition.tokenizer[state]!.filter((rule) =>
    isFenceRule(rule)
  )) {
    const match = new RegExp(`^(?:${pattern.source})`).exec(line);
    if (match) return action.nextEmbedded!.replace('$2', match[2]!);
  }
  return undefined;
}

describe('fence languages', () => {
  it('have the same names as the TextMate grammar', () => {
    const names = Object.values(FENCE_LANGUAGES).flat();

    expect(new Set(names)).toEqual(new Set(grammarNames));
    expect(names).toHaveLength(grammarNames.length);
  });

  describe.each(['multilineString', 'fencedString'])('in %s', (state) => {
    it.each(Object.entries(FENCE_LANGUAGES))('gives %s to all its names', (id, names) => {
      for (const name of names) {
        expect(embeddedLanguage(state, `\`\`\`${name}`)).toBe(id);
        expect(embeddedLanguage(state, `\`\`\`${name} title="a"`)).toBe(id);
      }
    });

    it.each(['java', 'sql-extra', 'c++'])('leaves %s to Monaco', (name) => {
      expect(embeddedLanguage(state, `\`\`\`${name}`)).toBe(name);
    });

    it('embeds nothing for a fence without a name', () => {
      expect(embeddedLanguage(state, '```')).toBeUndefined();
    });
  });
});

describe('diff language', () => {
  it.each([
    ['    + new', 'diff.inserted'],
    ['- old', 'diff.deleted'],
    ['@@ -1 +1 @@', 'diff.header'],
    ['+++ b/file', 'diff.header'],
    ['--- a/file', 'diff.header'],
    [' same', ''],
  ])('reads %j as %j', (line, token) => {
    const setMonarchTokensProvider = vi.fn();
    const monaco = { languages: { register: vi.fn(), setMonarchTokensProvider } };

    registerDiffLanguage(monaco as never);

    const [id, { tokenizer }] = setMonarchTokensProvider.mock.calls[0]!;
    const rule = tokenizer.root.find(([pattern]: [RegExp]) => pattern.test(line));
    expect(monaco.languages.register).toHaveBeenCalledWith({ id });
    expect(rule[1]).toBe(token);
  });

  it('has a colour for every token', () => {
    expect(diffThemeRules.map((rule) => rule.token)).toEqual([
      'diff.header',
      'diff.inserted',
      'diff.deleted',
    ]);
  });
});
