import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fmtCommand } from '../fmt.js';
import { validateCommand } from '../validate.js';

const SOURCE = '@meta{id:"x" syntax:"1.0.0"}\n@agents{r:{description:"d" content:"c"}}\n';

describe('rewriting files behind links', () => {
  let root: string;
  let out: string[];

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-writes-')));
    out = [];
    for (const name of ['outside/x.prs', 'outside/sub/y.prs', 'project/lib/z.prs']) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), SOURCE);
    }
    symlinkSync(join(root, 'outside'), join(root, 'project/out'));
    symlinkSync(join(root, 'outside/x.prs'), join(root, 'project/file.prs'));
    symlinkSync(join(root, 'project/lib'), join(root, 'project/own'));
    symlinkSync(join(root, 'project'), join(root, 'via'));
    vi.spyOn(process, 'cwd').mockReturnValue(join(root, 'project'));
    const capture = (...args: unknown[]): void => {
      out.push(args.join(' '));
    };
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'warn').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
  });
  afterEach(() => {
    process.exitCode = undefined;
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  const read = (name: string): string => readFileSync(join(root, name), 'utf-8');

  const run = {
    fmt: async (path: string): Promise<void> => fmtCommand({ paths: [path] }),
    'validate --fix': async (path: string): Promise<void> =>
      validateCommand({ fix: true, files: [path] }),
  };

  describe.each(['fmt', 'validate --fix'] as const)('%s', (command) => {
    it.each([
      ['a path through a linked folder', 'out/x.prs', 'outside/x.prs'],
      ['a file in a folder below a link', 'out/sub/y.prs', 'outside/sub/y.prs'],
    ])('should leave %s which leads out of the project', async (_name, path, file) => {
      await run[command](path);

      expect(read(file)).toBe(SOURCE);
      expect(out.join('\n')).toContain('a link leads out of the project');
    });

    it.each([
      ['a path through a link inside the project', 'own/z.prs', 'project/lib/z.prs'],
      ['a path which is written as outside', '../outside/x.prs', 'outside/x.prs'],
    ])('should write %s', async (_name, path, file) => {
      await run[command](path);

      expect(read(file)).not.toBe(SOURCE);
    });

    it('should write a file of a project which is reached through a link', async () => {
      vi.mocked(process.cwd).mockReturnValue(join(root, 'via'));

      await run[command]('lib/z.prs');

      expect(read('project/lib/z.prs')).not.toBe(SOURCE);
    });
  });

  describe.each([
    ['a config', 'promptscript.yaml'],
    ['a .promptscript folder', '.promptscript/project.prs'],
    ['only Git data', '.git/HEAD'],
  ])('started below a project with %s', (_what, marker) => {
    beforeEach(() => {
      for (const name of [`project/${marker}`, 'project/sub/keep']) {
        mkdirSync(dirname(join(root, name)), { recursive: true });
        writeFileSync(join(root, name), '');
      }
      vi.mocked(process.cwd).mockReturnValue(join(root, 'project/sub'));
    });

    it.each(['fmt', 'validate --fix'] as const)(
      '%s should leave a file behind a linked folder',
      async (command) => {
        await run[command](join(root, 'project/out/x.prs'));

        expect(read('outside/x.prs')).toBe(SOURCE);
      }
    );

    it('validate --fix should leave a linked file', async () => {
      await run['validate --fix'](join(root, 'project/file.prs'));

      expect(read('outside/x.prs')).toBe(SOURCE);
    });

    it.each(['fmt', 'validate --fix'] as const)(
      '%s should write a path which is written as outside',
      async (command) => {
        await run[command](join(root, 'outside/x.prs'));

        expect(read('outside/x.prs')).not.toBe(SOURCE);
      }
    );
  });

  describe.each(['fmt', 'validate --fix'] as const)('%s in a sub folder', (command) => {
    beforeEach(() => {
      mkdirSync(join(root, 'project/sub'));
      symlinkSync('../lib', join(root, 'project/sub/shared'));
      vi.mocked(process.cwd).mockReturnValue(join(root, 'project/sub'));
    });

    it('should write a file behind a link to another folder of the project', async () => {
      writeFileSync(join(root, 'project/promptscript.yaml'), '');

      await run[command](join(root, 'project/sub/shared/z.prs'));

      expect(read('project/lib/z.prs')).not.toBe(SOURCE);
    });

    it('should leave it when nothing says that the folder above is the project', async () => {
      await run[command](join(root, 'project/sub/shared/z.prs'));

      expect(read('project/lib/z.prs')).toBe(SOURCE);
    });

    it('should leave a file outside of the Git repository in the project', async () => {
      writeFileSync(join(root, 'project/promptscript.yaml'), '');
      mkdirSync(join(root, 'project/sub/.git'));

      await run[command](join(root, 'project/sub/shared/z.prs'));

      expect(read('project/lib/z.prs')).toBe(SOURCE);
    });
  });

  describe('without a home folder', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it.each(['fmt', 'validate --fix'] as const)('%s should still work', async (command) => {
      vi.stubEnv('HOME', join(root, 'no-home'));
      vi.stubEnv('USERPROFILE', join(root, 'no-home'));

      await run[command]('lib/z.prs');
      await run[command]('out/x.prs');

      expect(read('project/lib/z.prs')).not.toBe(SOURCE);
      expect(read('outside/x.prs')).toBe(SOURCE);
    });
  });

  it('should leave a linked folder which a walk of fmt enters below a link', async () => {
    fmtCommand({ paths: ['out/sub'] });

    expect(read('outside/sub/y.prs')).toBe(SOURCE);
  });

  it('should leave a linked file which validate --fix is given', async () => {
    await validateCommand({ fix: true, files: ['file.prs'] });

    expect(read('outside/x.prs')).toBe(SOURCE);
  });
});
