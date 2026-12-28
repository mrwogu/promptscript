import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkCommand } from '../check.js';
import { compileCommand } from '../compile.js';
import { explainCommand } from '../explain.js';
import { fmtCommand } from '../fmt.js';
import { validateCommand } from '../validate.js';

const originalCwd = process.cwd();
const SKILL = '---\nname: loc\ndescription: d\n---\n\nLocal.\n';
const MAIN = '@meta { id: "p" syntax: "1.0.0" }\n@use ./other\n@identity { """x""" }\n';
const OTHER =
  '@meta { id: "other" syntax: "1.1.0" }\n@agents { helper: { description: "d" content: "c" } }\n';

describe.skipIf(process.platform === 'win32')('a project reached through a link', () => {
  let base: string;
  let real: string;
  let link: string;
  let output: string[];

  const read = (file: string): Promise<string> => readFile(join(real, file), 'utf-8');
  const write = (file: string, content: string): Promise<void> =>
    writeFile(join(real, file), content);
  /** The manifest without its hashes, which change with the time in the markers. */
  const manifest = async (): Promise<string> =>
    (await read('.promptscript-generated.json')).replace(/"sha256":"\w+"/g, '');
  const printed = (): string => output.join('\n');
  const configure = (...lines: string[]): Promise<void> =>
    write(
      'promptscript.yaml',
      ['id: t', "syntax: '1.0.0'", ...lines, 'targets:', '  - claude', '  - codex', ''].join('\n')
    );

  beforeEach(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), 'prs-link-')));
    real = join(base, 'real');
    link = join(base, 'link');
    await mkdir(join(real, '.promptscript/skills/loc'), { recursive: true });
    await mkdir(join(base, 'outside'));
    await symlink(real, link);
    await configure();
    await write(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.0.0" }\n@identity { """x""" }\n'
    );
    await write('.promptscript/main.prs', MAIN);
    await write('.promptscript/other.prs', OTHER);
    await write('.promptscript/skills/loc/SKILL.md', SKILL);
    process.chdir(real);
    output = [];
    const capture = (...values: unknown[]): void => {
      output.push(values.map(String).join(' '));
    };
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'warn').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    await rm(base, { recursive: true, force: true });
  });

  it('validates a file argument', async () => {
    await validateCommand({ files: [join(link, '.promptscript/main.prs')] });

    expect(process.exitCode ?? 0, printed()).toBe(0);
  });

  it('fixes a file argument', async () => {
    await validateCommand({ fix: true, files: [join(link, '.promptscript/main.prs')] });

    expect(await read('.promptscript/main.prs')).toContain('syntax: "1.1.0"');
  });

  it('compiles an absolute entry', async () => {
    await configure('input:', `  entry: ${join(link, '.promptscript/main.prs')}`);

    await compileCommand({});

    expect(process.exitCode ?? 0, printed()).toBe(0);
    expect(await read('CLAUDE.md')).toContain('x');
  });

  it('checks an absolute entry', async () => {
    await configure('input:', `  entry: ${join(link, '.promptscript/main.prs')}`);

    await checkCommand({});

    expect(process.exitCode ?? 0, printed()).toBe(0);
    expect(printed()).toContain('Project resolution');
  });

  it('compiles with --cwd and records the same manifest', async () => {
    await configure('output:', '  manifest: true');
    await compileCommand({ cwd: real });
    const expected = await manifest();
    await rm(join(real, '.promptscript-generated.json'));
    await rm(join(real, '.agents'), { recursive: true });
    await rm(join(real, '.claude'), { recursive: true });
    await rm(join(real, 'CLAUDE.md'));
    await rm(join(real, 'AGENTS.md'));

    await compileCommand({ cwd: link });

    expect(process.exitCode ?? 0, printed()).toBe(0);
    expect(await manifest()).toBe(expected);
    expect(expected).toContain('"source":".promptscript/skills/loc/SKILL.md"');
  });

  it('keeps the paths of explain relative to the project', async () => {
    await explainCommand('identity', { cwd: link, format: 'json' });

    expect(printed()).toContain('.promptscript/project.prs');
    expect(printed()).not.toContain(base);
  });

  it.each(['real', 'link'])(
    'does not read skills through a link which leaves the project, by the %s path',
    async (name) => {
      await mkdir(join(base, 'outside/skills/evil'), { recursive: true });
      await writeFile(join(base, 'outside/skills/evil/SKILL.md'), SKILL.replace('loc', 'evil'));
      await symlink(join(base, 'outside'), join(real, '.agents'));

      await compileCommand({ cwd: join(base, name), target: 'claude' });

      expect(process.exitCode ?? 0, printed()).toBe(0);
      expect(await read('.claude/skills/loc/SKILL.md')).toContain('Local.');
      await expect(read('.claude/skills/evil/SKILL.md')).rejects.toThrow();
    }
  );

  it.each(['real', 'link'])(
    'does not write through a link which leaves the project, by the %s path',
    async (name) => {
      await symlink(join(base, 'outside'), join(real, '.claude'));

      await compileCommand({ cwd: join(base, name), force: true });

      expect(process.exitCode, printed()).toBe(1);
      await expect(readFile(join(base, 'outside/skills/loc/SKILL.md'))).rejects.toThrow();
    }
  );

  it('says that a file whose imports it cannot read was not checked', async () => {
    await write('.promptscript/main.prs', MAIN.replace('./other', './missing'));

    await validateCommand({ fix: true, files: ['.promptscript/main.prs'] });

    expect(printed()).toContain('could not be checked');
    expect(printed()).not.toContain('No syntax version fixes needed.');
  });

  // `out/..` is the project by its spelling, and `outside` for the file system
  describe('with `..` behind a link which leaves the project', () => {
    const UNFORMATTED = '@meta {  id: "x" syntax: "1.0.0" }\n@use ./other\n';
    let through: (file: string) => string;
    let outside: (file: string) => string;

    beforeEach(async () => {
      await mkdir(join(base, 'outside/deep'), { recursive: true });
      await symlink('../outside/deep', join(real, 'out'));
      through = (file) => `${real}/out/../${file}`;
      outside = (file) => join(base, 'outside', file);
      for (const file of [join(real, 'x.prs'), outside('x.prs')]) {
        await writeFile(file, UNFORMATTED);
      }
      await write('other.prs', OTHER);
      await writeFile(outside('other.prs'), OTHER);
    });

    it('formats the project file', async () => {
      fmtCommand({ paths: [through('x.prs')] });

      expect(await read('x.prs')).not.toBe(UNFORMATTED);
      expect(await readFile(outside('x.prs'), 'utf-8')).toBe(UNFORMATTED);
    });

    it('fixes the project file', async () => {
      await validateCommand({ fix: true, files: [through('x.prs')] });

      expect(await read('x.prs')).toContain('syntax: "1.1.0"');
      expect(await readFile(outside('x.prs'), 'utf-8')).toBe(UNFORMATTED);
    });

    it('validates the project file', async () => {
      await writeFile(outside('x.prs'), 'broken {');

      await validateCommand({ files: [through('x.prs')] });

      expect(process.exitCode ?? 0, printed()).toBe(0);
    });

    it('compiles the project entry', async () => {
      const entry = (text: string): string =>
        `@meta { id: "e" syntax: "1.0.0" }\n@identity { """${text}""" }\n`;
      await write('entry.prs', entry('Inside.'));
      await writeFile(outside('entry.prs'), entry('Outside.'));
      await configure('input:', `  entry: ${through('entry.prs')}`);

      await compileCommand({});

      expect(await read('CLAUDE.md')).toContain('Inside.');
    });

    it('loads the project config of --config', async () => {
      const config = "id: t\nsyntax: '1.0.0'\ntargets:\n  - ";
      await write('alt.yaml', `${config}claude\n`);
      await writeFile(outside('alt.yaml'), `${config}codex\n`);

      await compileCommand({ config: through('alt.yaml') });

      expect(existsSync(join(real, 'CLAUDE.md')), printed()).toBe(true);
      expect(existsSync(join(real, 'AGENTS.md'))).toBe(false);
    });
  });

  it.each(['.promptscript/skills/../main.prs', '.promptscript//main.prs'])(
    'prints %s normalized',
    async (file) => {
      await validateCommand({ fix: true, files: [`${real}/${file}`] });

      expect(printed()).toContain(`Fixed: ${join(real, '.promptscript/main.prs')} `);
    }
  );

  it.each([
    ['a link to the project', 'link', '.promptscript/other.prs'],
    ['a link to a project file', 'alias.prs', '.promptscript/other.prs'],
  ])('formats %s', async (_, argument, formatted) => {
    await symlink(join(real, formatted), join(base, 'alias.prs'));

    fmtCommand({ paths: [join(base, argument)] });

    expect(await read(formatted)).not.toBe(OTHER);
  });

  it.each([
    ['below the project', 'real/.promptscript/out.prs'],
    ['beside the project', 'alias.prs'],
  ])('does not format a link %s which leads out of it', async (_, argument) => {
    const target = join(base, 'outside/x.prs');
    await writeFile(target, OTHER);
    await symlink(target, join(real, '.promptscript/out.prs'));
    await symlink(target, join(base, 'alias.prs'));

    fmtCommand({ paths: [join(base, argument)] });

    expect(await readFile(target, 'utf-8')).toBe(OTHER);
    expect(printed()).toContain('symbolic link');
  });

  // For a disk which ignores the case of names, as on macOS
  it('fixes a file named with another case of the project path', async (context) => {
    const other = join(base, 'REAL', '.promptscript/main.prs');
    context.skip(!existsSync(other));

    await validateCommand({ fix: true, files: [other] });

    expect(await read('.promptscript/main.prs'), printed()).toContain('syntax: "1.1.0"');
  });
});
