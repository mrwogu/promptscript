import { describe, it, expect } from 'vitest';
import { blockBodyToContent } from '@promptscript/core';
import { parseCanonical } from '@promptscript/parser';
import { emitPrs, emitModularFiles } from '../emitter.js';
import { ConfidenceLevel } from '../confidence.js';
import { splitTypedItems } from '../markdown-items.js';
import { mergeSections } from '../merger.js';

const splitMarkdownItems = (content: string): (string | null)[] =>
  splitTypedItems(content).map((item) => item?.text ?? null);

function parsedBlocks(source: string): unknown[] {
  const result = parseCanonical(source, { filename: 'project.prs' });
  expect(result.errors).toEqual([]);
  return (result.ast?.blocks ?? []).map((block) => blockBodyToContent(block.body));
}

function emit(targetBlock: string, ...contents: string[]): string {
  return emitPrs(
    contents.map((content) => ({
      heading: 'Test',
      content,
      targetBlock,
      confidence: 0.9,
      level: ConfidenceLevel.HIGH,
    })),
    { projectName: 'test' }
  );
}

/** The items of the list block, read back with the real parser. */
function itemsOf(targetBlock: 'restrictions' | 'standards', ...contents: string[]): unknown {
  const [content] = parsedBlocks(emit(targetBlock, ...contents));
  const block = content as { properties?: { items?: unknown; code?: unknown } };
  return targetBlock === 'restrictions' ? block.properties?.items : block.properties?.code;
}

const CASES: [string, string, string[]][] = [
  [
    'an intro line',
    'These rules are mandatory:\n\n- Never commit secrets\n- Do not skip tests',
    ['These rules are mandatory:', 'Never commit secrets', 'Do not skip tests'],
  ],
  [
    'thematic breaks',
    '- Never push\n\n---\n\n* * *\n- Avoid any\n___',
    ['Never push', 'Avoid any'],
  ],
  [
    'lazy, indented and tab continuations',
    '- Never push because\nit breaks CI\n- Never pull because\n  it breaks CI\n- Never merge because\n\tit breaks CI',
    [
      'Never push because it breaks CI',
      'Never pull because it breaks CI',
      'Never merge because it breaks CI',
    ],
  ],
  ['a label above the list', '**Git**\n\n- Never push', ['**Git**', 'Never push']],
  [
    'nested bullets',
    '- Never commit:\n  - API keys\n  - session\n    tokens\n- Avoid any',
    ['Never commit:\n  - API keys\n  - session tokens', 'Avoid any'],
  ],
  [
    'an indented list',
    '  - Never push\n  - Avoid any\n    - really',
    ['Never push', 'Avoid any\n  - really'],
  ],
  [
    'ordered lists',
    'In this order:\n\n1. Lint\n2) Test:\n   - unit\n10. Publish',
    ['In this order:', '1. Lint', '2) Test:\n     - unit', '10. Publish'],
  ],
  [
    'a second paragraph in a bullet',
    '- Never commit secrets\n\n\n  Second paragraph of\n  the item.\n- Avoid any',
    ['Never commit secrets\n\n  Second paragraph of the item.', 'Avoid any'],
  ],
  [
    'soft-wrapped paragraphs',
    'Never push directly, the pipeline\npublishes every commit.\n\nDo not bypass\nCI checks.',
    ['Never push directly, the pipeline publishes every commit.', 'Do not bypass CI checks.'],
  ],
  [
    'hard line breaks',
    'First line\\\nsecond line  \nthird line',
    ['First line\\\n  second line  \n  third line'],
  ],
  [
    'a table in a bullet and after the list',
    '- Use this mapping:\n\n  | A | B |\n  | - | - |\n  | 1 | 2 |\n- Use tabs\n| C |\n| - |',
    ['Use this mapping:\n\n  | A | B |\n  | - | - |\n  | 1 | 2 |', 'Use tabs', '| C |\n  | - |'],
  ],
  [
    'a table without outer pipes',
    'A | B\n--|--\n1 | 2\nfree text',
    ['A | B\n  --|--\n  1 | 2\n  free text'],
  ],
  [
    'fences in a bullet, on the marker line and after a paragraph',
    '- Run:\n\n  ~~~bash\n  pnpm i\n\n    - not a bullet\n  ---\n  ~~~\n- ```sh\n  ls\n  ```\nNever run:\n```bash\nrm -rf /\n```\nafter the fence',
    [
      'Run:\n\n  ~~~bash\n  pnpm i\n\n    - not a bullet\n  ---\n  ~~~',
      '```sh\n  ls\n  ```',
      'Never run:\n  ```bash\n  rm -rf /\n  ```\n  after the fence',
    ],
  ],
  [
    'indented code',
    'Run:\n\n    pnpm i\n    pnpm t\ndone',
    ['Run:\n\n      pnpm i\n      pnpm t\n  done'],
  ],
  [
    'headings, quotes and tags',
    '### Git\nnever force\n> quoted\n<rules>\ninside\n</rules>',
    ['### Git\n  never force\n  > quoted\n  <rules>\n  inside\n  </rules>'],
  ],
  ['empty bullets', '-\n- Avoid any\n-\n  Never push', ['Avoid any', 'Never push']],
  ['CRLF line endings', '- Never push\r\n- Avoid any\r\n', ['Never push', 'Avoid any']],
  [
    'lists with different indents',
    'Git rules:\n\n  - Never push\n  - Never force\n\nOther rules:\n\n- Never merge',
    ['Git rules:', 'Never push', 'Never force', 'Other rules:', 'Never merge'],
  ],
  [
    'a list whose first bullet is indented more',
    ' - Never push\n- Never force\n  - ever',
    ['Never push', 'Never force\n  - ever'],
  ],
  [
    'tabs inside a fence',
    '```make\nall:\n\tgo build\n\t\t-v\n```\n\n- Run:\n\n  ```go\n  func f() {\n  \treturn\n  }\n  ```\n- Also:\n\n\t```make\n\tall:\n\t\tgo test\n\t```',
    [
      '```make\n  all:\n  \tgo build\n  \t\t-v\n  ```',
      'Run:\n\n  ```go\n  func f() {\n  \treturn\n  }\n  ```',
      'Also:\n\n    ```make\n    all:\n    \tgo test\n    ```',
    ],
  ],
  [
    'commented-out rules',
    '- Never push\n<!--\n- Never test\n\n---\n-->\n- Avoid any <!-- and:\n- Never lint\n-->\n- Use `<!--` in docs\n- Done',
    [
      'Never push',
      '<!--\n  - Never test\n\n  ---\n  -->',
      'Avoid any <!-- and:\n  - Never lint\n  -->',
      'Use `<!--` in docs',
      'Done',
    ],
  ],
  [
    'indented code at the start',
    '    pnpm i\n    pnpm t\n\n    pnpm lint\n\nThen push.',
    ['    pnpm i\n      pnpm t\n\n      pnpm lint', 'Then push.'],
  ],
  ['indented code that opens a bullet', '-     pnpm i\n      pnpm t', ['    pnpm i\n      pnpm t']],
  [
    'link definitions',
    'See [a] and [b].\n\n[a]: https://a.example\n[b]: https://b.example',
    ['See [a] and [b].', '[a]: https://a.example\n  [b]: https://b.example'],
  ],
  [
    'a lazy line after a wrapped line of a nested bullet',
    '- a\n  - b\n    - c\n      wrapped\nlazy',
    ['a\n  - b\n    - c wrapped lazy'],
  ],
  [
    'two trailing spaces on the first line',
    '- One  \n  two\n\nThree  \nfour',
    ['One  \n  two', 'Three  \n  four'],
  ],
  [
    'a comment marker in text',
    '- Use the <!-- marker to open a comment.\n- Never push',
    ['Use the <!-- marker to open a comment.', 'Never push'],
  ],
  [
    'one stray space before a sibling',
    '- a\n - b\n  - nested\n\n1. c\n 2. d',
    ['a', 'b\n  - nested', '1. c', '2. d'],
  ],
  [
    'tabs inside indented code',
    '- Use this Makefile:\n\n      target:\n      \tgo build',
    ['Use this Makefile:\n\n      target:\n      \tgo build'],
  ],
  [
    'two blank lines inside indented code',
    '- Use:\n\n      a\n\n\n      b',
    ['Use:\n\n      a\n\n\n      b'],
  ],
  [
    'a rule line inside indented code',
    '- Use this YAML:\n\n      ---\n      name: test',
    ['Use this YAML:\n\n      ---\n      name: test'],
  ],
  ['a pipe on the last line', 'Choose a | b', ['Choose a | b']],
  ['a rule line that follows code', '- Use:\n\n      a\n      ---', ['Use:\n\n      a\n      ---']],
  ['a rule line inside an item', '- a\n\n  ---\n\n- b', ['a', 'b']],
  [
    'a fence of the outer item after a nested bullet',
    '1. Setup\n    - on CI\n\n    ```bash\n    npm ci\n    npm test\n    ```\n2. Never push',
    [
      '1. Setup\n      - on CI\n\n      ```bash\n      npm ci\n      npm test\n      ```',
      '2. Never push',
    ],
  ],
  [
    'a fence that starts left of the item text',
    '1. a\n  ```yaml\n  on:\n    push:\n  ```\n2. b',
    ['1. a\n     ```yaml\n     on:\n       push:\n     ```', '2. b'],
  ],
  [
    'a fence that starts left of the text of a wide marker',
    '10. a\n  ```yaml\n  on:\n    push:\n      branches: x\n  ```',
    ['10. a\n      ```yaml\n      on:\n        push:\n          branches: x\n      ```'],
  ],
  [
    'a fence of the outer item after two levels',
    '- a\n  - b\n    - c\n\n    ```sh\n    x\n    y\n    ```\n- d',
    ['a\n  - b\n    - c\n\n    ```sh\n    x\n    y\n    ```', 'd'],
  ],
  [
    'a fence in a tab indented list',
    '- a\n\t- b\n\t\t- c\n\n\t```sh\n\tx\n\ty\n\t```\n- d',
    ['a\n    - b\n        - c\n\n    ```sh\n    x\n    y\n    ```', 'd'],
  ],
  [
    'a deep fence without a blank line',
    'Step:\n    ```bash\n    npm i\n    npm t\n    ```',
    ['Step:\n      ```bash\n      npm i\n      npm t\n      ```'],
  ],
  [
    'a deep fence in an item without a blank line',
    '- Step:\n      ```bash\n      npm i\n      npm t\n      ```',
    ['Step:\n      ```bash\n      npm i\n      npm t\n      ```'],
  ],
  [
    'tab indented code under a paragraph',
    'Run:\n\n\tvar a\n\n\t\tvar b',
    ['Run:\n\n      var a\n\n      \tvar b'],
  ],
];

describe('list items of @restrictions and @standards', () => {
  describe.each(['restrictions', 'standards'] as const)('@%s', (block) => {
    it.each(CASES)('splits %s', (_name, content, expected) => {
      expect(itemsOf(block, content)).toEqual(expected);
    });

    it('splits each section on its own', () => {
      expect(itemsOf(block, '- a\n```\nopen', '- b')).toEqual(['a\n  ```\n  open', 'b']);
    });
  });

  // init and migrate split the items again after the merge.
  it.each(CASES)('gives the same items for %s after a merge', (_name, content) => {
    const merged = mergeSections([
      {
        heading: 'Test',
        content,
        targetBlock: 'standards',
        confidence: 0.9,
        level: ConfidenceLevel.HIGH,
        source: 'CLAUDE.md',
      },
    ]).merged.get('standards')!;

    expect(splitMarkdownItems(merged.content)).toEqual(splitMarkdownItems(content));
  });

  it('keeps every word of the input', () => {
    const content = CASES.map(([, input]) => input).join('\n\n');
    const words = (text: string): string[] =>
      text.split(/\s+/).filter((word) => !/^(?:-|\*|_{3}|-{3})?$/.test(word));

    const items = itemsOf('standards', content) as string[];

    const kept = words(items.join('\n'));
    for (const word of words(content)) {
      const index = kept.indexOf(word);
      expect(index, word).toBeGreaterThanOrEqual(0);
      kept.splice(index, 1);
    }
    expect(kept).toEqual([]);
  });

  it.each(['restrictions', 'standards', 'context', 'knowledge', 'identity'])(
    'writes no empty @%s block',
    (block) => {
      const source = emit(block, ' \n');

      expect(source).not.toContain(`@${block}`);
    }
  );

  it.each(['restrictions', 'standards'])('writes no @%s block without items', (block) => {
    expect(emit(block, '---\n\n-')).not.toContain(`@${block}`);
  });

  it('writes no file and no @use for empty modular blocks', () => {
    const block = (targetBlock: string, content: string) => ({
      targetBlock,
      content,
      sources: ['CLAUDE.md'],
      confidence: 0.3,
      reviewComments: ['# REVIEW: empty'],
    });

    const files = emitModularFiles(
      new Map([
        ['restrictions', block('restrictions', '')],
        ['standards', block('standards', '---')],
        ['identity', block('identity', '')],
      ]),
      { projectName: 'test' }
    );

    expect([...files.keys()]).toEqual(['project.prs']);
    expect(files.get('project.prs')).not.toMatch(/@use|@identity|REVIEW/);
  });
});
