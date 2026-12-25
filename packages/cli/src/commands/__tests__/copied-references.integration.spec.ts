import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import {
  clearOutput,
  compile,
  createRepository,
  enterProject,
  leaveProject,
  lock,
  printed,
  publish,
  readLockfile,
  succeeds,
  writeEntry,
} from './lock-test-project.js';

const META = '@meta { id: "r" syntax: "1.0.0" }\n';
const skill = (name: string, reference: string): string =>
  `${META}@skills { ${name}: { description: "d" content: "c" references: ["${reference}"] } }\n`;
const CLAUDE = '.claude/skills/s';
const CODEX = '.agents/skills/s';

describe('the referenced files of a skill in a .prs file', () => {
  let project: string;
  let served: string | undefined;

  beforeEach(async () => {
    project = await enterProject('prs-copied-refs-');
  });

  afterEach(async () => {
    await leaveProject(project);
    if (served) await rm(served, { recursive: true, force: true });
    served = undefined;
  });

  const configure = (markers: string, extra = ''): Promise<void> =>
    writeFile(
      'promptscript.yaml',
      `id: t\nsyntax: '1.0.0'\nincludePromptScriptSkill: false\n${extra}` +
        `output:\n  markers: ${markers}\n  manifest: true\ntargets:\n  - claude\n  - codex\n`
    );

  it.each(['none', 'static'])('should follow each change of the list, markers %s', async (mode) => {
    const unforced = (): Promise<string> => succeeds(() => compileCommand({}));
    await configure(mode);
    await writeFile('.promptscript/a.md', 'a');
    await writeFile('.promptscript/b.md', 'b');
    await writeFile('.promptscript/base.prs', skill('s', './a.md'));
    const add = '@use ./base\n@extend skills.s { references: ["./b.md"] }';

    await writeEntry(add);
    await unforced();
    await writeFile('.promptscript/a.md', 'changed');
    await unforced();

    for (const folder of [CLAUDE, CODEX]) {
      expect(await readFile(join(folder, 'a.md'), 'utf-8')).toBe('changed');
      expect(await readFile(join(folder, 'b.md'), 'utf-8')).toBe('b');
    }

    await writeEntry(add.replace('"./b.md"', '"./b.md", "!a.md"'));
    await unforced();
    for (const folder of [CLAUDE, CODEX]) {
      expect(existsSync(join(folder, 'a.md'))).toBe(false);
      expect(existsSync(join(folder, 'b.md'))).toBe(true);
    }
  });

  it('should name the line of the list in a registry skill', async () => {
    served = await createRepository('prs-copied-refs-git-');
    const body =
      '    description: "d"\n    content: "c"\n    references: [\n      "SKILL.md"\n    ]\n';
    await publish(
      served,
      { 'skills/s.prs': `${META}@skills {\n  s: {\n${body}  }\n}\n`, 'skills/SKILL.md': 'own' },
      'v1.0.0'
    );
    await writeFile(
      'home/.gitconfig',
      `[url "file://${served}/"]\n  insteadOf = https://git.test/\n`
    );
    await configure('none', "registries:\n  '@r': https://git.test/org/repo\n");
    await writeEntry('@use @r/skills/s@v1.0.0');

    clearOutput();
    await lockCommand({}).catch(() => undefined);

    expect(printed()).toContain('has the path of the generated SKILL.md');
    expect(printed()).toMatch(/skills\/s\.prs:7\b/);
    expect(existsSync('promptscript.lock')).toBe(false);
  });

  it('should come from the registry only with the hash of the lockfile', async () => {
    served = await createRepository('prs-copied-refs-git-');
    await publish(
      served,
      {
        'skills/s.prs': skill('s', './own.md'),
        'skills/own.md': 'own',
        'more/t.prs': skill('t', 'refs/more.md'),
        'more/refs/more.md': 'more',
      },
      'v1.0.0'
    );
    await writeFile(
      'home/.gitconfig',
      `[url "file://${served}/"]\n  insteadOf = https://git.test/\n`
    );
    await configure('none', "registries:\n  '@r': https://git.test/org/repo\n");
    await writeEntry('@use @r/skills/s@v1.0.0\n@use @r/more/t@v1.0.0');

    await lock();
    await compile();

    expect(await readFile(join(CLAUDE, 'own.md'), 'utf-8')).toBe('own');
    expect(await readFile('.claude/skills/t/refs/more.md', 'utf-8')).toBe('more');
    const { references = {} } = await readLockfile();
    expect(Object.keys(references).map((key) => key.split('\0')[1])).toEqual([
      'more/refs/more.md',
      'skills/own.md',
    ]);

    const lockfile = await readFile('promptscript.lock', 'utf-8');
    const hash = Object.values(references)[0]!.hash;
    await writeFile('promptscript.lock', lockfile.replaceAll(hash, `${hash.slice(0, -4)}AAA=`));
    await rm('.claude', { recursive: true });
    clearOutput();
    await compileCommand({ force: true }).catch(() => undefined);

    expect(printed()).toContain('Reference file hash mismatch: more/refs/more.md');
    expect(existsSync(CLAUDE)).toBe(false);
  });
});
