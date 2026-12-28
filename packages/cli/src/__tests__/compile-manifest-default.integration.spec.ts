import { describe, expect, it, vi } from 'vitest';
import { chmod, mkdir, readdir, rename, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  compile,
  enterDirectory,
  expectSettled,
  read,
  skillFile,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';
import { diffCommand } from '../commands/diff.js';
import { hashContent } from '../utils/generated-manifest.js';
import { withManifestLock } from '../utils/manifest-lock.js';

const MANIFEST = '.promptscript-generated.json';

useCompileHooks();

const config = (targets: string[], extra = ''): string => {
  const list = targets.map((target) => `  - ${target}\n`).join('');
  return `id: t\nsyntax: '1.6.0'\ntargets:\n${list}includePromptScriptSkill: false\n${extra}`;
};

const source = (text: string, server = 'one'): string =>
  `@meta { id: "t" syntax: "1.6.0" }\n@identity { """${text}""" }\n` +
  `@mcpServers { ${server}: { transport: "stdio" command: ["srv"] } }\n`;

async function createProject(targets: string[], extra = ''): Promise<void> {
  await enterDirectory();
  await write('promptscript.yaml', config(targets, extra));
  await write('.promptscript/project.prs', source('one'));
}

const errors = (): string => vi.mocked(console.error).mock.calls.flat().join('\n');

const files = async (path = MANIFEST): Promise<Record<string, { project?: string }>> =>
  (JSON.parse(await read(path)) as { files: Record<string, { project?: string }> }).files;

async function shownDiff(): Promise<string> {
  vi.mocked(console.log).mockClear();
  const output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  await diffCommand({ pager: false });
  return [...vi.mocked(console.log).mock.calls, ...output.mock.calls].flat().join('\n');
}

async function checkDiff(format?: 'json'): Promise<{ exitCode: unknown; output: string }> {
  vi.mocked(console.log).mockClear();
  vi.mocked(console.error).mockClear();
  process.exitCode = undefined;
  const written = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  written.mockClear();
  await diffCommand({ check: true, pager: false, ...(format ? { format } : {}) });
  const exitCode = process.exitCode;
  process.exitCode = undefined;
  const output = [...vi.mocked(console.log).mock.calls, ...written.mock.calls].flat().join('\n');
  return { exitCode, output };
}

describe('compile with the default output settings', () => {
  it.each([
    ['claude', '.mcp.json'],
    ['cursor:\n      version: full', '.cursor/mcp.json'],
    ['github', '.vscode/mcp.json'],
    ['factory', '.factory/mcp.json'],
  ])('rewrites the MCP file of %s after its servers change', async (target, file) => {
    await createProject([target]);
    expect(await compile()).toBeUndefined();
    await write('.promptscript/project.prs', source('one', 'other'));

    await expectSettled();

    expect(await read(file)).toContain('other');
    expect(Object.keys(await files())).toContain(file);
  });

  it('writes one line for each file, sorted, with relative paths', async () => {
    await createProject(['claude']);

    expect(await compile()).toBeUndefined();

    const lines = (await read(MANIFEST)).split('\n');
    expect(lines.slice(0, 3)).toEqual(['{', '  "version": 1,', '  "files": {']);
    expect(lines.slice(3).filter((line) => line.startsWith('    '))).toEqual([
      expect.stringMatching(/^ {4}"\.mcp\.json": \{"sha256":"[0-9a-f]{64}".*\},$/),
      expect.stringMatching(/^ {4}"CLAUDE\.md": \{"sha256":"[0-9a-f]{64}".*\}$/),
    ]);
  });

  it('takes over an unchanged JSON file at the first compile with the manifest', async () => {
    await createProject(['claude']);
    expect(await compile()).toBeUndefined();
    await rm(MANIFEST);

    expect(await compile()).toBeUndefined();

    expect(Object.keys(await files())).toContain('.mcp.json');
  });

  it('refuses another JSON file at the first compile and writes nothing', async () => {
    await createProject(['claude']);
    await write('.mcp.json', '{}\n');

    expect(await compile()).toBe(1);

    expect(errors()).toContain(`.mcp.json (no record of it in ${MANIFEST})`);
    expect(errors()).toContain('--force');
    expect(existsSync('CLAUDE.md')).toBe(false);
    expect(existsSync(MANIFEST)).toBe(false);
  });

  it('keeps a JSON file which the user edited', async () => {
    await createProject(['claude']);
    expect(await compile()).toBeUndefined();
    await write('.mcp.json', '{}\n');
    await write('.promptscript/project.prs', source('one', 'other'));

    expect(await compile()).toBe(1);

    expect(errors()).toContain(`.mcp.json (changed after its record in ${MANIFEST})`);
    expect(await read('.mcp.json')).toBe('{}\n');
  });

  it.each([
    ['listed and edited', true, `changed after its record in ${MANIFEST}`],
    ['not listed', false, `no record of it in ${MANIFEST}`],
  ])('gives both reasons for a file which is %s and not parsable', async (_, listed, record) => {
    const file = '.claude/skills/alpha/.claude/settings.json';
    await createProject(['claude']);
    await write('.promptscript/skills/alpha/SKILL.md', skillFile('text'));
    await write('.promptscript/skills/alpha/references/r.md', 'r\n');
    await write('.promptscript/skills/alpha/.claude/settings.json', '{"env":{}}\n');
    expect(await compile()).toBeUndefined();
    if (listed) {
      const manifest = JSON.parse(await read(MANIFEST)) as { files: Record<string, unknown> };
      manifest.files[file] = { sha256: '0'.repeat(64) };
      await write(MANIFEST, JSON.stringify(manifest));
    }
    await write(file, '{ // mine\n');

    expect(await compile()).toBe(1);

    expect(errors()).toMatch(
      new RegExp(
        `${file} \\(${record}\\) ` +
          '\\(could not be read as JSON: .+\\. --force replaces all of it\\)'
      )
    );
    expect(await read(file)).toBe('{ // mine\n');
  });

  it('keeps a file of the user in a generated skill folder', async () => {
    await createProject(['claude']);
    await write('.promptscript/skills/alpha/SKILL.md', skillFile('text'));
    await write('.promptscript/skills/alpha/references/r.md', 'r\n');
    expect(await compile()).toBeUndefined();
    await write('.claude/skills/alpha/mine.md', 'mine\n');
    await write('.promptscript/skills/alpha/mine.md', 'theirs\n');

    expect(await compile()).toBe(1);

    expect(await read('.claude/skills/alpha/mine.md')).toBe('mine\n');
  });

  it.each(['cline', 'roo', 'goose', 'openhands'])(
    'removes the unchanged files of the removed target %s',
    async (target) => {
      await createProject(['claude', target]);
      expect(await compile()).toBeUndefined();
      const written = Object.keys(await files()).filter(
        (path) => path !== 'CLAUDE.md' && path !== '.mcp.json'
      );
      expect(written).not.toEqual([]);
      await write('promptscript.yaml', config(['claude']));

      expect(await compile({ check: true })).toBe(1);
      expect(await compile()).toBeUndefined();

      expect(written.filter((path) => existsSync(path))).toEqual([]);
      expect(await compile({ check: true })).toBeUndefined();
    }
  );

  it('keeps the files of another project in the same output directory', async () => {
    await enterDirectory();
    await write('promptscript.yaml', config(['claude']));
    await write('.promptscript/project.prs', source('one'));
    await write('b.yaml', config(['cline'], 'input:\n  entry: .promptscript/b.prs\n'));
    await write('.promptscript/b.prs', source('two'));
    expect(await compile()).toBeUndefined();
    vi.stubEnv('PROMPTSCRIPT_CONFIG', 'b.yaml');

    expect(await compile()).toBeUndefined();
    expect(await compile({ check: true })).toBeUndefined();
    vi.unstubAllEnvs();

    expect(await compile({ check: true })).toBeUndefined();
    expect(existsSync('CLAUDE.md') && existsSync('.clinerules')).toBe(true);
    expect((await files())['.clinerules']?.project).toBe('b.yaml');
    expect((await files())['CLAUDE.md']?.project).toBeUndefined();
  });

  it('leaves the record of a file which two projects write alike', async () => {
    await createProject(['claude']);
    await write('b.yaml', config(['claude', 'cline']));
    expect(await compile()).toBeUndefined();
    vi.stubEnv('PROMPTSCRIPT_CONFIG', 'b.yaml');

    expect(await compile()).toBeUndefined();
    expect(await compile({ check: true })).toBeUndefined();
    vi.unstubAllEnvs();

    expect(await compile({ check: true })).toBeUndefined();
    expect((await files())['CLAUDE.md']?.project).toBeUndefined();
    expect((await files())['.clinerules']?.project).toBe('b.yaml');
  });

  it('writes a manifest in each output directory of a build', async () => {
    await createProject(['claude'], 'builds:\n  other:\n    output: dist\n');

    expect(await compile()).toBeUndefined();
    expect(await compile({ build: 'other' })).toBeUndefined();

    expect(await compile({ check: true })).toBeUndefined();
    expect(await compile({ check: true, build: 'other' })).toBeUndefined();
    expect((await files(`dist/${MANIFEST}`))['CLAUDE.md']?.project).toBe('../promptscript.yaml');
  });

  it.each(['promptscript.yml', 'config/prs.yaml'])(
    'removes files which an earlier release listed for %s without its name',
    async (file) => {
      await enterDirectory();
      const output = file === 'config/prs.yaml' ? 'dist/' : '';
      const settings = (targets: string[]): string =>
        `${config(targets)}output:\n  baseDir: ./${output}\n`;
      await write(file, settings(['claude', 'cline']));
      await write('.promptscript/project.prs', source('one'));
      if (output) vi.stubEnv('PROMPTSCRIPT_CONFIG', file);
      expect(await compile()).toBeUndefined();
      const old = JSON.parse(await read(output + MANIFEST)) as {
        files: Record<string, { project?: string }>;
      };
      for (const entry of Object.values(old.files)) delete entry.project;
      await write(output + MANIFEST, `${JSON.stringify(old, null, 2)}\n`);
      await write(file, settings(['claude']));

      expect(await compile()).toBeUndefined();

      expect(existsSync(`${output}.clinerules`)).toBe(false);
      expect(existsSync(`${output}CLAUDE.md`)).toBe(true);
      expect(await compile({ check: true })).toBeUndefined();
      vi.unstubAllEnvs();
    }
  );

  it('fails --check without the manifest, which --dry-run does not write', async () => {
    await createProject(['claude']);
    expect(await compile()).toBeUndefined();
    await rm(MANIFEST);

    expect(await compile({ dryRun: true })).toBeUndefined();
    expect(await compile({ check: true })).toBe(1);

    expect(existsSync(MANIFEST)).toBe(false);
  });

  it('keeps a manifest which a formatter laid out again', async () => {
    await createProject(['claude']);
    expect(await compile()).toBeUndefined();
    const laidOut = `${JSON.stringify(JSON.parse(await read(MANIFEST)), null, 2)}\n`;
    await write(MANIFEST, laidOut);

    expect(await compile({ check: true })).toBeUndefined();
    expect(await compile()).toBeUndefined();

    expect(await read(MANIFEST)).toBe(laidOut);
  });

  it('keeps the records of merged files', async () => {
    await createProject(['claude']);
    expect(await compile()).toBeUndefined();
    const merged = { 'x.json': { target: 'claude', servers: { one: 'abc' } } };
    await write(MANIFEST, JSON.stringify({ ...JSON.parse(await read(MANIFEST)), merged }));
    await write('.promptscript/project.prs', source('two'));

    expect(await compile()).toBeUndefined();

    expect(JSON.parse(await read(MANIFEST))).toMatchObject({ merged });
  });

  it('stops at a manifest with a merge conflict, and --force writes a new one', async () => {
    await createProject(['claude']);
    await write(MANIFEST, '<<<<<<< ours\n{}\n');

    expect(await compile()).toBe(1);
    expect(errors()).toContain('merge conflict');
    expect(await read(MANIFEST)).toBe('<<<<<<< ours\n{}\n');

    expect(await compile({ force: true })).toBeUndefined();
    expect(Object.keys(await files())).toContain('CLAUDE.md');
  });

  it.each(['[]\n', '{"version": 1}\n', '{"files": {}}\n'])(
    'stops at a manifest which holds only %j',
    async (content) => {
      await createProject(['claude']);
      await write(MANIFEST, content);

      for (const options of [{}, { dryRun: true }, { check: true }]) {
        expect(await compile(options)).toBe(1);
      }

      expect(errors()).toContain('cannot be read');
      expect(await read(MANIFEST)).toBe(content);
      expect(existsSync('CLAUDE.md')).toBe(false);
    }
  );

  // Root and Windows read a file without any mode bits
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'stops at a manifest without the right to read it, also with --force',
    async () => {
      await createProject(['claude']);
      expect(await compile()).toBeUndefined();
      const before = await read(MANIFEST);
      await write('.promptscript/project.prs', source('two'));
      await chmod(MANIFEST, 0o000);

      for (const options of [{}, { force: true }, { check: true }]) {
        expect(await compile(options)).toBe(1);
      }

      expect(errors()).toContain('Check its permissions');
      expect(await read('CLAUDE.md')).toContain('one');
      await chmod(MANIFEST, 0o644);
      expect(await read(MANIFEST)).toBe(before);
    }
  );

  it('stops at a directory with the name of the manifest', async () => {
    await createProject(['claude']);
    await write(`${MANIFEST}/keep`, '');

    expect(await compile({ force: true })).toBe(1);

    expect(errors()).toContain(`${MANIFEST} cannot be read`);
    expect(existsSync('CLAUDE.md')).toBe(false);
  });

  it('stops at a manifest of a newer release, also with --force', async () => {
    await createProject(['claude']);
    await write(MANIFEST, '{"version": 2}\n');

    expect(await compile({ force: true })).toBe(1);

    expect(errors()).toContain('newer version');
    expect(await read(MANIFEST)).toBe('{"version": 2}\n');
  });

  it('writes no manifest with output.manifest: false', async () => {
    await createProject(['claude'], 'output:\n  manifest: false\n');

    await expectSettled();

    expect(existsSync(MANIFEST)).toBe(false);
  });

  it('shows the files of a removed target in prs diff', async () => {
    await createProject(['claude', 'cline']);
    expect(await compile()).toBeUndefined();
    await write('promptscript.yaml', config(['claude']));

    const shown = await shownDiff();

    expect(shown).toContain('.clinerules (removed)');
  });

  it('removes a stale file whose only difference is CRLF line endings', async () => {
    await createProject(['claude', 'cline']);
    expect(await compile()).toBeUndefined();
    await write('.clinerules', (await read('.clinerules')).replaceAll('\n', '\r\n'));
    await write('promptscript.yaml', config(['claude']));

    expect(await compile()).toBeUndefined();
    expect(existsSync('.clinerules')).toBe(false);
    expect(await compile({ check: true })).toBeUndefined();
  });

  describe('--check with a stale file which was edited', () => {
    const KEPT = '1 stale file(s) kept, because they were edited after they were generated.';
    const RUN = 'Run prs compile to update them.';

    async function keepEditedFile(): Promise<void> {
      await createProject(['claude', 'cline']);
      expect(await compile()).toBeUndefined();
      await write('.clinerules', 'mine\n');
      await write('promptscript.yaml', config(['claude']));
      expect(await compile()).toBeUndefined();
      expect(await read('.clinerules')).toBe('mine\n');
    }

    it('says to delete or move it, which helps', async () => {
      await keepEditedFile();

      expect(await compile({ check: true })).toBe(1);

      expect(errors()).toContain(KEPT);
      expect(errors()).not.toContain(RUN);
      await rename('.clinerules', 'notes.md');
      expect(await compile()).toBeUndefined();
      expect(await compile({ check: true })).toBeUndefined();
    });

    it('fails prs diff --check too, until the file is gone (#1409)', async () => {
      await keepEditedFile();

      const { exitCode, output } = await checkDiff();

      expect(exitCode).toBe(1);
      expect(output).not.toContain('All files are up to date');
      expect(errors()).toContain(`stale, edited: ${resolve('.clinerules')}`);
      expect(errors()).toContain(KEPT);
      expect(errors()).not.toContain(RUN);
      await rm('.clinerules');
      expect(await compile()).toBeUndefined();
      expect((await checkDiff()).exitCode).toBeUndefined();
    });

    it('names it on stderr with --format json and leaves the report as it is', async () => {
      await keepEditedFile();

      const { exitCode, output } = await checkDiff('json');

      expect(exitCode).toBe(1);
      expect(JSON.parse(output)).toMatchObject({ success: true, hasChanges: false });
      expect(errors()).toContain(`stale, edited: ${resolve('.clinerules')}`);
      expect(errors()).toContain(KEPT);
    });

    it('does not fail prs diff without --check', async () => {
      await keepEditedFile();

      expect(await shownDiff()).toContain('All files are up to date');

      expect(process.exitCode).toBeUndefined();
      expect(errors()).not.toContain(KEPT);
    });

    it('counts it apart from the files which compile writes', async () => {
      await keepEditedFile();
      await write('.promptscript/project.prs', source('two'));

      expect(await compile({ check: true })).toBe(1);

      expect(errors()).toContain(`1 generated file(s) out of date. ${RUN}`);
      expect(errors()).toContain(KEPT);
    });

    it.each([
      ['stays when edited', (text: string): string => `${text}# mine\n`],
      ['goes after a checkout with CRLF', (text: string): string => text.replaceAll('\n', '\r\n')],
    ])('says what compile does with a marked file, which %s', async (result, change) => {
      const agents = '@agents { a: { description: "Agent" content: """Text.""" } }\n';
      await createProject(['codex:\n      version: full']);
      await write('.promptscript/project.prs', source('one') + agents);
      expect(await compile()).toBeUndefined();
      const file = '.codex/agents/a.toml';
      await write(file, change(await read(file)));
      await write('.promptscript/project.prs', source('one'));
      const stays = result === 'stays when edited';

      expect((await shownDiff()).includes(`${file} (removed)`)).toBe(!stays);
      expect((await checkDiff()).exitCode).toBe(1);
      expect(errors()).toContain(stays ? KEPT : RUN);
      expect(errors()).not.toContain(stays ? RUN : 'stale file(s) kept');
      vi.mocked(console.error).mockClear();
      expect(await compile({ check: true })).toBe(1);

      expect(errors()).toContain(stays ? KEPT : RUN);
      expect(errors()).not.toContain(stays ? RUN : 'stale file(s) kept');
      expect(await compile()).toBeUndefined();
      expect(existsSync(file)).toBe(stays);
    });

    it('removes a marked file without a record, also an edited one', async () => {
      const agents = '@agents { a: { description: "Agent" content: """Text.""" } }\n';
      await createProject(['codex:\n      version: full'], 'output:\n  manifest: false\n');
      await write('.promptscript/project.prs', source('one') + agents);
      expect(await compile()).toBeUndefined();
      const file = '.codex/agents/a.toml';
      await write(file, `${await read(file)}# mine\n`);
      // Left from earlier settings, so its hash says nothing
      await write(MANIFEST, JSON.stringify({ version: 1, files: { [file]: { sha256: 'x' } } }));
      await write('.promptscript/project.prs', source('one'));

      expect(await shownDiff()).toContain(`${file} (removed)`);
      expect(await compile()).toBeUndefined();

      expect(existsSync(file)).toBe(false);
    });
  });

  it('does not show them in prs diff with output.manifest: false', async () => {
    await createProject(['claude', 'cline']);
    expect(await compile()).toBeUndefined();
    await write('promptscript.yaml', config(['claude'], 'output:\n  manifest: false\n'));

    const shown = await shownDiff();

    expect(shown).not.toContain('.clinerules');
    expect(shown).toContain('CLAUDE.md');
  });
});

describe('a skill renamed only in case', () => {
  const skill = (name: string): string => `---\nname: ${name}\ndescription: d\n---\n\nbody\n`;

  async function renameSkill(resource: string): Promise<void> {
    await createProject(['claude']);
    await write('.promptscript/skills/Foo/SKILL.md', skill('Foo'));
    await write('.promptscript/skills/Foo/run.sh', 'echo one\n');
    expect(await compile()).toBeUndefined();
    await rm('.promptscript/skills/Foo', { recursive: true });
    await write('.promptscript/skills/foo/SKILL.md', skill('foo'));
    await write('.promptscript/skills/foo/run.sh', resource);
  }

  it.each(['echo one\n', 'echo two\n'])('keeps the files of the new name: %j', async (resource) => {
    await renameSkill(resource);

    await expectSettled();

    expect(await read('.claude/skills/foo/SKILL.md')).toContain('name: foo');
    expect(await read('.claude/skills/foo/run.sh')).toBe(resource);
    // One directory on each disk: where case counts, the old one is removed
    expect(await readdir('.claude/skills')).toHaveLength(1);
    expect(Object.keys(await files()).filter((path) => path.includes('skills/'))).toEqual([
      '.claude/skills/foo/SKILL.md',
      '.claude/skills/foo/run.sh',
    ]);
    expect(vi.mocked(console.log).mock.calls.flat().join('\n')).not.toContain('Kept stale');
  });

  it('does not list the files as stale in prs diff', async () => {
    await renameSkill('echo one\n');
    const isOneFile = existsSync('.claude/skills/foo/run.sh');
    vi.mocked(console.log).mockClear();

    await diffCommand({ pager: false });

    const printed = vi.mocked(console.log).mock.calls.flat().join('\n');
    expect(printed.includes('skills/Foo/run.sh')).toBe(!isOneFile);
  });

  it('does not call a changed file a file of the user in prs diff', async () => {
    await renameSkill('echo two\n');
    vi.mocked(console.log).mockClear();

    await diffCommand({ format: 'json' });

    const report = JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])) as {
      changes: { path: string; kind: string }[];
    };
    const change = report.changes.find(({ path }) => path === '.claude/skills/foo/run.sh');
    expect(['added', 'changed']).toContain(change?.kind);
    expect(await compile()).toBeUndefined();
  });
});

describe('two builds which write the same file', () => {
  const builds = (second: string): string =>
    `builds:\n  a:\n    targets: [claude]\n  b:\n    targets: [${second}]\n`;

  it('settles, and each build passes its own check', async () => {
    await createProject(['claude'], builds('claude, cline'));
    expect(await compile({ allBuilds: true })).toBeUndefined();

    expect(await compile({ allBuilds: true, check: true })).toBeUndefined();
    expect(await compile({ build: 'a', check: true })).toBeUndefined();
    expect(await compile({ build: 'b', check: true })).toBeUndefined();
    expect(await compile()).toBeUndefined();
    const first = await read(MANIFEST);
    expect(await compile({ build: 'a' })).toBeUndefined();
    expect(await compile()).toBeUndefined();
    expect(await compile({ build: 'b' })).toBeUndefined();

    expect(await read(MANIFEST)).toBe(first);
  });

  it('settles again after the source changed', async () => {
    await createProject(['claude'], builds('claude, cline'));
    expect(await compile({ allBuilds: true })).toBeUndefined();
    await write('.promptscript/project.prs', source('two', 'other'));

    expect(await compile({ allBuilds: true })).toBeUndefined();

    expect(await compile({ allBuilds: true, check: true })).toBeUndefined();
  });
});

describe('compiles at the same time', () => {
  it('keeps the entries which another config wrote in the meantime', async () => {
    await createProject(['claude']);
    await write('b.yaml', config(['cursor']));
    let running: Promise<unknown> | undefined;

    await withManifestLock(process.cwd(), async () => {
      running = compile({ config: 'b.yaml' });
      await vi.waitFor(() => expect(existsSync('.cursor/rules/project.mdc')).toBe(true), 10_000);
      // The first config ends while the second one waits
      const sha256 = hashContent('theirs');
      await write(
        MANIFEST,
        JSON.stringify({ version: 1, files: { 'CLAUDE.md': { sha256, target: 'claude' } } })
      );
    });

    expect(await running).toBeUndefined();
    expect(Object.keys(await files())).toEqual(
      expect.arrayContaining(['CLAUDE.md', '.cursor/rules/project.mdc'])
    );
  });

  it('gives the same manifest as one build after the other', async () => {
    await createProject(
      ['claude'],
      'builds:\n  a:\n    targets: [claude]\n  b:\n    targets: [cursor]\n'
    );

    await Promise.all([compile({ build: 'a' }), compile({ build: 'b' })]);

    expect(await compile({ allBuilds: true, check: true })).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')('leaves a read-only manifest as it is', async () => {
    await createProject(['claude']);
    expect(await compile()).toBeUndefined();
    const before = await read(MANIFEST);
    await chmod(MANIFEST, 0o444);
    await write('.promptscript/project.prs', source('one', 'other'));

    expect(await compile()).toBe(1);

    expect(errors()).toContain(`${MANIFEST} cannot be written`);
    expect(await read(MANIFEST)).toBe(before);
    expect(await read('.mcp.json')).not.toContain('other');
    await write('.promptscript/project.prs', source('one'));
    expect(await compile()).toBeUndefined();
  });
});

describe('a compile which fails after its first files', () => {
  it('records the files which it wrote', async () => {
    await createProject(['claude']);
    await write('.promptscript/skills/alpha/SKILL.md', skillFile('one'));
    await write('.promptscript/skills/alpha/references/r.md', 'r\n');
    expect(await compile()).toBeUndefined();
    const before = Object.keys(await files());
    // A directory in the way of a file cannot be written, on each system
    await rm('.claude/skills/alpha/SKILL.md');
    await mkdir('.claude/skills/alpha/SKILL.md');
    await write('.promptscript/project.prs', source('one', 'second'));

    expect(await compile({ force: true })).toBe(1);

    expect(await read('.mcp.json')).toContain('second');
    expect(Object.keys(await files())).toEqual(before);
    await rm('.claude/skills/alpha/SKILL.md', { recursive: true });
    await write('.promptscript/project.prs', source('one', 'third'));
    await expectSettled();
    expect(await read('.mcp.json')).toContain('third');
  });

  it.each([
    ['fails', 1],
    ['ends', undefined],
  ])('does not take an edit for its own content when it %s', async (_, code) => {
    await createProject(['claude']);
    expect(await compile()).toBeUndefined();
    if (code === 1) {
      await rm('CLAUDE.md');
      await mkdir('CLAUDE.md');
    }
    await write('.promptscript/project.prs', source('one', 'second'));
    let running: Promise<unknown> | undefined;

    await withManifestLock(process.cwd(), async () => {
      running = compile({ force: true });
      await vi.waitFor(async () => expect(await read('.mcp.json')).toContain('second'), 10_000);
      await write('.mcp.json', '{ "mine": true }\n');
    });

    expect(await running).toBe(code);
    await rm('CLAUDE.md', { recursive: true });
    await write('.promptscript/project.prs', source('one', 'third'));
    expect(await compile()).toBe(1);
    expect(errors()).toContain('.mcp.json (changed after its record');
    expect(await read('.mcp.json')).toBe('{ "mine": true }\n');
  });

  it('shows the first error when the manifest cannot be written either', async () => {
    await createProject(['claude']);
    await write('CLAUDE.md/keep', '');
    let running: Promise<unknown> | undefined;

    await withManifestLock(process.cwd(), async () => {
      running = compile({ force: true });
      await vi.waitFor(() => expect(existsSync('.mcp.json')).toBe(true), 10_000);
      await write(`${MANIFEST}/keep`, '');
    });

    expect(await running).toBe(1);
    expect(errors()).toContain('Some targets failed to write output');
    expect(existsSync('.mcp.json')).toBe(true);
  });
});

describe('a manifest which lists files that are never generated', () => {
  it('leaves files of Git, configs and sources in place', async () => {
    await createProject(['claude']);
    await write('.promptscript/skills/alpha/SKILL.md', skillFile('one'));
    await write('.promptscript/skills/alpha/references/r.md', 'r\n');
    await write('.git/HEAD', 'ref: refs/heads/main\n');
    await write('other.yaml', config(['claude']));
    await write('packages/a/promptscript.yaml', config(['claude']));
    await write('packages/a/.promptscriptrc.yml', config(['claude']));
    const kept = [
      '.git/HEAD',
      'packages/a/promptscript.yaml',
      'packages/a/.promptscriptrc.yml',
      '.promptscript/project.prs',
      'promptscript.yaml',
      'other.yaml',
      '.promptscript/skills/alpha/SKILL.md',
      '.promptscript/skills/alpha/references/r.md',
    ];
    const listed = await Promise.all(
      [...kept, 'old.md'].map(async (path) => {
        if (path === 'old.md') await write(path, 'old\n');
        const sha256 = hashContent(await read(path));
        return [path, { sha256, target: 'claude', project: 'other.yaml' }];
      })
    );
    await write(MANIFEST, JSON.stringify({ version: 1, files: Object.fromEntries(listed) }));

    expect(await compile({ config: 'other.yaml' })).toBeUndefined();

    expect(kept.filter((path) => !existsSync(path))).toEqual([]);
    expect(existsSync('old.md')).toBe(false);
  });

  it('knows a copy with the name of a source as a generated file', async () => {
    await createProject(['claude']);
    const folder = '.promptscript/skills/alpha';
    const copies = ['examples/a.prs', 'examples/promptscript.yaml'];
    await write(`${folder}/SKILL.md`, skillFile('one'));
    await write(`${folder}/references/r.md`, 'r\n');
    for (const path of copies) await write(`${folder}/${path}`, 'one\n');
    expect(await compile()).toBeUndefined();
    for (const path of copies) await write(`${folder}/${path}`, 'two\n');

    await expectSettled();

    for (const path of copies) expect(await read(`.claude/skills/alpha/${path}`)).toBe('two\n');
    await rm(folder, { recursive: true });
    expect(await compile()).toBeUndefined();
    expect(existsSync('.claude/skills/alpha')).toBe(false);
  });

  it('leaves them in place when the manifest spells them in another case', async () => {
    await createProject(['claude']);
    await write('.promptscript/skills/alpha/SKILL.md', skillFile('one'));
    await write('.promptscript/skills/alpha/references/r.md', 'r\n');
    await write('other.yaml', config(['claude']));
    const spelled = ['Other.yaml', '.promptscript/skills/Alpha/references/r.md'];
    const listed = await Promise.all(
      spelled.map(async (path) => {
        // Where case counts, the spelled one is an own file, which stays too
        if (!existsSync(path)) await write(path, 'x\n');
        const sha256 = hashContent(await read(path));
        return [path, { sha256, target: 'claude', project: 'other.yaml' }];
      })
    );
    await write(MANIFEST, JSON.stringify({ version: 1, files: Object.fromEntries(listed) }));

    expect(await compile({ config: 'other.yaml' })).toBeUndefined();

    expect(spelled.filter((path) => !existsSync(path))).toEqual([]);
    expect(existsSync('other.yaml')).toBe(true);
    expect(await read('.promptscript/skills/alpha/references/r.md')).toBe('r\n');
  });
});
