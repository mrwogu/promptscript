import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { isPromptTarget } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { Compiler } from '../compiler.js';
import { createTempProject, removeTempProjects } from './temp-project.js';

afterEach(removeTempProjects);

/** Compile one block through the parser, for one target. */
async function compile(block: string, body: string, name: string): Promise<string> {
  const source = `@meta { id: "p" syntax: "1.6.0" }

@identity {
  """
  Dev.
  """
}

@${block} {
  """
${body.replace(/^(?=.)/gm, '  ')}
  """
}
`;
  const directory = createTempProject({ 'project.prs': source });
  const compiler = new Compiler({
    resolver: { registryPath: directory, projectRoot: directory, cache: false },
    formatters: [{ name, config: { version: 'full' } }],
  });
  const result = await compiler.compile(join(directory, 'project.prs'));
  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map((output) => output.content).join('\n');
}

const code = (indent: string): string => `${indent}\`\`\`sh\nabcdefghij klm\n${indent}\`\`\``;

const INPUTS: [string, string, string][] = ['## Architecture', '## Development Commands'].flatMap(
  (header) =>
    ['context', 'knowledge'].flatMap((block): [string, string, string][] => [
      [block, header, `Text.\n\n${header}\n\n${code('      ')}`],
      [block, header, `Text.\n\n${header}\n\n${code('\t\t')}`],
      [block, header, `Text.\n\n${header}\n\n${code('    ')}\n\nnopqrs tuv`],
    ])
);

/** Prompt targets write no instruction file. */
const TARGETS = Object.keys(BUILTIN_FORMATTERS).filter((name) => !isPromptTarget(name));

describe.each(TARGETS)('%s', (target) => {
  it.each(INPUTS)('keeps each line of @%s below %s whole', async (block, _header, body) => {
    const output = await compile(block, body, target);
    const lines = output.split('\n').map((line) => line.trim());
    for (const text of ['abcdefghij klm', 'nopqrs tuv']) {
      if (!body.includes(text)) continue;
      const word = text.slice(-3);
      expect(lines).toContain(text);
      expect(lines.filter((line) => line.includes(word) && line !== text)).toEqual([]);
    }
  });
});
