import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Resolver } from '../resolver.js';

describe('local paths in messages', () => {
  let root: string | undefined;

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  it.skipIf(process.platform === 'win32')(
    'logs a local import path that looks like a URL as it is',
    async () => {
      root = await mkdtemp(join(tmpdir(), 'prs-path-'));
      const project = join(root, 'a x:y@c.com');
      await mkdir(project);
      await writeFile(join(project, 'base.prs'), '@meta { id: "base" syntax: "1.0.0" }\n');
      await writeFile(
        join(project, 'entry.prs'),
        '@meta { id: "entry" syntax: "1.0.0" }\n@use ./base\n'
      );
      const messages: string[] = [];
      const resolver = new Resolver({
        registryPath: join(root, 'registry'),
        localPath: project,
        cache: false,
        logger: {
          verbose: (message) => messages.push(message),
          debug: (message) => messages.push(message),
          warn: (message) => messages.push(message),
        },
      });

      const result = await resolver.resolve(join(project, 'entry.prs'));

      expect(result.errors).toEqual([]);
      expect(messages).toContain(`  → ${join(project, 'base.prs')}`);
    }
  );
});
