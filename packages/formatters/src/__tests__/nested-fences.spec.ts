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
