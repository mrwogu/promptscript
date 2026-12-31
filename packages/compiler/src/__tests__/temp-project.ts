import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect } from 'vitest';
import { Compiler } from '../compiler.js';

type CompilerOptions = ConstructorParameters<typeof Compiler>[0];

const directories: string[] = [];
const shared = new Map<string, string>();

/** Write the files into a new temporary project and return its root. */
export function createTempProject(files: Record<string, string>): string {
  // Discovery reports real paths, and macOS links the temp folder.
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'promptscript-compiler-spec-')));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

/**
 * The same project for the same files. Writing and removing one for every case of a large
 * matrix is slow. For specs which only read it.
 */
export function sharedTempProject(files: Record<string, string>): string {
  const key = JSON.stringify(files);
  const root = shared.get(key) ?? createTempProject(files);
  shared.set(key, root);
  return root;
}

export function removeTempProjects(): void {
  shared.clear();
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

/** Compile the blocks and a prompt of them for one target, to the text of all its outputs. */
export async function compilePrompt(
  blocks: string,
  compose: string,
  name: string,
  version = 'full'
): Promise<string> {
  const source = [
    '@meta { id: "blocks" syntax: "1.6.0" }',
    '@identity { """You are a developer.""" }',
    blocks,
    `@prompts { r: { description: "R" compose: [${compose}] user: "Hi" } }`,
  ].join('\n');
  const root = createTempProject({ 'project.prs': source });
  const compiler = createProjectCompiler(root, [{ name, config: { version } }]);
  const result = await compiler.compile(join(root, 'project.prs'));
  expect(result.errors).toEqual([]);
  const contents = [...result.outputs.values()].map(({ content }) => content);
  if (name !== 'bundle') return contents.join('\n');
  return contents
    .map((content) => JSON.parse(content) as { messages?: { content: string }[] })
    .flatMap(({ messages = [] }) => messages.map((message) => message.content))
    .join('\n');
}

const COMMIT = 'a'.repeat(40);
const SOURCE = 'https://github.com/o/r';

/**
 * The PS005 findings of `project.prs`, as `file:line`. The files under `imp` are from a repository,
 * and can be excluded.
 */
export async function injectionFindings(
  files: Record<string, string>,
  isExcluded = false
): Promise<string[]> {
  return [...new Set(await allInjectionFindings(files, isExcluded))];
}

/** The same, with a place as often as it is reported. */
export async function allInjectionFindings(
  files: Record<string, string>,
  isExcluded = false
): Promise<string[]> {
  const root = createTempProject(files);
  const compiler = createProjectCompiler(root, [], {
    ignoreHashes: true,
    resolver: {
      registryPath: join(root, 'registry'),
      cacheDir: join(root, 'cache'),
      referenceRoots: { [SOURCE]: [join(root, 'imp')] },
      lockfile: {
        version: 1,
        dependencies: { [SOURCE]: { version: 'v1', commit: COMMIT, integrity: 'sha256-x' } },
      },
    },
    validator: {
      excludes: isExcluded ? [{ import: 'github.com/o/r', commit: COMMIT, rules: ['PS005'] }] : [],
    },
  });
  const { errors, warnings } = await compiler.compile(join(root, 'project.prs'));
  const found = [...errors, ...warnings]
    .filter(
      (message) =>
        ('ruleId' in message && message.ruleId === 'PS005') ||
        ('code' in message && message.code === 'PS005')
    )
    .map(({ location }) => `${location!.file!.slice(root.length + 1)}:${location!.line}`);
  return found.sort((a, b) => a.localeCompare(b));
}
