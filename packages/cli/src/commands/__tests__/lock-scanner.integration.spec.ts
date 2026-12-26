import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectRemoteImports } from '../lock-scanner.js';

describe('inline skill imports in the lock scanner', () => {
  it.each(['@skills', '@extend skills', '@extend skills.ops', '@override skills'])(
    'follows a local @use in %s to its remote dependency',
    async (target) => {
      const root = await mkdtemp(join(tmpdir(), 'prs-lock-inline-'));
      try {
        const entry = join(root, 'project.prs');
        const meta = '@meta { id: "project" syntax: "1.7.0" }\n';
        const base = target === '@skills' ? '' : '@skills { ops: { description: "Ops" } }\n';
        await writeFile(entry, `${meta}${base}${target} {\n  @use ./triage\n}\n`);
        await writeFile(
          join(root, 'triage.prs'),
          '@meta { id: "triage" syntax: "1.7.0" }\n@use github.com/acme/repo/triage\n'
        );

        const imports = await collectRemoteImports(entry, { localPath: root, strict: true });

        expect(imports).toEqual([
          { repoUrl: 'https://github.com/acme/repo', path: 'triage', version: '' },
        ]);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  );
});
