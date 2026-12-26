import { createHash } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findGeneratedSkillCopies } from '../utils/generated-manifest.js';

describe('isOlderOutput', () => {
  let root: string | undefined;

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  it('should take only an unchanged file which is listed without an origin', async () => {
    const sha256 = createHash('sha256').update('same').digest('hex');
    root = await mkdtemp(join(tmpdir(), 'prs-origin-'));
    await writeFile(
      join(root, '.promptscript-generated.json'),
      JSON.stringify({
        version: 1,
        files: { old: { sha256 }, known: { sha256, origin: 'file' } },
      })
    );

    const { isOlderOutput } = await findGeneratedSkillCopies(root);
    const dir = await realpath(root);

    expect(isOlderOutput!(join(dir, 'old'), 'same')).toBe(true);
    expect(isOlderOutput!(join(dir, 'old'), 'edited')).toBe(false);
    expect(isOlderOutput!(join(dir, 'known'), 'same')).toBe(false);
    expect(isOlderOutput!(join(dir, 'other'), 'same')).toBe(false);
  });
});
