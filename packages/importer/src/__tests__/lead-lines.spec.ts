import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { importContent } from '../importer.js';
import { importMultipleFiles, type MultiImportResult } from '../multi-importer.js';

const NAMES = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md'];
const FENCE = '```sh\npnpm test\n```';
const OTHER_FENCE = '```sh\npnpm lint\n```';

describe('lines that lead to a list', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-import-leads-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function importSources(sources: Record<string, string>): Promise<MultiImportResult> {
    const paths: string[] = [];
    for (const [name, content] of Object.entries(sources)) {
      const path = join(dir, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
      paths.push(path);
    }
    return importMultipleFiles(paths, { projectName: 'repro' });
  }

  const importTexts = (...texts: string[]): Promise<MultiImportResult> =>
    importSources(Object.fromEntries(texts.map((text, index) => [NAMES[index]!, text])));

  /** The text of the text block in a file, as it was before the import. */
  const textOf = (result: MultiImportResult, file = 'context.prs'): string =>
    (result.files.get(file)?.split('"""')[1] ?? '')
      .split('\n')
      .slice(1, -1)
      .map((line) => line.slice(4))
      .join('\n');

  const style = (...parts: string[]): string => `## Style\n\n${parts.join('\n\n')}\n`;

  /** What is written for the second file, when both have a "Style" section. */
  async function addedBy(first: string[], second: string[]): Promise<string> {
    const text = textOf(await importTexts(style(...first), style(...second)));
    const written = style(...first).trimEnd();
    expect(text.startsWith(written)).toBe(true);
    return text.slice(written.length).trim();
  }

  const added = (...parts: string[]): string => style(...parts).trimEnd();

  it('keeps an item under its own lead line', async () => {
    const text = await addedBy(
      ['Do not:', '- Use default exports'],
      ['Do:', '- Use tabs', 'Do not:', '- Use default exports', '- Use any']
    );

    expect(text).toBe(added('Do:', '- Use tabs', 'Do not:', '- Use any'));
  });

  it.each([
    ['a numbered list', '1. Install', '2. Build'],
    ['a list with indented items', '  - Install', '  - Build'],
    ['a nested list', '- Install\n\n  - Again', '- Build\n\n  - Again'],
    ['a code block', FENCE, OTHER_FENCE],
    ['a table', '| a |\n| - |', '| b |\n| - |'],
    ['a quote', '> Install', '> Build'],
  ])('repeats the lead line of %s', async (_name, shared, own) => {
    const text = await addedBy(['Run:', shared], ['Always:', '- Test', 'Run:', shared, own]);

    expect(text).toBe(added('Always:', '- Test', 'Run:', own));
  });

  describe('indented code', () => {
    it.each([
      ['spaces', '    pnpm a', '    pnpm b'],
      ['tabs', '\tpnpm a', '\tpnpm b'],
    ])('is compared as one block with %s', async (_name, first, second) => {
      const code = `${first}\n\n${second}`;

      expect(await addedBy(['Run:', code], ['Run:', code, 'End.'])).toBe(added('End.'));
      expect(await addedBy(['Run:', first], ['Always:', '- Test', 'Run:', code])).toBe(
        added('Always:', '- Test', 'Run:', code)
      );
    });

    it('is not joined with a text or a comment after it', async () => {
      const code = '    pnpm a';

      expect(await addedBy(['Run:', code], ['Run:', code, 'Text.', code])).toBe(
        added('Text.', code)
      );
      expect(await addedBy(['Run:', code], ['Run:', code, '<!-- a -->', '    pnpm b'])).toBe(
        added('Run:', '<!-- a -->', '    pnpm b')
      );
    });

    it.each([
      ['a code block', 'Run:\n\n    a\n\n\n\n    b\n\nEnd.'],
      ['a deeper line', 'Run:\n\n    a\n\n\n        b\n\n\n    c'],
      ['tabs', 'Run:\n\n\ta\n\n\n\tb'],
      ['a list item', '- Run:\n\n      a\n\n\n\n      b\n\n- End'],
      ['a numbered item', '1. Run:\n\n       a\n\n\n       b'],
      ['a fence in an item', '- Run:\n\n  ```\n  a\n\n\n\n  b\n  ```'],
    ])('keeps the blank lines inside %s', async (_name, text) => {
      expect(textOf(await importTexts(style(text)))).toBe(style(text).trimEnd());
    });

    it('does not compare the blank lines between paragraphs of an item', async () => {
      const item = (blanks: string): string => `- Run:\n${blanks}\n  In the root.`;

      expect(await addedBy([item('')], [item('\n\n')])).toBe('');
    });
  });

  it.each(['**Do not:**', 'Never do this', 'Never do the following.', '---'])(
    'repeats "%s" above a list',
    async (lead) => {
      const text = await addedBy([lead, '- Push'], ['Do:', '- Test', lead, '- Push', '- Drop']);

      expect(text).toBe(added('Do:', '- Test', lead, '- Drop'));
    }
  );

  it('compares an item together with its lead line', async () => {
    const text = await addedBy(['Do:', '- Push', '- Test'], ['Do not:', '- Push', 'Do:', '- Test']);

    expect(text).toBe(added('Do not:', '- Push'));
  });

  it('keeps a lead line that has the first item directly below it', async () => {
    const lead = 'Do not:\n- Push';

    expect(await addedBy([lead], ['Do:\n- Test', lead, '- Drop'])).toBe(
      added('Do:\n- Test', 'Do not:', '- Drop')
    );
    expect(await addedBy([lead], ['Do not:\n- Drop', '- Test'])).toBe(
      added('Do not:\n- Drop', '- Test')
    );
  });

  it('keeps two lead lines above each other', async () => {
    const text = await addedBy(
      ['Do not:', 'In the tests:', '- Push'],
      ['Do:', '- Test', 'Do not:', 'In the tests:', '- Push', '- Drop']
    );

    expect(text).toBe(added('Do:', '- Test', 'Do not:', 'In the tests:', '- Drop'));
  });

  it('keeps a paragraph under its lead line', async () => {
    const text = await addedBy(['Do not:', 'Push.'], ['Do:', '- Test', 'Do not:', 'Drop.']);

    expect(text).toBe(added('Do:', '- Test', 'Do not:', 'Drop.'));
  });

  it('reads over a comment between the lead line and the list', async () => {
    const lead = ['Do not:', '<!-- Ask the team -->'];
    const text = await addedBy([...lead, '- Push'], ['Do:', '- Test', ...lead, '- Push', '- Drop']);

    expect(text).toBe(added('Do:', '- Test', 'Do not:', '- Drop'));
  });

  it('does not repeat a lead line for a comment alone', async () => {
    const text = await addedBy(['Do:', '- Test'], ['Do:', '<!-- Ask\n\nthe team -->', '- Test']);

    expect(text).toBe(added('<!-- Ask\n\nthe team -->'));
  });

  it('drops a lead line without a list when another file has it above one', async () => {
    expect(await addedBy(['Do:', '- Test'], ['Do:'])).toBe('');
  });

  it('adds nothing for the same text in three files', async () => {
    const text = `${style('Do:', '- Test', 'Do not:', '- Push', '<!-- a -->', '- Run:', FENCE)}
## Other\n\nIntro\n- One\n\n- Two\n\n---\n\nEnd.\n`;

    const result = await importTexts(text, text, text);

    expect(textOf(result)).toBe(text.trimEnd());
  });

  it('counts the lines of a dropped lead line once', async () => {
    const one = await importTexts(
      style('Do not:', '- Push', '- Drop'),
      style('Do not:', '- Push', '- Drop')
    );
    const other = await importTexts(
      style('Do not:', '- Push', '- Drop'),
      style('Do not:', '- Push', '- Skip')
    );

    expect(one.deduplicatedCount).toBe(3);
    expect(other.deduplicatedCount).toBe(1);
  });

  it('compares the third file with both others', async () => {
    const result = await importTexts(
      style('Do:', '- One'),
      style('Do not:', '- Two'),
      style('Do:', '- One', '- Three', 'Do not:', '- Two', '- Four')
    );

    expect(textOf(result)).toBe(
      [
        added('Do:', '- One'),
        added('Do not:', '- Two'),
        added('Do:', '- Three', 'Do not:', '- Four'),
      ].join('\n\n')
    );
  });

  describe('code after a list item', () => {
    it.each([
      ['a code block', FENCE, OTHER_FENCE],
      ['a comment and a code block', `<!-- a -->\n\n${FENCE}`, `<!-- a -->\n\n${OTHER_FENCE}`],
      ['two code blocks', `${FENCE}\n\n${FENCE}`, `${FENCE}\n\n${OTHER_FENCE}`],
    ])('keeps the item above %s without an indent', async (_name, first, second) => {
      expect(await addedBy(['- Run:', first], ['- Run:', second])).toBe(added('- Run:', second));
    });

    it('keeps an indented text with its item when a comment is between them', async () => {
      const item = (text: string): string => `- Run:\n\n<!-- a -->\n\n  ${text}`;

      expect(await addedBy([item('In the root.')], [item('In the package.')])).toBe(
        added(item('In the package.'))
      );
    });
  });

  describe('text without a heading', () => {
    const role = 'You are a developer of the whole large shop.';

    it('moves the lead line of an identity that is not kept to context', async () => {
      const result = await importTexts(
        `${role}\n\nDo not:\n\n- Push\n`,
        'You are a bot.\n\nDo:\n\n- Test\n\nDo not:\n\n- Push\n\n- Drop\n'
      );

      expect(textOf(result)).toBe('You are a bot.\n\nDo:\n\n- Test\n\nDo not:\n\n- Drop');
    });

    it('does not put a list of one file under the lead line of another', async () => {
      const result = await importTexts(
        `${role}\n\n- Keep it short\n\n- Be kind\n`,
        'Do not:\n\n- Push\n',
        '- Test\n\n- Lint\n'
      );

      expect(textOf(result)).toBe('- Test\n\n- Lint\n\nDo not:\n\n- Push');
    });

    it.each(['    pnpm lint', FENCE])(
      'does not put code of one file into a list of another',
      async (code) => {
        const result = await importTexts(`${role}\n`, '- Test\n', `${code}\n\n- Lint\n`);

        expect(textOf(result)).toBe(`${code}\n\n- Test\n\n- Lint`);
      }
    );

    it.each([
      ['a global Cursor rule', '.cursor/rules/a.mdc', 'alwaysApply: true', 'project.prs'],
      ['a scoped Cursor rule', '.cursor/rules/a.mdc', 'globs: src/**', 'guards.prs'],
      [
        'a GitHub instruction file',
        '.github/instructions/a.instructions.md',
        'applyTo: src/**',
        'guards.prs',
      ],
    ])('keeps the indent of the first line of %s', async (_name, path, key, file) => {
      const result = await importSources({
        [path]: `---\n${key}\n---\n\n    let a;\n    let b;\n\nText.\n`,
      });

      expect(textOf(result, file)).toBe('    let a;\n    let b;\n\nText.');
    });

    it('keeps the indent of the first line when a guard holds three quotes', async () => {
      const result = await importSources({
        '.cursor/rules/a.mdc': '---\nglobs: src/**\n---\n\n    """a"""\n\nText.\n',
      });

      expect(result.files.get('guards.prs')).toContain(String.raw`"    \"\"\"a\"\"\"\n\nText."`);
    });
  });

  describe('restrictions', () => {
    const itemsOf = (prs: string): string[] =>
      [...prs.matchAll(/^ {2}- "(.*)"$/gm)].map((match) => match[1]!);
    const items = (result: MultiImportResult): string[] =>
      itemsOf(result.files.get('restrictions.prs') ?? '');
    const donts = (...parts: string[]): string => `## Don'ts\n\n${parts.join('\n\n')}\n`;

    /** Code as a string of the list, with the indent of its item. */
    const written = (code: string, indent = '  '): string =>
      code
        .split('\n')
        .map((line, index) => (index > 0 && line !== '' ? indent + line : line))
        .join(String.raw`\n`);

    it.each([
      ['a code block', FENCE, OTHER_FENCE],
      ['a comment and a code block', `<!-- a -->\n\n${FENCE}`, `<!-- a -->\n\n${OTHER_FENCE}`],
      ['a longer comment', `<!-- a\nb -->\n\n${FENCE}`, `<!-- a\nb -->\n\n${OTHER_FENCE}`],
      ['two code blocks', `${FENCE}\n\n${FENCE}`, `${FENCE}\n\n${OTHER_FENCE}`],
    ])('keeps %s without an indent under its item', async (_name, first, second) => {
      const item = (code: string): string => String.raw`Run:\n\n  ${written(code)}`;

      const single = importContent(donts('- Run:', first, '- Push'), 'CLAUDE.md').prsContent;
      const result = await importTexts(
        donts('- Run:', first, '- Push'),
        donts('- Run:', second, '- Push')
      );

      expect(itemsOf(single)).toEqual([item(first), 'Push']);
      expect(items(result)).toEqual([item(first), 'Push', item(second)]);
    });

    it('keeps code without an indent directly below its item, also a numbered one', async () => {
      const result = await importTexts(
        donts(`- Run:\n${FENCE}`, `1. Test:\n${FENCE}`),
        donts(`- Run:\n${OTHER_FENCE}`)
      );

      expect(items(result)).toEqual([
        String.raw`Run:\n  ${written(FENCE)}`,
        String.raw`1. Test:\n     ${written(FENCE, '     ')}`,
        String.raw`Run:\n  ${written(OTHER_FENCE)}`,
      ]);
    });

    it('does not put code after a paragraph, a comment or a divider under an item', () => {
      const parts = ['- Push', 'Then:', FENCE, '- Drop', '---', FENCE, '- Test', '<!-- a -->'];
      const { prsContent } = importContent(donts(...parts), 'CLAUDE.md');

      expect(itemsOf(prsContent)).toEqual([
        ...['Push', written(FENCE), 'Test', '<!-- a -->'],
        ...['Then:', written(FENCE), 'Drop'],
      ]);
    });

    it('repeats the lead line of an item', async () => {
      const result = await importTexts(
        donts('In tests:', '- Mock', '- Sleep'),
        donts('In docs:', '- Shout', 'In tests:', '- Mock', '- Skip')
      );

      expect(items(result)).toEqual([
        ...['In tests:', 'Mock', 'Sleep'],
        ...['In docs:', 'Shout', 'In tests:', 'Skip'],
      ]);
    });

    it('does not put an item of one file under the lead line of another', async () => {
      const result = await importTexts(donts('In tests:', '- Mock'), donts('- Push', '- Drop'));

      expect(items(result)).toEqual(['Push', 'Drop', 'In tests:', 'Mock']);
    });

    it.each([
      ['a code block', `\n${FENCE}`],
      ['a code block in the same paragraph', FENCE],
    ])('keeps an item after %s under its own lead line', async (_name, code) => {
      const result = await importTexts(
        donts(`Allowed in tests:\n${code}`, '- Force push'),
        donts(`Never:\n${code}`, '- Force push', '- Amend')
      );

      const texts = items(result);
      const never = texts.findIndex((text) => text.startsWith('Never:'));
      expect(texts.slice(0, never)).toContain('Force push');
      expect(texts.slice(never).slice(-2)).toEqual(['Force push', 'Amend']);
    });

    it.each([
      ['a divider', ['---', '- Push'], ['Push']],
      ['a comment and a divider', ['<!-- a -->', '***', '- Push', '- Drop'], ['Push', 'Drop']],
      ['no list below it', ['Never push.'], ['Never push.']],
    ])('writes an item without a lead line first after %s', async (_name, parts, first) => {
      const source = donts('In tests:', '- Mock', ...parts);

      const single = importContent(source, 'CLAUDE.md').prsContent;
      const merged = await importTexts(source, donts('In docs:', '- Shout'));

      expect(itemsOf(single).filter((text) => !text.startsWith('<!--'))).toEqual([
        ...first,
        'In tests:',
        'Mock',
      ]);
      expect(items(merged).filter((text) => !text.startsWith('<!--'))).toEqual([
        ...first,
        ...['In tests:', 'Mock', 'In docs:', 'Shout'],
      ]);
    });

    it.each([
      ['spaces', '    git push --force', '    git push -f'],
      ['tabs', '\tgit push --force', '\tgit push -f'],
    ])('reads a line above indented code with %s as a lead line', async (_name, one, two) => {
      const code = String.raw`\n\n      git push --force`;
      const more = String.raw`${code}\n\n      git push -f`;
      const source = donts('Allowed in tests:', one, two, '---', '- Force push');

      const single = importContent(source, 'CLAUDE.md').prsContent;
      const merged = await importTexts(source, donts('Never:', one, '- Force push', '- Amend'));

      const own = ['Force push', `Allowed in tests:${more}`];
      expect(itemsOf(single)).toEqual(own);
      expect(items(merged)).toEqual([...own, `Never:${code}`, 'Force push', 'Amend']);
    });

    it('writes a paragraph after indented code before its lead line', () => {
      const source = donts('Allowed in tests:', '    git push --force', 'Never push.');

      expect(itemsOf(importContent(source, 'CLAUDE.md').prsContent)).toEqual([
        'Never push.',
        String.raw`Allowed in tests:\n\n      git push --force`,
      ]);
    });

    it('repeats the line above indented code for an item that is left', async () => {
      const lead = ['Allowed in tests:', '    git push'];
      const result = await importTexts(
        donts(...lead, '- Reset', 'End.'),
        donts('In docs:', '- Shout', ...lead, '- Reset', '- Amend')
      );

      expect(items(result).slice(-4)).toEqual(['In docs:', 'Shout', 'Allowed in tests:', 'Amend']);
    });

    it('keeps an indented paragraph and code in their list item', () => {
      const source = donts('- Push:\n\n  Ask first.', '- Reset:\n\n      git reset', '- Amend');

      expect(itemsOf(importContent(source, 'CLAUDE.md').prsContent)).toEqual([
        String.raw`Push:\n\n  Ask first.`,
        String.raw`Reset:\n\n      git reset`,
        'Amend',
      ]);
    });

    it('does not take a line above a divider for a lead line', () => {
      const { prsContent } = importContent(donts('In tests:', '---', '- Push'), 'CLAUDE.md');

      expect(itemsOf(prsContent)).toEqual(['Push', 'In tests:']);
    });

    it('adds nothing for the same list', async () => {
      const text = donts('- Push', 'In tests:', '- Mock', '---', '- Drop', 'End.');
      const result = await importTexts(text, text);

      expect(items(result)).toEqual(['Push', 'Drop', 'End.', 'In tests:', 'Mock']);
      expect(result.deduplicatedCount).toBe(5);
    });
  });

  it('keeps every line under the same heading and lead line', async () => {
    let state = 5;
    const next = (bound: number): number => {
      state = (state * 48271) % 2147483647;
      return state % bound;
    };
    const leads = ['Do:', 'Do not:', 'Never', '**Run:**'];
    const member = (): string =>
      [
        `- Item ${next(4)}`,
        `- Item ${next(4)}`,
        `${next(3)}. Step ${next(4)}`,
        `- Run ${next(2)}:\n\n\`\`\`\ncode ${next(3)}\n\`\`\``,
        `- Run ${next(2)}:\n\n  Inner ${next(3)}`,
        `\`\`\`\ncode ${next(3)}\n\`\`\``,
        `    let ${next(3)}`,
        `<!-- Note ${next(2)} -->`,
      ][next(8)]!;
    const file = (): string => {
      const parts = next(2) === 0 ? ['## Part 0'] : [];
      for (let index = 0; index < 9; index++) {
        const kind = next(9);
        // Without a list, the last lead line would lead the text of the next file
        if (kind === 0) parts.push(`- Item ${next(4)}`, `## Part ${next(2)}`);
        else if (kind < 4) parts.push(leads[next(leads.length)]!);
        else if (kind === 4) parts.push(`${leads[next(leads.length)]!}\n- Item ${next(4)}`);
        else parts.push(member());
      }
      parts.push(`- Item ${next(4)}`);
      return `${parts.join('\n\n')}\n`;
    };
    const isPlain = (line: string): boolean => leads.includes(line);
    /** Each line below its heading, its lead line and the item it belongs to. */
    const owners = (markdown: string): string[] => {
      const found = new Set<string>();
      let heading = '';
      let lead = '';
      let item = '';
      let isBelowLead = false;
      for (const line of markdown.split('\n')) {
        const text = line.trim();
        if (text === '') continue;
        if (text.startsWith('<!--')) {
          found.add([heading, text].join(' > '));
        } else if (text.startsWith('## ')) {
          [heading, lead, item] = [text, '', ''];
          isBelowLead = false;
        } else if (isPlain(text)) {
          const isNested = isBelowLead && /:\**$/.test(lead);
          lead = isNested ? `${lead} > ${text}` : text;
          item = '';
          isBelowLead = true;
          found.add([heading, lead].join(' > '));
        } else {
          isBelowLead = false;
          // Only code with a fence or an indent belongs to the item above it
          if (/^(?:-|\d\.) /.test(line)) item = text;
          found.add([heading, lead, item, text].join(' > '));
        }
      }
      return [...found];
    };

    for (let trial = 0; trial < 200; trial++) {
      const texts = Array.from({ length: 2 + next(2) }, file);
      const result = await importTexts(...texts);
      const written = ['project.prs', 'context.prs'].map((name) => textOf(result, name));

      const unique = (chains: string[]): string[] =>
        [...new Set(chains)].sort((a, b) => a.localeCompare(b));
      expect(unique(written.flatMap(owners)), texts.join('=====\n')).toEqual(
        unique(texts.flatMap(owners))
      );
    }
  }, 60_000);
});
