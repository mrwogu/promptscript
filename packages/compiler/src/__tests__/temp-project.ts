import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
