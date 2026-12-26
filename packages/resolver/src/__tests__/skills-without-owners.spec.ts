import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseOrThrow } from '@promptscript/parser';
import { resolveNativeSkills } from '../skills.js';

const skillMd = (body: string): string => `---\nname: s\ndescription: d\n---\n${body}\n`;

describe('a sealed skill when the caller gives no owners', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-no-owners-'));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  async function resolve(prs: string, skillFile: string, body: string): Promise<unknown> {
    const source = `@meta { id: "t" syntax: "1.7.0" }\n@skills { s: { ${prs} } }\n`;
    for (const [name, text] of [
      [prs && 'project.prs', source],
      [skillFile, skillMd(body)],
    ] as const) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), text);
    }
    const file = join(root, skillFile.startsWith('skills/') ? 'skills/a.prs' : 'project.prs');
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, source);
    return resolveNativeSkills(
      parseOrThrow(source, { filename: file }),
      join(root, 'registry'),
      file,
      join(root, '.promptscript')
    );
  }

  const SEALED = 'description: "d" content: "c" sealed: ["content"]';

  it('should refuse a SKILL.md with another content', async () => {
    await expect(resolve(SEALED, '.promptscript/skills/s/SKILL.md', 'n')).rejects.toThrow(
      `Cannot change sealed property 'content' on skill "s". Write the sealed value`
    );
  });

  it('should accept a SKILL.md with the sealed content', async () => {
    await expect(resolve(SEALED, '.promptscript/skills/s/SKILL.md', 'c')).resolves.toBeDefined();
  });

  it('should let a file in a skills folder change what it seals and writes', async () => {
    await expect(resolve(SEALED, 'skills/s/SKILL.md', 'n')).resolves.toBeDefined();
  });
});
