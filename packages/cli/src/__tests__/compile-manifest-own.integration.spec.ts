import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, rename, rm, symlink } from 'node:fs/promises';
import { diffCommand } from '../commands/diff.js';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';
import {
  compile,
  enterDirectory,
  read,
  skillFile,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const LOCAL = '.promptscript/skills/alpha';
const UNIVERSAL = '.agents/skills/alpha';
const CLAUDE = '.claude/skills/alpha';

function configure(mode: string, extra = '', targets = ['claude', 'codex']): Promise<void> {
  const list = targets.map((name) => `  - ${name}\n`).join('');
  return write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n${list}includePromptScriptSkill: false\n` +
      `output:\n  markers: ${mode}\n  manifest: true\n${extra}`
  );
}

const project = (skills = ''): Promise<void> =>
  write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n${skills}`
  );

async function createProject(mode: string): Promise<void> {
  await enterDirectory();
  await configure(mode);
  await project();
}

async function writeSkill(directory: string): Promise<void> {
  await write(`${directory}/SKILL.md`, skillFile('Text.'));
  await write(`${directory}/references/r.md`, 'Reference.\n');
}

/** List files as releases before this one did: by hash, without an origin. */
async function listAsOlderRelease(paths: string[]): Promise<void> {
  const manifest = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
    files: Record<string, { sha256: string; target: string }>;
  };
  for (const path of paths) {
    const sha256 = createHash('sha256')
      .update(await read(path))
      .digest('hex');
    manifest.files[path] = { sha256, target: 'codex' };
  }
  await write(GENERATED_MANIFEST_FILE, JSON.stringify(manifest));
}

useCompileHooks();

describe.each(['none', 'static'])('universalDir turned off with markers %s', (mode) => {
  it('keeps a hand-written skill that an older manifest lists', async () => {
    await createProject(mode);
    await compile();
    await writeSkill(UNIVERSAL);
    await listAsOlderRelease([`${UNIVERSAL}/SKILL.md`, `${UNIVERSAL}/references/r.md`]);
    await configure(mode, 'universalDir: false\n');

    await compile();
    await compile();

    expect(await read(`${UNIVERSAL}/SKILL.md`)).toContain('Text.');
    expect(await read(`${UNIVERSAL}/references/r.md`)).toBe('Reference.\n');
  });

  it('still removes a generated copy with its skill', async () => {
    await createProject(mode);
    await configure(mode, 'universalDir: false\n');
    await project('@skills { alpha: { description: "A" content: """Text.""" } }\n');
    await compile();
    await project();

    await compile();

    expect(existsSync(`${UNIVERSAL}/SKILL.md`)).toBe(false);
  });
});

describe.each(['none', 'static'])('a resource of the user with markers %s', (mode) => {
  it('is not removed because the skill file next to it was created', async () => {
    await createProject(mode);
    await configure(mode, '', ['claude']);
    await writeSkill(LOCAL);
    await compile();
    const planned = await read(`${CLAUDE}/references/r.md`);
    await rm(CLAUDE, { recursive: true });
    await rm(GENERATED_MANIFEST_FILE);
    await write(`${CLAUDE}/references/r.md`, planned);

    await compile();
    await compile();
    await rm(LOCAL, { recursive: true });
    await compile();
    await compile();

    expect(await read(`${CLAUDE}/references/r.md`)).toBe(planned);
  });
});

describe('a resource that no run wrote since the manifest was lost, markers none', () => {
  it('needs one more --force when its source changes', async () => {
    await createProject('none');
    await writeSkill(LOCAL);
    await compile();
    await rm(GENERATED_MANIFEST_FILE);
    await write(`${LOCAL}/SKILL.md`, skillFile('Second.'));
    await compile({ force: true });

    await write(`${LOCAL}/references/r.md`, 'Second.\n');

    expect(await compile()).toBe(1);
    expect(await compile({ force: true })).toBeUndefined();
    expect(await compile()).toBeUndefined();
  });
});

/** What the run wrote to the console, as one text. */
function output(): string {
  return [console.log, console.warn, console.error]
    .flatMap((method) => vi.mocked(method).mock.calls)
    .map((call) => call.join(' '))
    .join('\n');
}

async function removedSkill(): Promise<void> {
  await createProject('none');
  await writeSkill(LOCAL);
  expect(await compile()).toBeUndefined();
  await rm(LOCAL, { recursive: true });
  await rm(UNIVERSAL, { recursive: true });
  vi.mocked(console.log).mockClear();
}

describe('compile --check of a removed skill', () => {
  it('does not call the files it would remove unlisted', async () => {
    await removedSkill();

    expect(await compile({ check: true })).toBe(1);

    expect(output()).not.toContain('does not list them');
  });
});

describe('a stale file below a symlinked directory', () => {
  it.skipIf(process.platform === 'win32')('is not reported as removed', async () => {
    await removedSkill();
    await rename('.claude/skills', 'elsewhere');
    await symlink('../elsewhere', '.claude/skills', 'dir');

    await diffCommand({ format: 'json' });
    const report = output();
    expect(await compile()).toBeUndefined();

    expect(report).not.toContain('"kind": "removed"');
    expect(existsSync(`${CLAUDE}/SKILL.md`)).toBe(true);
  });
});

describe('an unknown resource kind in the config', () => {
  it.each(['bogus', 'skills, bogus'])('is rejected by diff like by compile: %s', async (kinds) => {
    await enterDirectory();
    await configure('none', `  resources: [${kinds}]\n`);
    await project();
    expect(await compile()).toBe(1);
    const message = 'Unknown resource kind(s): bogus.';
    expect(output()).toContain(message);
    vi.mocked(console.error).mockClear();

    process.exitCode = undefined;
    await diffCommand({ pager: false });

    expect(process.exitCode).toBe(1);
    expect(vi.mocked(console.error).mock.calls.join('\n')).toContain(message);
  });
});

/** Line ends must not decide who owns a file, so each LF row has its CRLF twin. */
const OWNERSHIP = ['none', 'static'].flatMap((mode) =>
  ['SKILL.md', 'references/r.md'].flatMap((file) =>
    // `not listed`: there before any run. `lost manifest`: generated, without a record.
    ['not listed', 'listed', 'lost manifest'].flatMap((state) =>
      ['LF', 'CRLF'].map((ends) => [mode, file, state, ends] as const)
    )
  )
);

describe('a file that equals the output', () => {
  it.each(OWNERSHIP)('markers %s, %s, %s, %s', async (mode, file, state, ends) => {
    // With static markers SKILL.md carries one, so it is generated, and it shows
    // that the files beside it were generated when there is no record of the skill.
    const marked = mode === 'static' && file === 'SKILL.md';
    // A file with CRLF that was not listed stays unlisted.
    const stays =
      state !== 'listed' &&
      (mode === 'none' || (file !== 'SKILL.md' && (state === 'not listed' || ends === 'CRLF')));
    await enterDirectory();
    await configure(mode, '', ['claude']);
    await project();
    await writeSkill(LOCAL);
    expect(await compile()).toBeUndefined();
    const path = `${CLAUDE}/${file}`;
    const planned = await read(path);
    const content = ends === 'CRLF' ? planned.replaceAll('\n', '\r\n') : planned;
    if (state === 'not listed') {
      await rm(CLAUDE, { recursive: true });
      await rm(GENERATED_MANIFEST_FILE);
    }
    if (state === 'lost manifest') await rm(GENERATED_MANIFEST_FILE);
    await write(path, content);

    expect(await compile()).toBeUndefined();
    if (state !== 'listed' && !marked) expect(await read(path)).toBe(content);
    expect(await compile({ check: true })).toBeUndefined();
    await diffCommand({ check: true, pager: false });
    expect(process.exitCode).toBeUndefined();

    await rm(LOCAL, { recursive: true });
    expect(await compile({ force: mode === 'none' && state === 'listed' })).toBeUndefined();

    expect(existsSync(path)).toBe(stays);
  });
});

describe('a listed resource that was edited, when its skill is removed', () => {
  it('is named once, as a kept stale file', async () => {
    await createProject('none');
    await writeSkill(LOCAL);
    expect(await compile()).toBeUndefined();
    await write(`${CLAUDE}/references/r.md`, 'Mine.\n');
    await rm(LOCAL, { recursive: true });
    await rm(UNIVERSAL, { recursive: true });

    expect(await compile()).toBeUndefined();

    expect(output()).toContain('Kept stale generated file');
    expect(output()).not.toContain('does not list them');
  });
});

describe('diff of a CRLF copy which another source replaced', () => {
  it('reports no modification, like compile which keeps the file', async () => {
    await createProject('none');
    await writeSkill(LOCAL);
    expect(await compile()).toBeUndefined();
    const manifest = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
      files: Record<string, { origin?: string }>;
    };
    const paths = [`${UNIVERSAL}/SKILL.md`, `${UNIVERSAL}/references/r.md`];
    for (const path of paths) {
      manifest.files[path] = { ...manifest.files[path], origin: 'file' };
      await write(path, (await read(path)).replaceAll('\n', '\r\n'));
    }
    await write(GENERATED_MANIFEST_FILE, JSON.stringify(manifest));
    vi.mocked(console.log).mockClear();

    await diffCommand({ pager: false });
    const text = output();
    expect(await compile()).toBeUndefined();

    expect(text).not.toContain('(modified)');
    expect(await read(paths[1] as string)).toContain('\r\n');
  });
});

describe('an unknown resource kind with JSON output', () => {
  it('gives an error document', async () => {
    await enterDirectory();
    await configure('none', '  resources: [bogus]\n');
    await project();

    await diffCommand({ format: 'json' });

    const report = JSON.parse(vi.mocked(console.log).mock.calls.join('\n')) as {
      success: boolean;
      errors: Array<{ message: string }>;
    };
    expect(process.exitCode).toBe(1);
    expect(report.success).toBe(false);
    expect(report.errors[0]?.message).toContain('Unknown resource kind(s): bogus.');
  });
});

/** A mode update changes no content, so it must not make a file of the user ours. */
const MODES = ['none', 'static'].flatMap((mode) =>
  [0o755, 0o644].flatMap((source) =>
    ['LF', 'CRLF'].map((ends) => [mode, source, source === 0o755 ? 0o644 : 0o755, ends] as const)
  )
);
const SCRIPT = 'scripts/run.sh';

async function skillWithScript(mode: string, permissions: number): Promise<void> {
  await enterDirectory();
  await configure(mode, '', ['claude']);
  await project();
  await write(
    `${LOCAL}/SKILL.md`,
    `---\nname: alpha\ndescription: Alpha skill\nscripts:\n  - ${SCRIPT}\n---\n\nText.\n`
  );
  await write(`${LOCAL}/${SCRIPT}`, '#!/bin/sh\necho alpha\n');
  await chmod(`${LOCAL}/${SCRIPT}`, permissions);
}

describe.skipIf(process.platform === 'win32')('a script with another mode than the output', () => {
  it.each(MODES)(
    'markers %s, source %s, own file %s, %s: stays after the skill is removed',
    async (mode, source, own, ends) => {
      await skillWithScript(mode, source);
      const path = `${CLAUDE}/${SCRIPT}`;
      const text = await read(`${LOCAL}/${SCRIPT}`);
      await write(path, ends === 'CRLF' ? text.replaceAll('\n', '\r\n') : text);
      await chmod(path, own);
      expect(await compile()).toBeUndefined();
      expect(await compile()).toBeUndefined();

      await rm(LOCAL, { recursive: true });
      expect(await compile()).toBeUndefined();

      expect(existsSync(path)).toBe(true);
    }
  );

  it.each(['none', 'static'])(
    'markers %s: a listed file stays listed after a mode update and goes with its skill',
    async (mode) => {
      await skillWithScript(mode, 0o644);
      expect(await compile()).toBeUndefined();
      await chmod(`${LOCAL}/${SCRIPT}`, 0o755);
      expect(await compile()).toBeUndefined();
      expect(await read(GENERATED_MANIFEST_FILE)).toContain(`${CLAUDE}/${SCRIPT}`);

      await rm(LOCAL, { recursive: true });
      expect(await compile({ force: mode === 'none' })).toBeUndefined();

      expect(existsSync(`${CLAUDE}/${SCRIPT}`)).toBe(false);
    }
  );
});
