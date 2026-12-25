import { describe, expect, it } from 'vitest';
import { type BlockContent, indentWidth, type Program, type Value } from '@promptscript/core';
import {
  createFenceTracker,
  createIndentCleaner,
  createLineTracker,
  outdentLines,
  trimOutsideCodeFences,
  trimText,
} from '../code-fences.js';
import { createAstBuilders } from './ast-builders.js';
import { renderTarget, TARGET_CASES } from './render-targets.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('fences.prs');
const loc = createLoc(1);

const text = (value: string): BlockContent => ({ type: 'TextContent', value, loc });
const program = (block: string, value: string): Program =>
  createProgram([createBlock(block, text(value), 1)]);

describe('code in @identity', () => {
  it.each(TARGET_CASES)('$name $version keeps its indentation', ({ name, version }) => {
    const ast = program(
      'identity',
      'You are a dev.\n\n```python\ndef f():\n    return 1\n\n\n    # done\n```\n\n~~~\n__init__:\n  - key\n~~~'
    );

    const output = renderTarget(name, ast, { version });

    expect(output).toContain('def f():\n    return 1\n\n\n    # done\n');
    expect(output).toContain('~~~\n__init__:\n  - key\n~~~');
  });

  it.each(TARGET_CASES)('$name $version keeps it inside a list item', ({ name, version }) => {
    const ast = program(
      'identity',
      'You are a dev.\n\n- step:\n\n  ```python\n  if ready:\n      go()\n  ```'
    );

    const output = renderTarget(name, ast, { version });

    expect(output).toMatch(/^( *)if ready:\n\1 {4}go\(\)$/m);
  });
});

describe('a tilde line inside a backtick fence', () => {
  const fenced = 'Intro.\n\n````text\n~~~\n# not a heading\n```\n# nor this\n````';

  describe.each(['identity', 'context', 'knowledge', 'standards'])('in @%s', (block) => {
    it.each(TARGET_CASES)('$name $version leaves the code alone', ({ name, version }) => {
      const output = renderTarget(name, program(block, `## Title\n\n${fenced}`), { version });

      if (output.includes('not a heading')) {
        expect(output).toContain('~~~\n# not a heading\n```\n# nor this\n````');
      }
    });
  });

  it.each(['claude', 'cursor', 'github', 'factory', 'antigravity'])(
    '%s prints every block',
    (name) => {
      for (const block of ['identity', 'context', 'knowledge', 'standards']) {
        expect(renderTarget(name, program(block, fenced), {}), block).toContain('# not a heading');
      }
    }
  );
});

describe('a fence that opens on a list marker line', () => {
  const identity = (value: string): Program =>
    createProgram([createBlock('identity', { type: 'TextContent', value, loc }, 1)]);

  describe.each(['-', '1.'])('%s', (marker) => {
    const pad = ' '.repeat(marker.length + 1);
    const source = [
      'You are a dev.',
      '',
      `${marker} \`\`\`js`,
      `${pad}if (a) {`,
      `${pad}  b();`,
      `${pad}}`,
      `${pad}\`\`\``,
      '',
      '## After',
      '',
      '  TRAILING __name__',
    ].join('\n');

    it.each(TARGET_CASES)('$name $version closes it', ({ name, version }) => {
      const output = renderTarget(name, identity(source), { version });

      expect(output).toContain(
        `${marker} \`\`\`js\n${pad}if (a) {\n${pad}  b();\n${pad}}\n${pad}\`\`\``
      );
      expect(output).not.toContain('  TRAILING __name__\n```');
    });

    it.each(['claude', 'github', 'antigravity'])('%s treats the text below as text', (name) => {
      const output = renderTarget(name, identity(source), {});

      expect(output).toContain('\nTRAILING \\_\\_name\\_\\_');
    });
  });
});

describe('a fence in a list item with tabs', () => {
  it.each([
    ['after a space', '- '],
    ['after a tab', '-\t'],
  ])('ends at its closer when it opens %s', (_name, marker) => {
    // Arrange
    const ast = program(
      'identity',
      `Intro.\n\n${marker}\`\`\`js\n\tif (a) {\n\t\tb();\n\t}\n\t\`\`\`\n\nTRAILING __name__`
    );

    // Act
    const output = renderTarget('claude', ast, {});

    // Assert
    expect(output).toMatch(/if \(a\) \{\n\s+b\(\);\n/);
    expect(output).toContain(String.raw`TRAILING \_\_name\_\_`);
  });

  it('is code from the opener to the closer', () => {
    const track = createFenceTracker();

    const kinds = ['- ```js', '\ta', '\t```', '- p'].map((line) => track(line));

    expect(kinds).toEqual(['open', 'code', 'close', 'text']);
  });
});

describe('a fence left open in a list item', () => {
  it('ends with the item when it opens below the marker', () => {
    const ast = createProgram([
      createBlock(
        'standards',
        {
          type: 'ObjectContent',
          properties: { api: { usage: '```js\ncode __x__', next: '__name__' } },
          loc,
        },
        1
      ),
    ]);

    const output = renderTarget('claude', ast, {});

    const next = String.raw`- next: \_\_name\_\_`;
    expect(output).toContain(`- usage:\n  \`\`\`js\n  code __x__\n${next}`);
  });

  it.each([
    ['a sibling item', ['- a', '  ```js', '  b', '- c'], ['text', 'open', 'code', 'text']],
    [
      'the outer item',
      ['- a', '  - b', '    ```', '    c', '  d'],
      ['text', 'text', 'open', 'code', 'text'],
    ],
    ['no item', ['- a', 'b', '  ```', 'c', '  ```'], ['text', 'text', 'open', 'code', 'close']],
    [
      'the item of the outer of two markers',
      ['- - a', '  ```js', '  x', '- b'],
      ['text', 'open', 'code', 'text'],
    ],
    [
      'a blank line',
      ['- a', '', '  ```', '', '  c', '  ```'],
      ['text', 'text', 'open', 'code', 'code', 'close'],
    ],
  ])('is followed by %s', (_name, lines, expected) => {
    const track = createFenceTracker();

    expect(lines.map((line) => track(line))).toEqual(expected);
  });

  it('ends with the item', () => {
    const ast = program('identity', 'Intro.\n\n- ```js\n  code()\n\nTRAILING __name__');

    const output = renderTarget('claude', ast, {});

    expect(output).toContain(String.raw`TRAILING \_\_name\_\_`);
  });
});

describe('a marker which is deeper than the fence', () => {
  it.each([
    ['four columns below a fence at the margin', ['```md', '    ```', '# x', '```']],
    ['eight columns below a fence at four', ['    ```md', '        ```', '# x', '    ```']],
    ['a pair inside a fence at four', ['    ```md', '        ```', '        ```', '    ```']],
    ['in a fence of a list item', ['- ```md', '      ```', '  # x', '  ```']],
  ])('does not close it %s', (_name, lines) => {
    const track = createFenceTracker();

    const kinds = lines.map((line) => track(line));

    expect(kinds).toEqual(['open', 'code', 'code', 'close']);
  });

  it('closes a fence three columns deeper', () => {
    const track = createFenceTracker();

    const kinds = ['```', 'ls', '   ```'].map((line) => track(line));

    expect(kinds).toEqual(['open', 'code', 'close']);
  });
});

describe('a fence at the margin on the first line with a deeper closer', () => {
  it('moves the block to the margin', () => {
    expect(trimText('```sh\n    ls\n    ```\n\nEnd.')).toBe('```sh\nls\n```\n\nEnd.');
  });

  it('moves the block when another fence follows', () => {
    expect(trimText('```sh\n    ls\n    ```\n\n```\nx\n```')).toBe('```sh\nls\n```\n\n```\nx\n```');
  });

  it.each(['```sh\n    ```\n```\n\nEnd.', 'Text.\n\n```sh\nls\n    ```'])(
    'keeps %j as CommonMark reads it',
    (text) => {
      expect(trimText(text)).toBe(text);
    }
  );
});

describe('the indentation of an indented fence', () => {
  it('is measured in columns', () => {
    expect(trimText('\n\n\t\t```sh\n\t\tls\n        ```')).toBe('```sh\nls\n```');
  });
});

describe.each(['## Development Commands', '## Post-Work Verification'])(
  'an indented header behind %s',
  (first) => {
    const second = first.includes('Commands')
      ? '## Post-Work Verification'
      : '## Development Commands';
    const value = (indent: string): string =>
      `${first}\n\n\`\`\`sh\none\n\`\`\`\n\n${indent}${second}\n\n\`\`\`sh\ntwice\n\`\`\``;

    it.each(TARGET_CASES)('$name $version reads it as one at the margin', ({ name, version }) => {
      const count = (indent: string): number =>
        renderTarget(name, program('knowledge', value(indent)), { version }).split('twice').length;

      expect(count('')).toBeGreaterThan(1);
      expect(count('  ')).toBe(count(''));
    });
  }
);

describe.each([
  ['in a list item', '- a\n\n  ## Post-Work Verification'],
  ['in indented code', 'Text.\n\n    ## Post-Work Verification'],
  ['one level deeper', '### Post-Work Verification'],
])('a header %s', (_name, inner) => {
  const value = `## Development Commands\n\n\`\`\`sh\none\n\`\`\`\n\n${inner}\n\nSTAYS_HERE`;

  it('does not end the section', () => {
    const output = renderTarget('github', program('knowledge', value));

    expect(output.split('STAYS_HERE')).toHaveLength(2);
    expect(output).not.toMatch(/^## Post-Work Verification$/m);
  });
});

describe('an indented fence with a closer at the margin', () => {
  it.each([
    ['before a heading', '    ```\n    ls\n```\n\n## Next\n\n    two'],
    ['before another block', '    ```\n    ls\n```\n\n```sh\ncd\n```\n\n## Next'],
    [
      'before a block and a lone indented fence',
      '    ```\n    ls\n```\n\n```sh\ncd\n```\n\n    ```',
    ],
    ['with a longer run', '    ````\n    ```\n````\n\nText.'],
    ['behind a marker which is too deep', '    ```\n            ```\n```\n\nText.'],
    ['in a list item', '- a\n\n          ```\n          ls\n  ```\n\n  Text.'],
  ])('is closed %s', (_name, value) => {
    const track = createFenceTracker(value.split('\n'));

    const kinds = value.split('\n').map((line, index) => track(line, index));

    expect(kinds.slice(kinds.indexOf('open'), kinds.indexOf('close') + 1)).toEqual([
      'open',
      'code',
      'close',
    ]);
  });

  it.each([
    ['which opens a block of its own', '    ```\n\nType it.\n\n```\nls\n```'],
    ['which opens a block in a list', '    ```\n\n- a\n\n  ```\n  b\n  ```\n\n```sh\nc\n```'],
    ['outside its list item', '- a\n\n          ```\n\n```\nls\n```'],
    ['with an info string', '    ```\n\n```sh\nls\n```'],
  ])('is not closed by a fence %s', (_name, value) => {
    const track = createFenceTracker(value.split('\n'));
    const lines = value.split('\n');

    const kinds = lines.map((line, index) => track(line, index));

    expect(kinds[lines.findIndex((line) => line.includes('```'))]).toBe('text');
    expect(kinds.at(-1)).toBe('close');
  });
});

describe('an indented marker for a cleaner without the lines', () => {
  it('is a fence, as nothing tells whether it closes', () => {
    const clean = createIndentCleaner();

    const kinds = ['Text.', '', '    ```'].map((line) => clean(line).kind);

    expect(kinds).toEqual(['text', 'text', 'open']);
  });
});

/** One letter per line: O opens a fence, C closes it, c is its code, a dot is text. */
const kindsOf = (lines: string[]): string => {
  const track = createFenceTracker(lines);
  const letters = { open: 'O', close: 'C', code: 'c', text: '.' };
  return lines.map((line, index) => letters[track(line, index)]).join('');
};

const LONE = '    ```';
const BLOCK = ['```', 'x', '```'];

describe.each([
  [
    'behind the end of its list item',
    ['- a', '', '      ```', 'text', LONE, '', '## H'],
    '.......',
  ],
  [
    'before a marker inside a tilde fence',
    [LONE, '', '## H', '', '~~~', '```', 'x', '~~~'],
    '....OccC',
  ],
  [
    'before a marker inside a backtick fence',
    ['    ~~~', '', '## H', '', '```', '~~~', 'x', '```'],
    '....OccC',
  ],
  ['before a less indented lone marker', ['      ```', '', '## H', '', LONE], '.....'],
  ['in front of a whole block', [LONE, '', ...BLOCK, '', LONE + 'sh'], '..OcC..'],
  [
    'in front of a block in a list item',
    [LONE, '', '- a', '', '  ```', '  x', '  ```', '', '## H', '', LONE + 'sh'],
    '....OcC....',
  ],
  [
    'with a lone tilde fence further down',
    [LONE, '', '## H', '', ...BLOCK, '', '    ~~~'],
    '....OcC..',
  ],
  [
    'before a list marker inside a later block',
    [LONE, '', '## Development Commands', '', '```', '- a', '```', '', '  ```', 'x', '  ```'],
    '....OcC.OcC',
  ],
])('an indented marker %s', (_name, lines, expected) => {
  it('is text', () => {
    expect(kindsOf(lines)).toBe(expected);
  });
});

describe('indented openers with closers at the margin', () => {
  const margin = (label: string): string[] => [LONE + label, '    ls', '```', ''];

  it.each([
    ['one after another', [...margin(''), ...margin(''), ...margin('')]],
    ['with info strings', [...margin('sh'), ...margin('sh')]],
    ['around a tilde block', [...margin(''), '    ~~~', '    ls', '~~~', '', ...margin('')]],
    ['with code at the margin', ['    ```', 'ls', '```', '', ...margin('')]],
    ['with a blank line in the code', ['    ```', '    a', '', '    b', '```', '', ...margin('')]],
  ])('are all closed %s', (_name, lines) => {
    expect(kindsOf(lines)).toMatch(/^(Oc+C\.)+$/);
  });

  it.each([
    ['an unclosed fence in a deep marker', ['```sh', 'y', '      ```']],
    ['a lone fence', ['```']],
    ['a lone fence in a list item', ['- a', '', '  ```']],
  ])('keeps a block with its code in front of %s', (_name, rest) => {
    const lines = ['    ```sh', '    x', '    ```', '', '## H', '', ...rest];

    expect(kindsOf(lines)).toMatch(/^OcC\.\.\./);
  });

  it('keeps a heading which the closer as an opener would take', () => {
    expect(kindsOf([LONE, '', LONE, '## H', '```'])).toBe('OcC.O');
  });

  it.each([
    ['behind a wide list marker', ['10. ```sh', '    x', '    ```']],
    ['behind a marker with spaces', ['-   ```', '    x', '    ```']],
    ['behind two list markers', ['- - ```', '    x', '    ```']],
    ['in a nested item', ['- a', '', '  10. ```sh', '      x', '      ```']],
  ])('keeps a fence %s behind a stray marker', (_name, block) => {
    const lines = [LONE, '', '## H', '', ...block];

    expect(kindsOf(lines)).toMatch(/^\.+OcC$/);
  });

  it('keeps a stray marker alone when a heading and a labelled fence follow', () => {
    const lines = [LONE, '', '## H', '', LONE + 'sh', '    x', LONE];

    expect(kindsOf(lines)).toBe('....OcC');
  });

  const item = ['10. item', ''];

  it.each([
    ['a block', ['## H', '', LONE, '    x', LONE, '', 'End.']],
    ['a block in a list item', ['## H', '', ...item, LONE, '    code', LONE, '', '## H2']],
    [
      'a nested block in a list item',
      [
        'Text.',
        '',
        '10. Item',
        '',
        '    ````md',
        '    ```js',
        '    z',
        LONE,
        '    ````',
        '',
        '## H',
      ],
    ],
    ['text and a fence on a list marker line', ['Text.', '', '10. ```sh', '    x', LONE]],
  ])('keeps a stray marker alone in front of %s', (_name, rest) => {
    const lines = ['T.', '', LONE, '', ...rest];

    expect(kindsOf(lines)[2]).toBe('.');
  });

  it('leave a marker alone which has none', () => {
    expect(kindsOf([LONE, '', ...margin('sh')])).toBe('..OcC.');
  });
});

describe('indented code behind a list with a wide marker', () => {
  it('keeps a marker without a closer as code', () => {
    const lines = ['-     item', '', '    code', '      ```sh', '## Next'];

    const output = trimOutsideCodeFences(lines.join('\n'));

    expect(output).toMatch(/^ {2,}```sh\n## Next$/m);
  });
});

describe('the columns removed from a code line of a fence', () => {
  it.each([
    [
      'keep the tab of code in a list with tabs and spaces',
      '\t  - a\n\t    ```make\n\t\t\tcc\n\t    ```',
      '- a\n  ```make\n  \tcc\n  ```',
    ],
    [
      'keep text and items in their list',
      '\t  - a\n\t\t- b\n\t\t  - c\n\t\t\t- d',
      '- a\n  - b\n    - c\n      - d',
    ],
    [
      'keep the code line in its list item',
      '      1. i0\n\n\t\t text\n\n\t\t 1. i1\n\n            ```make\n\t\t\tx\n            ```',
      '1. i0\n\n   text\n\n   1. i1\n\n      ```make\n      x\n      ```',
    ],
    [
      'keep the distance of two code lines',
      '\t   1. i0\n\n\t\t  ```make\n\t\t  a\n\t\t\tb\n\t\t  ```',
      '1. i0\n\n   ```make\n   a\n     b\n   ```',
    ],
    [
      'keep the code of a fence behind its number',
      '    10. ```py\n        if x:\n\t\t  y\n        ```',
      '10. ```py\n    if x:\n\t  y\n    ```',
    ],
  ])('%s', (_name, list, expected) => {
    const output = renderTarget('claude', program('context', `Build:\n\n${list}`));

    expect(output).toContain(expected);
  });

  it.each([
    ['of an indented text', '  ```make\n\t\tx\n  ```', '```make\n  \tx\n```'],
    [
      'behind a number',
      '  10. ```py\n      if x:\n\t\ty\n      ```',
      '10. ```py\n    if x:\n      y\n    ```',
    ],
    ['closed deeper than it opens', '```make\n\t\t\tx\n      ```', '```make\n  \tx\n```'],
  ])('keep the tabs of code %s', (_name, text, expected) => {
    expect(trimText(text)).toBe(expected);
  });

  it('keep the code behind a number in a cleaned list', () => {
    const list = '  10. ```py\n      if x:\n\t\ty\n      ```';

    expect(trimOutsideCodeFences(list)).toBe('10. ```py\n    if x:\n      y\n    ```');
  });

  it('keep the tabs of code in a cleaned list', () => {
    const list = '\t  - a\n\t    ```make\n\t\t\tcc\n\t    ```';

    expect(trimOutsideCodeFences(list)).toBe('- a\n  ```make\n  \tcc\n  ```');
  });
});

describe('a tab behind a list marker', () => {
  const item = '\t   *\t```make\n\t\t\tk0\n\t\t\t```';

  it('keeps the code of a list which moves to the margin', () => {
    expect(trimOutsideCodeFences(item)).toBe('*    ```make\n     k0\n     ```');
  });

  it('keeps the code of a text which starts with it', () => {
    expect(trimText(item)).toBe('*    ```make\n     k0\n     ```');
  });

  it.each([
    ['a list deeper than a tab', item, '*    ```make\n     k0\n     ```'],
    ['a list below a tab', '  -\t```make\n\tk0\n\t```', '  -\t```make\n\tk0\n\t```'],
    ['the text and the items below it', '\t  -\ta\n\n\t\tb\n\n\t\t-\tc', '- a\n\n  b\n\n  -   c'],
  ])('keeps %s in the output', (_name, list, expected) => {
    const output = renderTarget('claude', program('context', `Build:\n\n${list}`));

    expect(output).toContain(expected);
  });

  it.each([
    ['a closer', '      -  ```\n         x\n  \t \t ```', '-  ```\n   x\n   ```'],
    ['a closer with a tab', '  -  ```\n     x\n  \t ```', '-  ```\n   x\n   ```'],
  ])('is not needed to keep the column of %s', (_name, list, expected) => {
    expect(trimOutsideCodeFences(list)).toBe(expected);
  });
});

describe('indented code below the introduction of a section', () => {
  it.each(['    ', '\t', ' \t'])('stays code behind %j', (indent) => {
    const header = '## Post-Work Verification';
    const value = `${header}\n\n${indent}pnpm test\n\n\`\`\`sh\nls\n\`\`\``;

    const output = renderTarget('github', program('knowledge', value));

    expect(output).toMatch(/\S[^\n]*\n\n[ \t]+pnpm test\n/);
  });
});

describe('a line with very many list markers', () => {
  it('is read without an error', () => {
    const line = `${'- '.repeat(150_000)}x`;

    expect(createLineTracker()(line).kind).toBe('text');
  });
});

describe('many indented fences', () => {
  it.each([
    ['without a closer', 'Text.\n\n    ```sh\n\nText.\n\n        ~~~sh\n\n'],
    ['closed at the margin', 'Text.\n\n    ```sh\n    ls\n```\n\n'],
    ['behind one long run', 'Text.\n\n    ````\n\n```\nx\n```\n\n'],
    ['with labels behind one long run', 'Text.\n\n    ````sh\n\n```\nx\n```\n\n'],
  ])('%s are read in linear time', { timeout: 30_000 }, (_name, unit) => {
    const text = unit.repeat(10_000) + '````';
    const start = performance.now();

    trimOutsideCodeFences(text);

    // A quadratic lookahead takes about a minute here
    expect(performance.now() - start).toBeLessThan(10_000);
  });
});

describe('a long fence behind a list marker below an indented marker', () => {
  it.each(['- ~~~~~~', '- ``````', '    1. ~~~~~~', '- - ~~~~~~sh'])('is read for %s', (line) => {
    const text = ['Text.', '', '    ```', '', line].join('\n');

    expect(trimOutsideCodeFences(text).split('\n').at(-1)?.trim()).toBe(line.trim());
  });
});

describe('the fences of every short text', () => {
  const ALPHABET = ['text', '', '## H', '- a'].concat(
    [0, 2, 4, 6].flatMap((indent) => [' '.repeat(indent) + '```', ' '.repeat(indent) + '```sh'])
  );
  const texts = (length: number): string[][] =>
    length === 0
      ? [[]]
      : texts(length - 1).flatMap((head) => ALPHABET.map((line) => [...head, line]));

  it('close each indented fence which they open', () => {
    const lost = texts(4).filter((lines) => {
      const track = createLineTracker(lines);
      let floor: number | undefined;
      for (const [index, line] of lines.entries()) {
        const before = floor;
        const { kind, content } = track(line, index);
        // An item which ends here takes its fence with it
        if (before !== undefined && kind !== 'code' && kind !== 'close') return true;
        if (kind === 'close') floor = undefined;
        if (kind === 'open' && indentWidth(line) >= (content ?? 0) + 4) floor = content ?? 0;
      }
      return floor !== undefined;
    });

    expect(lost).toEqual([]);
  });
});

describe('the common indentation of a text with tabs and spaces', () => {
  const recipe = '```make\n\tall:\n\t\tgo\n\t```';

  it.each([
    ['text in its item', '  - a\n\n\tb', '- a\n\n  b'],
    ['a nested item', '\t- a\n      - b\n\n\t  c', '- a\n  - b\n\n  c'],
    ['a fence and its recipe', `  - a\n\n\t${recipe}`, '- a\n\n  ```make\n  all:\n  \tgo\n  ```'],
    ['a fence on the line of its marker', `  -\t${recipe}`, '- ```make\n  all:\n  \tgo\n  ```'],
    ['the tab of indented code', '  a\n\n  \tb', 'a\n\n\tb'],
    ['only spaces', '    - a\n\n      b', '- a\n\n  b'],
  ])('keeps %s', (_name, source, expected) => {
    expect(outdentLines(source.split('\n'), indentWidth(source)).join('\n')).toBe(expected);
  });

  it('leaves a text at the margin as it is', () => {
    expect(outdentLines(['-\ta', '\tb  '], 0)).toEqual(['-\ta', '\tb  ']);
  });
});

describe('a list at the start of a text', () => {
  it.each([
    [
      'its levels above a line with less',
      '  - a\n    - b\n  - c\nEnd.',
      '  - a\n    - b\n  - c\nEnd.',
    ],
    [
      'a fence in its first item',
      '  - ```make\n    all:\n    ```\n  - c\nEnd.',
      '  - ```make\n    all:\n    ```\n  - c\nEnd.',
    ],
    [
      'nothing in front of a list which is alone',
      '  - ```make\n    x\n    ```',
      '- ```make\n  x\n  ```',
    ],
  ])('keeps %s', (_name, list, expected) => {
    expect(trimText(list)).toBe(expected);
  });

  it.each([
    ['stays as written', '  ', '  '],
    ['moves with the items below its fence when it would be code', '    ', ''],
  ])('%s', (_name, pad, expected) => {
    const list = (indent: string): string =>
      ['- ```make', '  all:', '  ```', '- c'].map((line) => indent + line).join('\n');

    const output = renderTarget('claude', program('context', `${list(pad)}\nEnd.`));

    expect(output).toContain(`\n${list(expected)}\n`);
  });

  it.each(['', 'Run:\n\n'])(
    'keeps the code of a less deep item with a fence behind %j',
    (intro) => {
      const items = ['  - ```sh\n    one\n    ```', '- ```sh\n  two\n  ```'];

      for (const list of [items.join('\n'), items.join('\n\n')]) {
        const output = renderTarget('claude', program('context', `${intro}${list}\n\nEnd.`));

        expect(output).toContain(`${list}\n\nEnd.`);
      }
    }
  );

  it('keeps the code of an item which is less deep than a moved list', () => {
    const list = '    - ```sh\n      one\n      ```\n  - ```sh\n    two\n    ```\n\nEnd.';

    const output = renderTarget('claude', program('context', `Run:\n\n- a\n${list}`));

    expect(output).toContain(`- a\n${list}`);
  });

  it.each(TARGET_CASES)('keeps its levels in the architecture for $name $version', (target) => {
    const value: Value = { type: 'TextContent', value: '  - a\n    - b\n  - c\n\nEnd.', loc };
    const content: BlockContent = {
      type: 'ObjectContent',
      properties: { architecture: value },
      loc,
    };

    const ast = createProgram([createBlock('context', content, 1)]);
    const output = renderTarget(target.name, ast, { version: target.version });

    expect(output).toMatch(/^( *)- a\n\1 {2}- b\n\1- c\n\nEnd\./m);
  });

  it.each(['claude', 'cursor', 'github'])('keeps its levels in an example for %s', (name) => {
    const input: Value = { type: 'TextContent', value: '  - a\n- b', loc };
    const properties = { one: { input, output: input } };
    const content: BlockContent = { type: 'ObjectContent', properties, loc };

    const output = renderTarget(name, createProgram([createBlock('examples', content, 1)]));

    expect(output.split('```\n  - a\n- b\n```')).toHaveLength(3);
  });
});

describe('indented code at the start of a section', () => {
  it.each(['context', 'knowledge', 'standards'])('stays code below the label of @%s', (block) => {
    const output = renderTarget('cursor', program(block, '    let c;\n    let d;\n\nEnd.'), {
      version: 'legacy',
    });

    expect(output).toContain('\n\n    let c;\n    let d;\n\nEnd.');
  });
});

describe('a list item which starts below its marker', () => {
  it.each(['standards', 'restrictions'])('does not make a heading of the label of @%s', (name) => {
    const steps = ['  - a\n  - b\nEnd.'];
    const elements = createBlock(name, { type: 'ArrayContent', elements: steps, loc }, 1);
    const fields = createBlock(name, { type: 'ObjectContent', properties: { steps }, loc }, 1);
    const block = name === 'standards' ? fields : elements;

    const output = renderTarget('cursor', createProgram([block]), { version: 'legacy' });

    expect(output).toMatch(/:\n\n-\n {4}- a\n {4}- b\n {2}End\./);
  });
});

describe('indented code below a deeper paragraph', () => {
  const text = 'Intro\n\n   First\n\n    npm run arch\n\nEnd.';

  it.each(TARGET_CASES)('stays code in the architecture for $name $version', (target) => {
    const architecture: Value = { type: 'TextContent', value: text, loc };
    const content: BlockContent = { type: 'ObjectContent', properties: { architecture }, loc };

    const ast = createProgram([createBlock('context', content, 1)]);
    const output = renderTarget(target.name, ast, { version: target.version });

    expect(output).toMatch(/First\n\n {4}npm run arch\n\nEnd\./);
  });

  it.each(['github', 'antigravity'])('stays code in the context for %s', (name) => {
    const output = renderTarget(name, program('context', text));

    expect(output).toContain('First\n\n    npm run arch\n\nEnd.');
  });
});
