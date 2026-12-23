import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { createAstBuilders } from './ast-builders.js';
import { renderTarget, TARGET_CASES } from './render-targets.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('steps.prs');
const loc = createLoc(1);
const text = (value: string): Value => ({ type: 'TextContent', value, loc });

function workflow(key: 'steps' | 'workflow', steps: Value): Program {
  const content = {
    type: 'ObjectContent' as const,
    properties: { '/ship': { prompt: 'Ship', [key]: steps } },
    loc,
  };
  return createProgram([createBlock('shortcuts', content, 1)]);
}

const cases: Array<[string, string[], string[]]> = [
  ['plain lines', ['Build', 'Test'], ['1. Build', '2. Test']],
  [
    'list markers',
    ['1. build', '2. test', '- ship', '7.   rest'],
    ['1. build', '2. test', '3. ship', '4. rest'],
  ],
  [
    'numbers and hyphens of the text',
    ['2.5 GB is the limit', '--force push', '-p stays'],
    ['1. 2.5 GB is the limit', '2. --force push', '3. -p stays'],
  ],
  [
    'nested lines',
    ['1. Build', '   - with cache', '     - warm', '2. Test', '  all of it'],
    ['1. Build', '   - with cache', '     - warm', '2. Test', '   all of it'],
  ],
  [
    'a fence with a blank line',
    ['Build', '```bash', '1. not a step', '', '  - nor this', '```', 'Test'],
    ['1. Build', '   ```bash', '   1. not a step', '', '     - nor this', '   ```', '2. Test'],
  ],
  [
    'blank lines',
    ['', 'Build', '', '  Second paragraph.', '', '', 'Test', ''],
    ['1. Build', '', '   Second paragraph.', '2. Test'],
  ],
  ['a fence first', ['```', 'make', '```'], ['1. ```', '   make', '   ```']],
  ['indented first line', ['  Build', 'Test'], ['1. Build', '2. Test']],
  [
    'a fence after a label',
    ['Run: ```bash', 'make', '```', 'Test', 'Ship'],
    ['1. Run:', '   ```bash', '   make', '   ```', '2. Test', '3. Ship'],
  ],
  [
    'a fence after a label of a numbered step',
    ['1. Run: ```bash', '   make', '     -j', '   ```', '2. Test'],
    ['1. Run:', '   ```bash', '   make', '     -j', '   ```', '2. Test'],
  ],
  [
    'unindented code after a label of a listed step',
    ['- Run: ```', 'make', '```', '- Test'],
    ['1. Run:', '   ```', '   make', '   ```', '2. Test'],
  ],
  [
    'unindented code of a numbered fence',
    ['1. ```', 'make', '```', '2. Test'],
    ['1. ```', '   make', '   ```', '2. Test'],
  ],
  [
    'a nested list before an unindented fence',
    ['Run', '    - cache', '```', '  make', '```', '    - warm'],
    ['1. Run', '   - cache', '   ```', '     make', '   ```', '   - warm'],
  ],
  [
    'a fence after a label in a nested list',
    ['1. Build', '   - Run: ```bash', '     make', '     ```', '2. Test', '3. Ship'],
    ['1. Build', '   - Run: ```bash', '     make', '     ```', '2. Test', '3. Ship'],
  ],
  [
    'a fence after a label in a nested list without step markers',
    ['Build', '   - Run: ```bash', '     make', '     ```', 'Test'],
    ['1. Build', '   - Run: ```bash', '     make', '     ```', '2. Test'],
  ],
  [
    'a fence after a label below a step',
    ['1. Build', '   See: ```', '   x', '   ```', '2. T'],
    ['1. Build', '   See: ```', '   x', '   ```', '2. T'],
  ],
  [
    'an unclosed fence below a numbered step',
    ['1. Run', '   ```', '   make', '2. Test', '3. Ship'],
    ['1. Run', '   ```', '   make', '2. Test', '3. Ship'],
  ],
];

const antigravity = TARGET_CASES.filter(({ name }) => name === 'antigravity');

describe.each(antigravity)('antigravity $version workflow steps', ({ name, version }) => {
  const stepsOf = (ast: Program): string =>
    renderTarget(name, ast, { version }).split('## Steps\n\n')[1]!.trimEnd();

  it.each(cases)('reads a text block with %s', (_, source, expected) => {
    expect(stepsOf(workflow('steps', text(source.join('\n'))))).toBe(expected.join('\n'));
  });

  it.each(['steps', 'workflow'] as const)('reads a text block of the %s field', (key) => {
    expect(stepsOf(workflow(key, text('Build\nTest')))).toBe('1. Build\n2. Test');
  });

  it('reads an indented string as separate steps', () => {
    expect(stepsOf(workflow('steps', '  Build\n  Test'))).toBe('1. Build\n2. Test');
  });

  it('does not swallow the steps below a fence after a label', () => {
    const steps = 'Run: ```bash\nmake\n```\nTest\nShip';

    expect(stepsOf(workflow('steps', steps))).toBe(
      '1. Run:\n   ```bash\n   make\n   ```\n2. Test\n3. Ship'
    );
  });

  const bodies: Array<[string, string[]]> = [
    ['nothing', []],
    ['text', ['   more']],
    ['a fence', ['   ```', '   1. code', '   ```']],
    ['a fence after a label', ['   See: ```', '   - code', '   ```']],
    ['a fence in a nested list', ['   - Run: ```bash', '     make', '     ```']],
    ['an unclosed fence', ['   ```', '   make']],
  ];

  it.each(['1. ', '- '])('makes one step of each %s marker outside a fence', (marker) => {
    for (const [, first] of bodies) {
      for (const [, second] of bodies) {
        const source = [`${marker}a`, ...first, `${marker}b`, ...second, `${marker}c`];

        const numbered = stepsOf(workflow('steps', text(source.join('\n')))).match(/^\d+\. /gm);

        expect(numbered, source.join('\n')).toHaveLength(3);
      }
    }
  });

  it('reads a string as it reads a text block', () => {
    expect(stepsOf(workflow('steps', 'Build\n  - with cache\nTest'))).toBe(
      '1. Build\n   - with cache\n2. Test'
    );
  });
});
