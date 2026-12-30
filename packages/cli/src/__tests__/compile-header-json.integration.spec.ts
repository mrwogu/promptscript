import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const TARGETS = [
  'claude',
  'codex',
  'cursor',
  'factory',
  'gemini',
  'github',
  'grok',
  'windsurf',
  'opencode',
];
const HEADER = 'Do not edit.\nAsk the platform team.';

let directory: string;

async function writeConfig(header: string | undefined): Promise<void> {
  await writeFile(
    join(directory, 'promptscript.yaml'),
    JSON.stringify({
      id: 'header-json',
      syntax: '1.6.0',
      targets: TARGETS.map((target) => ({ [target]: { version: 'full' } })),
      output: header === undefined ? {} : { header },
    })
  );
}

async function filesBelow(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(directory.length + 1))
    .filter((path) => !path.startsWith('.promptscript') && path !== 'promptscript.yaml')
    .sort();
}

/** The file as versions up to 1.29.1 wrote it: the header below the first marker line. */
function withInjectedHeader(content: string): string {
  const lines = content.split('\n');
  const marker = lines.findIndex((line) => line.includes('# promptscript-generated:'));
  lines.splice(marker + 1, 0, '', HEADER);
  return lines.join('\n');
}

/** The hook files which hold a command, and so took the header. */
async function hookFiles(): Promise<string[]> {
  const files = await filesBelow(directory);
  const hooks = [];
  for (const path of files.filter((file) => file.endsWith('.json'))) {
    if ((await read(path)).includes('# promptscript-generated:')) hooks.push(path);
  }
  return hooks;
}

describe('compile with output.header', () => {
  useCompileHooks();

  beforeEach(async () => {
    await enterDirectory();
    directory = process.cwd();
    await write(
      '.promptscript/project.prs',
      '@meta { id: "header-json" syntax: "1.6.0" }\n@identity { """\n  Helper.\n""" }\n' +
        '@hooks {\n  a: { event: "post-tool-use" command: ["echo", "hi"] }\n}\n'
    );
    process.exitCode = undefined;
  });

  it('should write it only into files which take free text', async () => {
    await writeConfig(HEADER);

    await compileCommand({ cwd: directory });

    const files = await filesBelow(directory);
    for (const path of files.filter((file) => file.endsWith('.json'))) {
      const content = await read(path);
      expect(() => JSON.parse(content) as unknown, path).not.toThrow();
    }
    for (const path of files.filter((file) => !file.endsWith('.md') && !file.endsWith('.mdc'))) {
      expect(await read(path), path).not.toContain('Ask the platform team.');
    }
    expect(await read('CLAUDE.md')).toContain(HEADER);
    expect(await hookFiles()).toHaveLength(8);
  });

  it.each(['\n', '\r\n'])('should compile again over broken files with %j', async (end) => {
    await writeConfig(undefined);
    await compileCommand({ cwd: directory });
    const hooks = await hookFiles();
    const valid = new Map<string, unknown>();
    for (const path of hooks) {
      const content = await read(path);
      valid.set(path, JSON.parse(content));
      await writeFile(join(directory, path), withInjectedHeader(content).replaceAll('\n', end));
    }
    await writeConfig(HEADER);

    await compileCommand({ cwd: directory });

    expect(process.exitCode).toBeUndefined();
    for (const path of hooks) {
      expect(JSON.parse(await read(path)), path).toEqual(valid.get(path));
    }
  });

  it('should keep the entries of the user in a repaired file', async () => {
    await writeConfig(undefined);
    await compileCommand({ cwd: directory });
    const path = '.claude/settings.json';
    const settings = JSON.parse(await read(path)) as Record<string, unknown>;
    await writeFile(
      join(directory, path),
      withInjectedHeader(JSON.stringify({ ...settings, model: 'mine' }, null, 2))
    );
    await writeConfig(HEADER);

    await compileCommand({ cwd: directory });

    expect(process.exitCode).toBeUndefined();
    expect(JSON.parse(await read(path))).toEqual({ ...settings, model: 'mine' });
  });

  it.each([
    ['a setting', { env: 'text' }, {}, '"env" is not an object'],
    ['a hook event', {}, { PostToolUse: 'mine' }, '"hooks.PostToolUse" is not a list'],
  ])(
    'should write no file when %s of a repaired file has a wrong shape',
    async (_, own, hooks, error) => {
      await writeFile(
        join(directory, 'promptscript.yaml'),
        JSON.stringify({
          id: 'header-json',
          syntax: '1.6.0',
          targets: [{ claude: { version: 'full', settings: { env: { A: '1' } } } }],
          output: { header: HEADER },
        })
      );
      const ours = { type: 'command', command: 'echo # promptscript-generated:a' };
      // The files are written in the order of their paths, so the agent comes first
      const source = await read('.promptscript/project.prs');
      await write(
        '.promptscript/project.prs',
        `${source}@agents { a: { description: "d" content: "c" } }\n`
      );
      const settings = { hooks: { Stop: [{ hooks: [ours] }], ...hooks }, ...own };
      const broken = withInjectedHeader(JSON.stringify(settings, null, 2));
      await write('.claude/settings.json', broken);

      await compileCommand({ cwd: directory, force: true });

      expect(process.exitCode).toBe(1);
      expect(vi.mocked(console.error).mock.calls.join('\n')).toContain(error);
      expect(await filesBelow(directory)).toEqual(['.claude/settings.json']);
      expect(await read('.claude/settings.json')).toBe(broken);
    }
  );

  it('should not repair a file which holds another text', async () => {
    await writeConfig(undefined);
    await compileCommand({ cwd: directory });
    const path = '.claude/settings.json';
    const broken = withInjectedHeader(await read(path)).replace('Do not edit.', 'Mine.');
    await writeFile(join(directory, path), broken);
    await writeConfig(HEADER);

    await compileCommand({ cwd: directory });

    expect(await read(path)).toBe(broken);
  });

  it.each([false, true])(
    'should remove the hooks of a broken file when @hooks is gone, dry run %s',
    async (dryRun) => {
      await writeConfig(undefined);
      await compileCommand({ cwd: directory });
      const hooks = await hookFiles();
      for (const path of hooks) {
        await writeFile(join(directory, path), withInjectedHeader(await read(path)));
      }
      await writeFile(
        join(directory, '.promptscript', 'project.prs'),
        '@meta { id: "header-json" syntax: "1.6.0" }\n@identity { """\n  Helper.\n""" }\n'
      );
      await writeConfig(HEADER);

      await compileCommand({ cwd: directory, dryRun });

      const printed = vi.mocked(console.log).mock.calls.join('\n');
      for (const path of hooks) {
        if (dryRun) expect(printed, path).toContain(path);
        else expect(await filesBelow(directory), path).not.toContain(path);
      }
    }
  );
});
