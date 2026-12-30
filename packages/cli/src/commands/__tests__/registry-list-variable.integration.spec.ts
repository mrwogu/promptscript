import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registryListCommand } from '../registry/list.js';

// The config of the user who runs the specs stays out
vi.mock('../../config/user-config.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../config/user-config.js')>()),
  loadUserConfig: () => Promise.resolve({ version: '1' }),
}));

describe('prs registry list with a login from a variable', () => {
  const originalCwd = process.cwd();
  let project: string;

  beforeEach(async () => {
    project = await realpath(await mkdtemp(join(tmpdir(), 'prs-registry-list-')));
    await writeFile(
      join(project, 'promptscript.yaml'),
      [
        'id: p',
        "syntax: '1.4.0'",
        'targets: [claude]',
        'registries:',
        "  '@user': https://${LIST_LOGIN}@git.example.invalid/o/r.git",
        "  '@password': https://bot:${LIST_LOGIN}@git.example.invalid/o/r.git",
      ].join('\n')
    );
    process.chdir(project);
    vi.stubEnv('LIST_LOGIN', 'made-up-token');
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await rm(project, { recursive: true, force: true });
  });

  it.each(['json', 'text'] as const)(
    'shows the address without its value as %s',
    async (format) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

      await registryListCommand({ format });

      const output = log.mock.calls.flat().join('\n');
      expect(output.match(/https:\/\/git\.example\.invalid\/o\/r\.git/g)).toHaveLength(2);
      expect(output).not.toContain('made-up-token');
    }
  );
});
