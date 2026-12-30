import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importMultipleFiles, type MultiImportOptions } from '../multi-importer.js';

describe('import for a project which has the blocks in another shape', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'promptscript-blocks-'));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  async function importTexts(
    texts: string[],
    options: Partial<MultiImportOptions>,
    extension = 'md'
  ): Promise<string> {
    const paths = texts.map((_text, index) => join(folder, `${index}.${extension}`));
    await Promise.all(paths.map((path, index) => writeFile(path, texts[index]!)));
    const { files } = await importMultipleFiles(paths, { projectName: 'test', ...options });
    return [...files.values()].join('\n');
  }

  it('writes the text of a block, and of a second identity, to the other one', async () => {
    const texts = ['You are a reviewer.\n\n## Style\n\nUse tabs.\n', 'Be kind.\n'];

    const result = await importTexts(texts, { blockFor: { context: 'knowledge' } });

    expect(result).not.toContain('@context');
    const knowledge = result.slice(result.indexOf('@knowledge'));
    expect(knowledge).toContain('## Style');
    expect(knowledge).toContain('Be kind.');
  });

  it('keeps the title of a list which becomes a text', async () => {
    const result = await importTexts(["## Don'ts\n\n- Force push\n"], {
      blockFor: { restrictions: 'context' },
    });

    expect(result).toContain("## Don'ts\n    \n    - Force push");
  });

  it('writes the texts of all blocks when they go to the identity', async () => {
    const texts = ['You are a reviewer.\n\n## Style\n\nUse tabs.\n', 'Be kind.\n'];

    const result = await importTexts(texts, { blockFor: { context: 'identity' } });

    for (const text of ['You are a reviewer.', 'Use tabs.', 'Be kind.']) {
      expect(result.split(text)).toHaveLength(2);
    }
  });

  it('gives a rule for some files another name than the project has', async () => {
    const rule = '---\napplyTo: "*.ts"\n---\n\nUse tabs.\n';

    const result = await importTexts([rule], { takenGuards: ['0'] }, 'instructions.md');

    expect(result).toContain('"0-2": {');
  });
});
