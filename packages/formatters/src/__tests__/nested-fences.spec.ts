import { describe, expect, it } from 'vitest';
import type { Program } from '@promptscript/core';
import { createAstBuilders } from './ast-builders.js';
import { renderTarget, TARGET_CASES } from './render-targets.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('fences.prs');
const loc = createLoc(1);

const program = (blocks: Record<string, string>): Program =>
  createProgram(
    Object.entries(blocks).map(([name, value]) =>
      createBlock(name, { type: 'TextContent', value, loc }, 1)
    )
  );

const FENCE = '````markdown\n```bash\nls\n```\n````';
const identity = 'You are a developer.';

const unindented = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.trimStart())
    .join('\n');

describe('a fence which holds a fence', () => {
  const ast = program({
    identity,
    context: `## Architecture\n\n${FENCE}\n\n## Conventions\n\nCONVENTION_MARKER`,
  });

  it.each(TARGET_CASES)('$name $version keeps it whole', ({ name, version }) => {
    const output = unindented(renderTarget(name, ast, { version }));

    expect(output).toContain(FENCE);
    expect(output).toContain('CONVENTION_MARKER');
    expect(output).not.toContain('````markdown\n```\n');
  });

  it.each(TARGET_CASES)(
    '$name $version does not take a heading inside code for the section',
    ({ name, version }) => {
      const example = '````markdown\n## Architecture\n\n```\nls\n```\n````';
      const output = unindented(
        renderTarget(name, program({ identity, context: `## Guide\n\n${example}` }), { version })
      );

      expect(output).toContain('```\nls\n```\n````');
      expect(output).toMatch(/````markdown\n#+ Architecture\n/);
    }
  );
});

describe('indented code in knowledge text', () => {
  const ast = program({ identity, knowledge: '## Commands\n\nRun:\n\n    if a\n      go\n\nEnd.' });

  it.each(TARGET_CASES)('$name $version keeps its indentation', ({ name, version }) => {
    const output = renderTarget(name, ast, { version });

    expect(output).toMatch(/Run:\n\n( *) {4}if a\n\1 {6}go\n/);
  });
});

describe.each(['## Development Commands', '## Post-Work Verification'])('%s', (header) => {
  const block = '````markdown\n## Inner\n```bash\nls\n```\n````';

  it.each(TARGET_CASES)(
    '$name $version does not end the section inside a fence',
    ({ name, version }) => {
      const knowledge = `${header}\n\n${block}\n\n## Notes\n\nNOTES_MARKER`;
      const output = unindented(renderTarget(name, program({ identity, knowledge }), { version }));

      expect(output).toContain(block);
      const outsideBlocks = output.split(block).join('');
      expect(output).toContain('NOTES_MARKER');
      expect(outsideBlocks).not.toContain('````');
      expect(outsideBlocks).not.toContain('## Inner');
    }
  );

  it.each(TARGET_CASES)(
    '$name $version keeps a block which only names the header',
    ({ name, version }) => {
      const example = `\`\`\`\`markdown\n${header}\n\n\`\`\`\nls\n\`\`\`\n\`\`\`\``;
      const knowledge = `## Guide\n\n${example}\n\nKEPT_MARKER`;
      const output = unindented(renderTarget(name, program({ identity, knowledge }), { version }));

      expect(output).toMatch(/````markdown\n#+ [^\n]+\n\n```\nls\n```\n````/);
      expect(output).toContain('KEPT_MARKER');
    }
  );
});

const EVERY_FENCE: [string, string][] = [
  ['a tilde fence around a backtick fence', '~~~md\n```bash\npnpm test\n```\n~~~'],
  ['backticks inside a line', 'Use ```pnpm test``` first.'],
  ['a backtick fence', '```bash\npnpm test\n```'],
  ['no code block', 'Run the tests.'],
];

describe.each(['## Development Commands', '## Post-Work Verification'])('%s', (header) => {
  describe.each(EVERY_FENCE)('with %s', (_form, body) => {
    const knowledge = `## Notes\n\nKeep.\n\n${header}\n\nRun first:\n\n${body}\n\nNever skip.\n\n## More\n\nLast.`;

    it.each(TARGET_CASES)('$name $version prints all of it', ({ name, version }) => {
      const output = unindented(renderTarget(name, program({ identity, knowledge }), { version }));

      for (const text of ['Keep.', 'Run first:', body, 'Never skip.', 'Last.']) {
        expect(output).toContain(text);
      }
    });
  });
});

describe('the architecture section with a fence in a list', () => {
  const list =
    '- core\n  - parser\n\n    ```sh\n    ls\n    ```\n\n  - resolver\n- cli\n\n1. First\n\n   ```sh\n   ls\n   ```\n\n   Second paragraph.';
  const context = `## Architecture\n\n${list}\n\nAfter the list.`;

  it.each(TARGET_CASES)('$name $version keeps the list together', ({ name, version }) => {
    const output = renderTarget(name, program({ identity, context }), { version });

    expect(unindented(output)).toContain(unindented(list).split('\n').slice(0, 3).join('\n'));
    expect(output).toMatch(/^( *)- core\n\1 {2}- parser\n/m);
    expect(output).toMatch(/^( *)- cli\n/m);
    expect(output).toMatch(/\n {2,}- resolver\n/);
    expect(output).toMatch(/\n {3,}Second paragraph\.\n/);
    expect(output).toContain('After the list.');
  });
});

describe('an indented fence', () => {
  const indented = '    ```mermaid\n    graph TD\n    ```';

  // Cursor prints the text as written, as it did before
  it.each(TARGET_CASES.filter((target) => target.name !== 'cursor'))(
    '$name $version stays a fence',
    ({ name, version }) => {
      const output = renderTarget(name, program({ identity: `Dev.\n\n## Flow\n\n${indented}` }), {
        version,
      });

      expect(output).not.toMatch(/^ {4,}```/m);
    }
  );

  it.each(['github', 'antigravity'])('%s keeps it a fence in development commands', (name) => {
    const knowledge = `## Development Commands\n\nTest:\n\n${indented}`;

    const output = renderTarget(name, program({ identity, knowledge }));

    expect(output).toContain('Test:\n\n```mermaid\ngraph TD\n```');
  });
});

describe('indented code which looks like other Markdown', () => {
  const code = '    a:\n    - a\n    | x|y |\n    |---|---|\n    __init__\n\n\n    b';
  const ast = program({ identity, knowledge: `## Commands\n\nRun:\n\n${code}` });

  it.each(TARGET_CASES)('$name $version keeps it as written', ({ name, version }) => {
    const output = renderTarget(name, ast, { version });

    expect(unindented(output)).toContain(unindented(code));
  });
});

describe('an indented fence in front of text at the margin', () => {
  const body = '    ~~~sh\n    ls\n\n      -a\n    ~~~\nDone.';

  it.each(['## Development Commands', '## Post-Work Verification'])('closes in %s', (header) => {
    for (const { name, version } of TARGET_CASES.filter((target) => target.name !== 'cursor')) {
      const knowledge = `${header}\n\n${body}`;

      const output = renderTarget(name, program({ identity, knowledge }), { version });

      expect(output, `${name} ${version}`).toContain('~~~sh\nls\n\n  -a\n~~~\n');
    }
  });
});

describe('an indented fence below the architecture header', () => {
  const context = '## Architecture\n\n    ```sh\n    ls\n\n      -a\n    ```';

  it.each(TARGET_CASES.filter((target) => target.name !== 'cursor'))(
    '$name $version closes it',
    ({ name, version }) => {
      const output = renderTarget(name, program({ identity, context }), { version });

      expect(output).toContain('```sh\nls\n\n  -a\n```');
    }
  );
});

describe('a text with more lines than a call can have arguments', () => {
  it('prints all of them', { timeout: 60_000 }, () => {
    const knowledge = '- item\n'.repeat(150_000);

    const output = renderTarget('claude', program({ identity, knowledge }));

    expect(output.split('\n').filter((line) => line === '- item')).toHaveLength(150_000);
  });
});
