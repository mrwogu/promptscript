import { expect } from 'vitest';
import { join } from 'node:path';
import { Compiler } from '../compiler.js';
import { createTempProject } from './temp-project.js';

/** Compile one block of text through the parser, for one target. */
export async function compileBlock(block: string, body: string, name: string): Promise<string[]> {
  const indented = body.replace(/^(?=.)/gm, '  ');
  const directory = createTempProject({
    'project.prs': `@meta { id: "p" syntax: "1.6.0" }\n\n@identity {\n  """\n  Dev.\n  """\n}\n\n@${block} {\n  """\n${indented}\n  """\n}\n`,
  });
  const compiler = new Compiler({
    resolver: { registryPath: directory, projectRoot: directory, cache: false },
    formatters: [{ name, config: { version: 'full' } }],
  });
  const result = await compiler.compile(join(directory, 'project.prs'));
  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map((output) => output.content);
}
