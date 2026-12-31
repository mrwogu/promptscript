import { describe, expect, it } from 'vitest';
import type { Program, SourceLocation } from '@promptscript/core';
import { FormatterRegistry, REFERENCE_PROVENANCE_TARGETS } from '../index.js';
import type { FormatterOutput } from '../types.js';

const loc: SourceLocation = { file: 'test.prs', line: 1, column: 1 };
const program: Program = {
  type: 'Program',
  uses: [],
  extends: [],
  loc,
  blocks: [
    {
      type: 'Block',
      name: 'skills',
      loc,
      content: {
        type: 'ObjectContent',
        loc,
        properties: {
          x: {
            description: 'Does x.',
            content: 'Do x.',
            resources: [{ relativePath: 'references/r.md', content: 'Read this.' }],
          },
        },
      },
    },
  ],
};

function filesOf(output: FormatterOutput): FormatterOutput[] {
  return [output, ...(output.additionalFiles ?? []).flatMap(filesOf)];
}

describe('REFERENCE_PROVENANCE_TARGETS', () => {
  it('has each target which writes the line above a reference file', () => {
    const writers = FormatterRegistry.listDefault().filter((name) =>
      filesOf(FormatterRegistry.get(name)!.format(program, { version: 'full' })).some(
        ({ path, content }) => content.startsWith(`<!-- from: ${path} -->`)
      )
    );

    expect(new Set(writers)).toEqual(new Set(REFERENCE_PROVENANCE_TARGETS));
  });
});
