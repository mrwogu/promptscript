import { describe, expect, it } from 'vitest';
import type { Program } from '@promptscript/core';
import { createAstBuilders } from './ast-builders.js';
import { renderTarget, TARGET_CASES } from './render-targets.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('headings.prs');
const loc = createLoc(1);
const identity = 'You are a developer.';

const program = (blocks: Record<string, string>): Program =>
  createProgram(
    Object.entries({ identity, ...blocks }).map(([name, value]) =>
      createBlock(name, { type: 'TextContent', value, loc }, 1)
    )
  );

/** Cursor prints most text as written. */
const CLEANING_TARGETS = TARGET_CASES.filter((target) => target.name !== 'cursor');

describe.each(['context', 'standards', 'knowledge'])(
  'a comment in indented code of @%s',
  (block) => {
    const ast = program({ [block]: 'Setup:\n\n    # install\n    pnpm install\n\n## Next\n\nZ.' });

    it.each(TARGET_CASES)('$name $version is not a heading', ({ name, version }) => {
      const output = renderTarget(name, ast, { version });

      expect(output).not.toContain('## install');
    });
  }
);

describe.each(['Development Commands', 'Post-Work Verification', 'Architecture'])(
  'a heading below the level of %s',
  (title) => {
    const value = `## Tools\n\n### ${title}\n\n\`\`\`sh\nls\n\`\`\`\n\n## More\n\nZ.`;
    const block = title === 'Architecture' ? 'context' : 'knowledge';

    it.each(TARGET_CASES)('$name $version stays where it is', ({ name, version }) => {
      const output = renderTarget(name, program({ [block]: value }), { version });

      expect(output).not.toMatch(/^ *#$/m);
      if (output.includes('ls')) {
        expect(output).toMatch(new RegExp(`^ *###+ ${title}$`, 'm'));
        expect(output).toMatch(/^ *(##|###) More$/m);
        if (block === 'knowledge') expect(output).toMatch(/^ *## More$/m);
      }
    });
  }
);

describe('an indented fence without a closer', () => {
  const value = 'Type:\n\n    ```\n\nto open.\n\n## Next\n\nZ.';

  it.each(['context', 'knowledge', 'standards'])('swallows nothing in @%s', (block) => {
    for (const { name, version } of TARGET_CASES) {
      const ast = program({ [block]: value, restrictions: 'Never push __force__.' });

      const output = renderTarget(name, ast, { version });

      if (!output.includes('to open.')) continue;
      expect(output, `${name} ${version}`).toMatch(/^ {4,}```$/m);
      expect(output, `${name} ${version}`).toMatch(/^ *###? Next$/m);
    }
  });
});

describe('an indented fence without a closer before a fence in a list', () => {
  const knowledge =
    '## Post-Work Verification\n\n    ```\n\nType it.\n\n- a\n\n  ```\n  b\n  ```\n\n```sh\nc\n\n  d\n```';

  it.each(TARGET_CASES)('$name $version does not pair them', ({ name, version }) => {
    const output = renderTarget(name, program({ knowledge }), { version });

    if (!output.includes('Type it.')) return;
    expect(output).toMatch(/^ {4,}```$/m);
    expect(output).toMatch(/^( *)c\n\n\1 {2}d$/m);
  });
});

describe.each([
  ['below a list', '    1. a\n\n       b\n\n    ```\n\nType it.'],
  ['in a paragraph', 'Type:\n    ```\nto open.\n\nType it.'],
])('an indented fence without a closer %s', (_name, value) => {
  it.each(TARGET_CASES)('$name $version stays indented', ({ name, version }) => {
    for (const block of ['context', 'knowledge', 'standards']) {
      const output = renderTarget(name, program({ [block]: value }), { version });

      if (output.includes('Type it.')) expect(output, block).toMatch(/^ {4,}```$/m);
    }
  });
});

describe('an indented list in @context', () => {
  const context =
    'Run:\n\n    - a\n      - b\n\n      more\n\n    1. c\n\n       ```sh\n       ls\n       ```\n\nEnd.';

  it.each(CLEANING_TARGETS)('$name $version prints it as a list', ({ name, version }) => {
    const output = renderTarget(name, program({ context }), { version });

    if (!output.includes('End.')) return;
    expect(output).toMatch(/^- a\n {2}- b\n/m);
    expect(output).toMatch(/^1\. c\n/m);
    expect(output).toMatch(/^ {3}```sh\n {3}ls\n {3}```\n/m);
  });
});

describe.each([
  ['knowledge', '## Post-Work Verification'],
  ['knowledge', '## Development Commands'],
  ['context', '## Architecture'],
])('indented code first in @%s %s', (block, header) => {
  const value = `${header}\n\n    pnpm test\n\n\`\`\`sh\nls\n\`\`\``;

  it.each(TARGET_CASES)('$name $version keeps its indentation', ({ name, version }) => {
    const output = renderTarget(name, program({ [block]: value }), { version });

    if (output.includes('pnpm test')) expect(output).toMatch(/^ {4,}pnpm test$/m);
  });
});
