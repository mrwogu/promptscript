import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { compileCommand } from '../commands/compile.js';
import { initCommand } from '../commands/init.js';
import { validateCommand } from '../commands/validate.js';

vi.mock('ora', () => ({
  default: vi.fn().mockReturnValue({
    start: vi.fn().mockReturnThis(),
    succeed: vi.fn().mockReturnThis(),
    fail: vi.fn().mockReturnThis(),
    stop: vi.fn().mockReturnThis(),
    warn: vi.fn().mockReturnThis(),
  }),
}));

const AGENTS =
  '# Agents\n\n## Style\n\n- Use strict mode\n\n## Restrictions\n\n- Never commit secrets\n';

/** Source files, then texts with the number of times CLAUDE.md must show them after compile. */
const CASES: [string, Record<string, string>, Record<string, number>][] = [
  [
    'a pointer file',
    { 'CLAUDE.md': '@AGENTS.md\n', 'AGENTS.md': AGENTS },
    { '@AGENTS.md': 0, 'Use strict mode': 1, 'commit secrets': 1 },
  ],
  [
    'a pointer file under a project title',
    { 'CLAUDE.md': '# Acme Web App\n\n@AGENTS.md\n', 'AGENTS.md': AGENTS },
    { '@AGENTS.md': 0, 'Use strict mode': 1, 'commit secrets': 1 },
  ],
  [
    'two identities next to a reference',
    {
      'CLAUDE.md':
        '# Claude\n\nYou are a careful senior engineer who works on the payments platform and answers briefly.\n\n## Shared rules\n\n@AGENTS.md\n',
      'AGENTS.md':
        '# Backend\n\nYou are a backend developer on the payments team, mostly Go.\n- Never log TOKCARD numbers\n',
    },
    {
      '@AGENTS.md': 0,
      'careful senior engineer': 1,
      'mostly Go': 1,
      'Never log TOKCARD numbers': 1,
    },
  ],
  [
    'two identities without a reference',
    {
      'CLAUDE.md':
        'You are a developer of the shop and you keep every answer short and to the point.\n',
      'AGENTS.md':
        'You are a developer of the shop.\nAlways run the tests before you finish the work.\n',
    },
    { 'short and to the point': 1, 'run the tests before you finish': 1 },
  ],
  [
    'a reference to an instructions file',
    {
      'CLAUDE.md': '@.github/instructions/ts.instructions.md\n',
      '.github/instructions/ts.instructions.md':
        '---\napplyTo: "src/**"\n---\n\n- Use REST_MARKER\n',
    },
    { '@.github/instructions/ts.instructions.md': 1 },
  ],
];

describe('init, then compile, of files that reference each other', () => {
  const originalCwd = process.cwd();
  let projectDir: string;

  beforeEach(async () => {
    process.exitCode = undefined;
    projectDir = await mkdtemp(join(tmpdir(), 'promptscript-import-references-'));
    process.chdir(projectDir);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    await rm(projectDir, { recursive: true, force: true });
  });

  it.each(CASES)('keeps all text of %s', async (_name, sources, expected) => {
    for (const [path, content] of Object.entries(sources)) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    }

    await initCommand({ yes: true, autoImport: true, targets: ['claude'], hooks: false });
    await validateCommand({ strict: true });
    await compileCommand({ force: true });

    expect(process.exitCode ?? 0).toBe(0);
    const output = await readFile('CLAUDE.md', 'utf-8');
    const counts = Object.keys(expected).map((text) => [text, output.split(text).length - 1]);
    expect(Object.fromEntries(counts)).toEqual(expected);
  });
});
