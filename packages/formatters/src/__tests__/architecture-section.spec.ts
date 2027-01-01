import { describe, expect, it } from 'vitest';
import { isPromptTarget, type BlockContent, type Program } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import type { FormatterOutput } from '../types.js';
import { createAstBuilders } from './ast-builders.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('project.prs');
const loc = createLoc(1);

const TEXT = [
  'LEAD_TEXT of the service.',
  '',
  '## Architecture',
  '',
  'SECTION_TEXT before the diagram.',
  '',
  '```mermaid',
  'flowchart LR',
  '  DIAGRAM_NODE --> database',
  '```',
  '',
  '## Data',
  '',
  'DATA_TEXT kept for one year.',
].join('\n');

const context: BlockContent = {
  type: 'MixedContent',
  text: { type: 'TextContent', value: TEXT, loc },
  properties: { architecture: 'PROPERTY_TEXT behind one gateway' },
  loc,
};

const MARKERS = ['LEAD_TEXT', 'PROPERTY_TEXT', 'SECTION_TEXT', 'DIAGRAM_NODE', 'DATA_TEXT'];

const identity = createBlock(
  'identity',
  { type: 'TextContent', value: 'You work on a service.', loc },
  1
);

const PROGRAMS: ReadonlyArray<readonly [string, Program]> = [
  ['with @identity', createProgram([identity, createBlock('context', context, 2)])],
  ['without @identity', createProgram([createBlock('context', context, 1)])],
];

const cases = Object.entries(BUILTIN_FORMATTERS)
  .filter(([name]) => !isPromptTarget(name))
  .flatMap(([name, Formatter]) =>
    Object.keys(Formatter.getSupportedVersions()).flatMap((version) =>
      PROGRAMS.map(([program, ast]) => ({ name, version, program, ast, Formatter }))
    )
  );

/** The text of each file, some targets write the same instructions into two files. */
const filesOf = (output: FormatterOutput): string[] => [
  output.content,
  ...(output.additionalFiles ?? []).flatMap(filesOf),
];

const count = (text: string, marker: string): number => text.split(marker).length - 1;

describe('@context with an architecture property and an Architecture section', () => {
  it.each(cases)('$name $version $program keeps all of it', ({ version, ast, Formatter }) => {
    const output = filesOf(new Formatter().format(ast, { version })).join('\n');

    expect(MARKERS.filter((marker) => !output.includes(marker))).toEqual([]);
  });

  it.each(cases.filter(({ program }) => program === 'with @identity'))(
    '$name $version writes no part twice into one file',
    ({ version, ast, Formatter }) => {
      const files = filesOf(new Formatter().format(ast, { version }));
      const twice = MARKERS.filter((marker) => files.some((file) => count(file, marker) > 1));

      expect(twice).toEqual([]);
    }
  );
});
