import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseForEditor } from '@promptscript/parser';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { filePathOf, localImportTarget, projectRootOf } from './local-import.js';

describe('localImportTarget', () => {
  let root: string;
  let project: string;
  let entry: string;

  const write = (...path: string[]): string => {
    const file = join(root, ...path);
    mkdirSync(resolve(file, '..'), { recursive: true });
    writeFileSync(file, '@identity {\n}\n');
    return file;
  };
  const target = (raw: string, folders = [project]): string | undefined =>
    localImportTarget(parseForEditor(`@use ${raw}\n`).ast.uses[0]!.path, entry, folders);

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-import-')));
    project = join(root, 'project');
    entry = write('project', 'prs', 'project.prs');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('finds a file with and without its ending, also in a folder above', () => {
    const base = write('project', 'prs', 'base.prs');
    const shared = write('project', 'shared.prs');
    const notes = write('project', 'prs', 'notes.md');

    expect(target('./base')).toBe(base);
    expect(target('./base.prs')).toBe(base);
    expect(target('../shared')).toBe(shared);
    expect(target('./notes.md')).toBe(notes);
  });

  it('gives nothing for a missing file and for a folder', () => {
    write('project', 'prs', 'skills', 'one.prs');
    mkdirSync(join(project, 'prs', 'folder.prs'));

    expect(target('./gone')).toBeUndefined();
    expect(target('./skills')).toBeUndefined();
    expect(target('./folder')).toBeUndefined();
    expect(target('./')).toBeUndefined();
  });

  it('gives nothing for a path out of the project', () => {
    const outside = write('outside.prs');

    expect(target('../../outside')).toBeUndefined();
    expect(target('../../outside', [root])).toBe(outside);
  });

  it('knows only the folder of a file which is in no workspace folder', () => {
    write('project', 'shared.prs');
    const base = write('project', 'prs', 'base.prs');

    expect(target('./base', [])).toBe(base);
    expect(target('../shared', [])).toBeUndefined();
  });

  it.each(['@company/base', 'github.com/org/repo/base'])('gives nothing for %s', (raw) => {
    write('project', 'registry', '@company', 'base.prs');

    expect(target(raw)).toBeUndefined();
  });

  it('gives nothing for a file in the Git data', () => {
    write('project', 'prs', '.git', 'x.prs');

    expect(target('./.git/x')).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')('gives nothing for a link out of the project', () => {
    const outside = write('outside.prs');
    write('secret', 'base.prs');
    symlinkSync(outside, join(project, 'prs', 'linked.prs'));
    symlinkSync(join(root, 'secret'), join(project, 'prs', 'secret'));
    symlinkSync(join(root, 'gone.prs'), join(project, 'prs', 'dangling.prs'));
    // The default folder of a registry has no other rules here
    symlinkSync(root, join(project, 'registry'));
    mkdirSync(join(root, '@company'));
    write('@company', 'base.prs');

    expect(target('./linked')).toBeUndefined();
    expect(target('./secret/base')).toBeUndefined();
    expect(target('./dangling')).toBeUndefined();
    expect(target('../registry/@company/base')).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')('follows a link which stays in the project', () => {
    write('project', 'shared.prs');
    const link = join(project, 'prs', 'linked.prs');
    symlinkSync('../shared.prs', link);

    expect(target('./linked')).toBe(link);
  });
});

describe('filePathOf', () => {
  it('reads the path of a file', () => {
    const file = resolve('/work/a b/project.prs');

    expect(filePathOf(pathToFileURL(file).href)).toBe(file);
  });

  it.each(['untitled:Untitled-1', 'git:/a.prs', 'file://server/share/a.prs', 'file:///a%2Fb', 'x'])(
    'gives nothing for %s',
    (uri) => {
      expect(filePathOf(uri)).toBeUndefined();
    }
  );
});

describe('projectRootOf', () => {
  it('takes the innermost folder which holds the file', () => {
    const [outer, inner, other] = ['/w', '/w/app', '/w/app2'].map((path) => resolve(path));

    expect(projectRootOf(resolve('/w/app/a.prs'), [outer!, inner!, other!])).toBe(inner);
    expect(projectRootOf(resolve('/x/a.prs'), [outer!, inner!])).toBe(resolve('/x'));
  });
});
