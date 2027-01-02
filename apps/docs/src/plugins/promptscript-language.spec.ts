import { describe, expect, it } from 'vitest';
import {
  fenceNames,
  languagesWithoutColours,
  promptscriptLanguage,
} from './promptscript-language.mjs';

describe('fenceNames', () => {
  it('reads the names from the begin pattern', () => {
    expect(fenceNames({ begin: String.raw`(\`{3,})(python|py)\b[^\n]*$` })).toEqual([
      'python',
      'py',
    ]);
  });

  it.each([undefined, {}, { begin: String.raw`(\`{3,})([\w+#.-]*)[^\n]*$` }])(
    'finds none in %j',
    (rule) => {
      expect(fenceNames(rule)).toEqual([]);
    }
  );
});

describe('promptscriptLanguage', () => {
  it('names the language of every fence rule', () => {
    const grammar = {
      scopeName: 'source.prs',
      repository: {
        comment: { begin: '(a|b)' },
        'fenced-code': { patterns: [] },
        'fenced-python': { begin: '(`{3,})(python|py)' },
        'fenced-sql': { begin: '(`{3,})(sql)' },
      },
    };

    const language = promptscriptLanguage(grammar);

    expect(language).toEqual({
      ...grammar,
      name: 'promptscript',
      aliases: ['prs'],
      embeddedLangsLazy: ['python', 'sql'],
    });
  });

  it('takes a grammar without a repository', () => {
    expect(promptscriptLanguage({}).embeddedLangsLazy).toEqual([]);
  });
});

describe('languagesWithoutColours', () => {
  const fence = { text: '```', scopes: ['punctuation.definition.fence.prs'] };
  const named = (text: string) => ({ text, scopes: ['fenced_code.block.language.prs'] });
  const plainCode = { text: 'return 1', scopes: ['meta.embedded.block.prs'] };
  const pythonCode = { text: 'return', scopes: ['meta.embedded.block.python', 'keyword'] };

  it('reports a known language whose code is plain text', () => {
    const parts = [fence, named('python'), plainCode, fence];

    expect(languagesWithoutColours(parts, ['python'])).toEqual(['python']);
  });

  it('does not give the name of a fence to the next one without a name', () => {
    const parts = [fence, named('python'), pythonCode, fence, fence, plainCode, fence];

    expect(languagesWithoutColours(parts, ['python'])).toEqual([]);
  });

  it('leaves out a language without a fence rule', () => {
    const parts = [fence, named('mermaid'), plainCode, fence];

    expect(languagesWithoutColours(parts, ['python'])).toEqual([]);
  });
});
