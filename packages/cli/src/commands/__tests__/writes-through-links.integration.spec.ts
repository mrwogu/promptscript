import { existsSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../../cli.js';
import {
  configure,
  createRepository,
  enterProject,
  leaveProject,
  listen,
  printed,
  publish,
  redirectToHost,
  succeeds,
  writeEntry,
} from './lock-test-project.js';

vi.mock('../../telemetry/session.js', () => ({
  prepareCliTelemetry: () => Promise.resolve(),
  finishCliTelemetry: () => undefined,
  flushCliTelemetry: () => Promise.resolve(),
}));

const REMOTE_SKILL = 'git.test/org/repo/sk/demo/SKILL.md';
const LOCAL_SKILL = '---\nname: my-skill\ndescription: Use it when you need it.\n---\n\ntext\n';
const PRS = '.promptscript';
const LOCK = 'promptscript.lock';
const CONFIG = 'promptscript.yaml';

describe.skipIf(process.platform === 'win32')('project files behind links', () => {
  let served: string;
  let server: Server;
  let host: string;
  let project: string;
  let outside: string;

  beforeAll(async () => {
    served = await createRepository('prs-links-served-');
    await publish(served, {
      'co/base.prs': '@meta { id: "base" syntax: "1.0.0" }\n@standards { a: ["one"] }\n',
      'sk/demo/SKILL.md': '---\nname: demo\ndescription: d\n---\nBody\n',
    });
    ({ server, host } = await listen(served));
  });
  afterAll(async () => {
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  beforeEach(async () => {
    outside = await realpath(await mkdtemp(join(tmpdir(), 'prs-links-outside-')));
    project = await realpath(await enterProject('prs-links-project-'));
    vi.stubEnv('PROMPTSCRIPT_NO_UPDATE_CHECK', '1');
    await redirectToHost(host, ['https://git.test/']);
    await configure("  '@co': https://git.test/org/repo");
    await writeEntry('@use @co/co/base');
    await writeFile('CLAUDE.md', '# Rules\n\nUse tabs.\n');
    await mkdir('rules');
    await writeFile('rules/a.instructions.md', '# Rules\n\nUse tabs.\n');
    await mkdir('my-skill');
    await writeFile('my-skill/SKILL.md', LOCAL_SKILL);
  });
  afterEach(async () => {
    await leaveProject(project);
    await rm(outside, { recursive: true, force: true });
  });

  /** Put a project path into another folder and leave a link to it. */
  async function moveBehindLink(path: string, folder: string): Promise<void> {
    await mkdir(folder, { recursive: true });
    await mkdir(dirname(path), { recursive: true });
    if (existsSync(path)) renameSync(path, join(folder, 'target'));
    await symlink(join(folder, 'target'), path);
  }

  /** The files of a folder with their text. */
  function filesOf(folder: string): Record<string, string> {
    const files = readdirSync(folder, { recursive: true, withFileTypes: true });
    return Object.fromEntries(
      files
        .filter((file) => file.isFile())
        .map((file) => join(file.parentPath, file.name))
        .map((path) => [path, readFileSync(path, 'utf-8')])
    );
  }

  /** As from the shell, since the parser adds defaults to the options. */
  const prs = (...args: string[]): Promise<void> => run(['node', 'prs', ...args]);
  const nothing = async (): Promise<void> => undefined;
  const addRemoteSkill = (): Promise<unknown> => succeeds(() => prs('skills', 'add', REMOTE_SKILL));

  interface Case {
    name: string;
    link: string;
    before?: () => Promise<unknown>;
    run: string[];
    /** A link of this command is refused also when it stays in the project. */
    noLinkedFile?: boolean;
  }

  const cases: Case[] = [
    { name: 'import of a file', link: PRS, run: ['import', 'CLAUDE.md'] },
    {
      name: 'import of a file',
      link: `${PRS}/imported.prs`,
      run: ['import', 'CLAUDE.md'],
    },
    { name: 'import of a folder', link: PRS, run: ['import', 'rules'] },
    { name: 'lock', link: LOCK, run: ['lock'] },
    { name: 'update', link: LOCK, run: ['update'] },
    { name: 'registry add', link: CONFIG, run: ['registry', 'add', '@x', 'git.test/a/b'] },
    {
      name: 'skills add --copy',
      link: `${PRS}/skills`,
      before: () => mkdir(`${PRS}/skills`),
      run: ['skills', 'add', './my-skill', '--copy'],
    },
    {
      name: 'skills add --copy without a target',
      link: `${PRS}/skills/my-skill`,
      run: ['skills', 'add', './my-skill', '--copy'],
      noLinkedFile: true,
    },
    { name: 'skills add', link: PRS, run: ['skills', 'add', './my-skill'] },
    {
      name: 'skills add of a repository',
      link: PRS,
      run: ['skills', 'add', REMOTE_SKILL],
    },
    {
      name: 'skills remove',
      link: PRS,
      before: addRemoteSkill,
      run: ['skills', 'remove', 'demo'],
    },
    {
      name: 'skills remove',
      link: LOCK,
      before: addRemoteSkill,
      run: ['skills', 'remove', 'demo'],
    },
    {
      name: 'skills update',
      link: LOCK,
      before: addRemoteSkill,
      run: ['skills', 'update'],
    },
  ];

  it.each(cases)(
    '$name should not write when $link leads out',
    async ({ link, before, run: args }) => {
      await (before ?? nothing)();
      await moveBehindLink(link, outside);
      const files = { ...filesOf(outside), ...filesOf(project) };

      await prs(...args);

      expect(process.exitCode).toBe(1);
      expect(printed()).toContain(`Link not allowed: ${join(project, link)} leads to ${outside}`);
      expect({ ...filesOf(outside), ...filesOf(project) }).toEqual(files);
    }
  );

  it.each(cases.filter(({ noLinkedFile }) => !noLinkedFile))(
    '$name should write when $link leads to another folder of the project',
    async ({ link, before, run: args }) => {
      await (before ?? nothing)();
      await moveBehindLink(link, join(project, 'own'));
      const files = filesOf(join(project, 'own'));

      await succeeds(() => prs(...args));

      const written = filesOf(join(project, 'own'));
      // An update writes the time of the run
      expect(written).not.toEqual(files);
    }
  );

  it('import should write into a folder which --output names, also a linked one', async () => {
    await symlink(outside, 'out');

    await succeeds(() => prs('import', 'CLAUDE.md', '--output', 'out'));

    expect(await readFile(join(outside, 'imported.prs'), 'utf-8')).toContain('Use tabs.');
  });

  it('import should not follow a linked file in the folder of --output', async () => {
    await mkdir('out');
    await symlink(join(outside, 'x.prs'), 'out/imported.prs');

    await prs('import', 'CLAUDE.md', '--output', 'out');

    expect(process.exitCode).toBe(1);
    expect(existsSync(join(outside, 'x.prs'))).toBe(false);
  });

  it('skills add should change a file which --file names behind a link', async () => {
    await writeFile(join(outside, 'a.prs'), '@meta { id: "a" syntax: "1.0.0" }\n');
    await symlink(outside, 'out');

    await succeeds(() => prs('skills', 'add', REMOTE_SKILL, '--file', 'out/a.prs'));

    expect(await readFile(join(outside, 'a.prs'), 'utf-8')).toContain(REMOTE_SKILL);
  });

  it('skills add --copy --force should replace a skill which is a link', async () => {
    await writeFile(join(outside, 'SKILL.md'), 'old');
    await mkdir(`${PRS}/skills`);
    await symlink(outside, `${PRS}/skills/my-skill`);

    await succeeds(() => prs('skills', 'add', './my-skill', '--copy', '--force'));

    expect(await readFile(`${PRS}/skills/my-skill/SKILL.md`, 'utf-8')).toBe(LOCAL_SKILL);
    expect(await readFile(join(outside, 'SKILL.md'), 'utf-8')).toBe('old');
  });
});
