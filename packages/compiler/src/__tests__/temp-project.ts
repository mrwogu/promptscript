import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect } from 'vitest';
import { Compiler } from '../compiler.js';

type CompilerOptions = ConstructorParameters<typeof Compiler>[0];

const directories: string[] = [];

/** Write the files into a new temporary project and return its root. */
export function createTempProject(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-compiler-spec-'));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

export function removeTempProjects(): void {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** The outputs which print the marker. Fails when none does. */
export function printing(outputs: string[], marker: string): string[] {
  const found = outputs.filter((output) => output.includes(marker));
  expect(found, `no output prints ${marker}`).not.toEqual([]);
  return found;
}

/** A compiler that reads `.promptscript` of the project, with the root as registry. */
export function createProjectCompiler(
  root: string,
  formatters: CompilerOptions['formatters'],
  options: Partial<CompilerOptions> = {}
): Compiler {
  return new Compiler({
    ...options,
    resolver: {
      registryPath: root,
      projectRoot: root,
      localPath: join(root, '.promptscript'),
      ...options.resolver,
    },
    formatters,
  });
}

/** Compile one block of text through the parser, for one target. */
export async function compileBlock(block: string, body: string, name: string): Promise<string[]> {
  const indented = body.replaceAll(/^(?=.)/gm, '  ');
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
