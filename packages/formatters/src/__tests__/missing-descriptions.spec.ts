import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { createAstBuilders } from './ast-builders.js';
import { renderTarget, TARGET_CASES } from './render-targets.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('descriptions.prs');

/** One entry per block, which has a body and no description. */
function program(): Program {
  const block = (name: string, key: string, more: Record<string, Value>, line: number) =>
    createBlock(
      name,
      {
        type: 'ObjectContent',
        properties: { [key]: { content: `Body of ${key}.`, ...more } },
        loc: createLoc(line),
      },
      line
    );
  return createProgram([
    block('skills', 'deploy', {}, 1),
    block('agents', 'helper', {}, 2),
    block('shortcuts', '/go', { prompt: true }, 3),
    block('guards', 'web', { applyTo: ['src/**'] }, 4),
  ]);
}

describe('entries without a description', () => {
  it.each(TARGET_CASES)('are written without a node or undefined for $name $version', (target) => {
    const output = renderTarget(target.name, program(), { version: target.version });

    expect(output).not.toMatch(/undefined|\[object Object\]/);
  });

  it('get their name in a skill file', () => {
    const output = renderTarget('claude', program(), { version: 'full' });

    expect(output).toMatch(/^description: '?deploy'?$/m);
    expect(output).toContain('web rules');
  });
});
