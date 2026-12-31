import { describe, expect, it, vi } from 'vitest';
import { detectAITools } from '../utils/ai-tools-detector.js';
import { defaultFileSystem, type CliServices } from '../services.js';

/** Two file numbers of NTFS which are the same number once rounded. */
const FIRST = 9_007_199_254_740_992n;
const SECOND = 9_007_199_254_740_993n;

vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  lstat: async (path: string, options?: { bigint?: boolean }) => {
    const ino = path.endsWith('CLAUDE.md') ? FIRST : SECOND;
    return {
      // As Node.js does: a number unless bigint is asked for
      dev: options?.bigint ? 1n : 1,
      ino: options?.bigint ? ino : Number(ino),
      isFile: () => true,
      isSymbolicLink: () => false,
    };
  },
}));

describe('detectAITools with large file numbers', () => {
  it('keeps two files apart whose numbers round to the same one', async () => {
    const services = {
      fs: {
        existsSync: (path: string) => path === 'CLAUDE.md' || path === 'AGENTS.md',
        readdir: vi.fn().mockResolvedValue([]),
        readFile: vi.fn().mockResolvedValue('# mock content'),
        lstat: defaultFileSystem.lstat,
      },
      prompts: {},
      cwd: '/test',
    } as unknown as CliServices;

    const result = await detectAITools(services);

    expect(
      result.migrationCandidates.map(({ path }) => path).sort((a, b) => a.localeCompare(b))
    ).toEqual(['AGENTS.md', 'CLAUDE.md']);
  });
});
