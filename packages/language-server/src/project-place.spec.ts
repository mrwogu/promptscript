import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { projectPlaceOf, realPathIn } from './project-place.js';

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return { ...fs, lstatSync: vi.fn(fs.lstatSync) };
});

describe('the project of a file', () => {
  let base: string;
  let workspace: string;

  beforeEach(() => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-place-')));
    workspace = join(base, 'work');
  });

  afterEach(() => {
    rmSync(base, { recursive: true, force: true });
  });

  function write(...files: string[]): void {
    for (const file of files) {
      mkdirSync(dirname(join(base, file)), { recursive: true });
      writeFileSync(join(base, file), '');
    }
  }

  const rootOf = (file: string, folders = [workspace]): string | undefined =>
    projectPlaceOf(join(base, file), folders)?.root;

  it('should be the nearest folder with a config', () => {
    write('work/promptscript.yaml', 'work/a/b/x.prs', 'work/a/promptscript.yaml', 'work/c/x.prs');

    expect(rootOf('work/a/b/x.prs')).toBe(join(workspace, 'a'));
    expect(rootOf('work/c/x.prs')).toBe(workspace);
  });

  it.each(['promptscript.yml', '.promptscriptrc.yaml', '.promptscriptrc.yml'])(
    'should know the config name %s',
    (name) => {
      write(`work/${name}`, 'work/x.prs');

      expect(projectPlaceOf(join(workspace, 'x.prs'), [workspace])).toEqual({
        root: workspace,
        configFile: join(workspace, name),
        workspace,
      });
    }
  );

  it('should not look above the workspace', () => {
    write('promptscript.yaml', 'work/x.prs');

    expect(rootOf('work/x.prs')).toBeUndefined();
  });

  it('should be nothing for a file out of the workspace', () => {
    write('other/promptscript.yaml', 'other/x.prs', 'work/x.prs', 'work-2/promptscript.yaml');

    expect(rootOf('other/x.prs')).toBeUndefined();
    expect(rootOf('work-2/x.prs')).toBeUndefined();
    expect(rootOf('work/x.prs', [])).toBeUndefined();
  });

  it('should find a project above a folder which is opened too', () => {
    write('work/promptscript.yaml', 'work/a/x.prs');

    expect(rootOf('work/a/x.prs', [join(workspace, 'a'), workspace])).toBe(workspace);
  });

  it('should have real paths when the workspace is opened through a link', () => {
    write('work/promptscript.yaml', 'work/x.prs');
    symlinkSync(workspace, join(base, 'link'), 'junction');

    expect(projectPlaceOf(join(base, 'link/x.prs'), [join(base, 'link')])).toEqual({
      root: workspace,
      configFile: join(workspace, 'promptscript.yaml'),
      workspace,
    });
  });

  it.skipIf(process.platform === 'win32')(
    'should not read a config which is a link out of the workspace, nor one above it',
    () => {
      write('promptscript.yaml', 'work/promptscript.yaml', 'work/a/x.prs');
      symlinkSync(join(base, 'promptscript.yaml'), join(workspace, 'a/promptscript.yaml'));

      expect(rootOf('work/a/x.prs')).toBeUndefined();
    }
  );

  it('should not take the config of a vendored copy', () => {
    const copy = 'work/.promptscript/vendor/github.com/acme/a';
    write('work/promptscript.yaml', `${copy}/promptscript.yaml`, `${copy}/x.prs`);

    expect(rootOf(`${copy}/x.prs`)).toBe(workspace);
    expect(rootOf(`${copy}/x.prs`, [join(base, copy)])).toBeUndefined();
  });

  it('should not count a folder as a config', () => {
    write('work/promptscript.yaml/x', 'work/x.prs');

    expect(rootOf('work/x.prs')).toBeUndefined();
  });

  it('should not follow a folder which leads out of the workspace', () => {
    write('other/promptscript.yaml', 'other/x.prs', 'work/promptscript.yaml');
    symlinkSync(join(base, 'other'), join(workspace, 'other'), 'junction');

    expect(rootOf('work/other/x.prs')).toBeUndefined();
    expect(realPathIn(workspace, join(workspace, 'other/x.prs'))).toBeUndefined();
  });

  it('should not follow a link in the same repository which leads out of the workspace', () => {
    write('.git/HEAD', 'other/promptscript.yaml', 'other/x.prs', 'work/promptscript.yaml');
    symlinkSync(join(base, 'other'), join(workspace, 'other'), 'junction');

    expect(rootOf('work/other/x.prs')).toBeUndefined();
    expect(realPathIn(workspace, join(workspace, 'other/x.prs'))).toBeUndefined();
  });

  it('should end when the workspace is the whole disk', () => {
    write('work/x.prs');
    const look = vi.mocked(lstatSync);
    const real = look.getMockImplementation()!;
    onTestFinished(() => {
      look.mockImplementation(real);
    });
    // The computer can have a config in a folder above the temporary one
    const hideConfigs = (...given: Parameters<typeof lstatSync>): unknown =>
      /promptscript(?:rc)?\.ya?ml$/.test(String(given[0])) ? undefined : real(...given);
    look.mockImplementation(hideConfigs as typeof lstatSync);

    expect(rootOf('work/x.prs', [parse(base).root])).toBeUndefined();
    expect(look).toHaveBeenCalledWith(join(parse(base).root, 'promptscript.yaml'), {
      throwIfNoEntry: false,
    });
  });

  it('should have no real path for a missing file', () => {
    write('work/x.prs');

    expect(realPathIn(workspace, join(workspace, 'missing'))).toBeUndefined();
    expect(realPathIn(workspace, join(workspace, 'x.prs'))).toBe(join(workspace, 'x.prs'));
  });
});
