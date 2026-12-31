import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noopLogger, type Logger } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }\n';
const SKILL = '---\nname: x\ndescription: X.\nmetadata:\n  tags: [a, b]\n---\n\nDo x.\n';

describe('warnings about values of a skill file', () => {
  let directory: string;
  let warn: ReturnType<typeof vi.fn<Logger['warn']>>;
  let logger: Logger;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'skill-warnings-'));
    warn = vi.fn();
    logger = { ...noopLogger, warn };
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  async function write(path: string, content: string): Promise<string> {
    const file = join(directory, '.promptscript', path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
    return file;
  }

  function resolver(cache: boolean): Resolver {
    return new Resolver({
      registryPath: join(directory, 'registry'),
      localPath: join(directory, '.promptscript'),
      cache,
      logger,
    });
  }

  const warned = (): number =>
    warn.mock.calls.filter(([text]) => text.includes('metadata value "tags"')).length;

  it.each([
    ['a skill of the entry', 'skills/x/SKILL.md', ''],
    ['an imported file', 'shared/x.md', '@use ./shared/x.md\n'],
    ['an imported folder', 'shared/x/SKILL.md', '@use ./shared\n'],
  ])('come once from each resolve with a cache, for %s', async (_name, path, use) => {
    await write(path, SKILL);
    const entry = await write('project.prs', `${META}${use}@identity { """T.""" }\n`);
    const cached = resolver(true);

    for (const count of [1, 2, 3]) {
      await cached.resolve(entry);
      expect(warned()).toBe(count);
    }
  });

  it('come once from each of two resolves with one logger at the same time', async () => {
    await write('skills/x/SKILL.md', SKILL);
    const entry = await write('project.prs', `${META}@identity { """T.""" }\n`);

    await Promise.all([resolver(false).resolve(entry), resolver(false).resolve(entry)]);

    expect(warned()).toBe(2);
  });

  it('come from an import which only another entry has read', async () => {
    await write('shared/x.md', SKILL);
    await write('part.prs', `${META}@use ./shared/x.md\n`);
    const first = await write('first.prs', `${META}@use ./shared/x.md\n@use ./part\n`);
    const second = await write('second.prs', `${META}@use ./part\n`);
    const cached = resolver(true);

    await cached.resolve(first);
    expect(warned()).toBe(1);
    await cached.resolve(second);

    expect(warned()).toBe(2);
  });
});
