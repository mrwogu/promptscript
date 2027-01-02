import { describe, expect, it } from 'vitest';
import { fenceNames, promptscriptLanguage } from './promptscript-language.mjs';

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
