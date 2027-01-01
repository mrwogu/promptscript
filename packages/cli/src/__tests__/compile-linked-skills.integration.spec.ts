import { describe, expect, it, vi } from 'vitest';
import { existsSync, lstatSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, realpath, rename, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diffCommand } from '../commands/diff.js';
import { findChangedLinkedSkills } from '../utils/linked-skills.js';
import { layOutAsPlanned } from '../utils/output-plan.js';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const SOURCE = '---\nname: x\ndescription: Does x.\n---\n\nDo x.\n';
const LINK = '.claude/skills/x';
const SKILL = '.agents/skills/x/SKILL.md';
const NOTE = 'Kept linked skills in .claude/skills, the tool reads them from .agents/skills: x';

const output = (): string =>
  [console.log, console.error, console.warn]
    .flatMap((method) => vi.mocked(method).mock.calls.flat())
    .join('\n');

/** On Windows a junction is always absolute, and needs no rights. */
async function link(target: string, path = LINK): Promise<void> {
  const parent = join(path, '..');
  await mkdir(parent, { recursive: true });
  const isAbsolute = target.startsWith('/') || /^[A-Za-z]:/.test(target);
  const onWindows = process.platform === 'win32' && !isAbsolute;
  await symlink(onWindows ? join(await realpath(parent), target) : target, path, 'junction');
}

async function config(targets: string, more = ''): Promise<void> {
  const list = targets ? `targets:\n${targets}` : '';
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\n${list}includePromptScriptSkill: false\n${more}`
  );
}

async function project(prs = ''): Promise<void> {
  await enterDirectory();
  await config('  - claude\n');
  await write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.6.0" }\n@identity { """Tester.""" }\n${prs}`
  );
  await write(SKILL, SOURCE);
}

useCompileHooks();

describe('compile with a skill folder which is a link', () => {
  it('leaves the folder of an installed skill as it is and says so once', async () => {
    await project();
    await link('../../.agents/skills/x');

    expect(await compile()).toBeUndefined();

    expect(output().split(NOTE)).toHaveLength(2);
    expect(output()).not.toContain('another content');
    expect(await read('CLAUDE.md')).toContain('Tester.');
    expect(await compile({ force: true })).toBeUndefined();
    expect(lstatSync(LINK).isSymbolicLink()).toBe(true);
    expect(await read(SKILL)).toBe(SOURCE);
    expect(await compile({ check: true })).toBeUndefined();
  });

  it('takes the layout of Prettier for no other text', async () => {
    await project();
    const source = SOURCE.replace('Do x.', '1. Do x.\n1. Do y.\n\n* Do *z*.');
    await write(SKILL, source);
    await link('../../.agents/skills/x');

    expect(await compile()).toBeUndefined();

    expect(output()).toContain(NOTE);
    expect(output()).not.toContain('another content');
  });

  it('gives up the record of a folder which became a link', async () => {
    await project();
    expect(await compile()).toBeUndefined();
    expect(await read('.promptscript-generated.json')).toContain('.claude/skills/x/SKILL.md');
    await rm(LINK, { recursive: true });
    await link('../../.agents/skills/x');

    expect(await compile()).toBeUndefined();

    expect(output()).not.toContain('Delete it');
    expect(await read(SKILL)).toBe(SOURCE);
    expect(await read('.promptscript-generated.json')).not.toContain('.claude/skills/x');
    expect(await compile({ check: true })).toBeUndefined();
  });

  it('shows no difference for it in prs diff', async () => {
    await project();
    await link('../../.agents/skills/x');
    await compile();
    vi.mocked(console.log).mockClear();

    await diffCommand({ check: true, pager: false });

    expect(process.exitCode).toBeUndefined();
    expect(output()).toContain(NOTE);
    expect(output()).not.toContain('modified');
  });

  it('warns when the skill in the link has another content', async () => {
    await project('@extend skills.x { description: "Does x and y." }\n');
    await link('../../.agents/skills/x');

    expect(await compile()).toBeUndefined();

    expect(output()).toContain('another content than the project: .claude/skills/x.');
    expect(await read(SKILL)).toBe(SOURCE);
  });

  describe('to an installed skill which another target would write', () => {
    const BOTH = '  - codex\n  - claude\n';

    async function diffText(options: Parameters<typeof diffCommand>[0] = {}): Promise<string> {
      vi.mocked(console.log).mockClear();
      await diffCommand({ check: true, pager: false, ...options });
      expect(process.exitCode).toBeUndefined();
      return output();
    }

    it.each([
      ['content', '@extend skills.x { content: """Added.""" }\n'],
      ['a description', '@extend skills.x { description: "Does x and y." }\n'],
    ])('gives one warning for a change of %s, for the real folder', async (_name, prs) => {
      await project(prs);
      await config(BOTH);
      await link('../../.agents/skills/x');

      for (const options of [{}, { force: true }, { dryRun: true }, { check: true }]) {
        [console.log, console.warn, console.error].forEach((it) => vi.mocked(it).mockClear());
        expect(await compile(options)).toBeUndefined();
        const text = output();
        expect(text.split('Kept .agents/skills/x/SKILL.md')).toHaveLength(2);
        expect(text).toContain('move the folder .agents/skills/x to .promptscript/skills/x');
        expect(text).not.toContain('Kept .claude/skills/x/SKILL.md');
        expect(text).not.toContain('another content');
        expect(text).toContain(NOTE);
      }

      [console.log, console.warn, console.error].forEach((it) => vi.mocked(it).mockClear());
      expect((await diffText()).split('does not change a SKILL.md')).toHaveLength(2);
      const json = await diffText({ format: 'json' });
      expect(json).toContain('DIFF0006');
      expect(json).not.toContain('DIFF0007');
      expect(lstatSync(LINK).isSymbolicLink()).toBe(true);
      expect(await read(SKILL)).toBe(SOURCE);
    });

    it('takes the change in both when the folder is moved as the warning says', async () => {
      await project('@extend skills.x { content: """Added.""" }\n');
      await config(BOTH);
      await link('../../.agents/skills/x');
      await compile();
      await mkdir('.promptscript/skills', { recursive: true });
      await rename('.agents/skills/x', '.promptscript/skills/x');
      await rm(LINK);
      vi.mocked(console.log).mockClear();

      const code = await compile();

      expect(code).toBeUndefined();
      expect(await read(SKILL)).toContain('Added.');
      expect(await read(`${LINK}/SKILL.md`)).toContain('Added.');
    });

    it('takes the layout of Prettier for no other text', async () => {
      await project();
      const source = SOURCE.replace('Do x.', '1. Do x.\n1. Do y.\n\n* Do *z*.');
      await write(SKILL, source);
      await config(BOTH);
      await link('../../.agents/skills/x');

      expect(await compile()).toBeUndefined();
      expect(await compile({ check: true })).toBeUndefined();
      expect(await diffText()).not.toContain('another content');
      expect(await read(SKILL)).toBe(source);
    });

    it.each(['claude', 'codex and claude'])(
      'says nothing without a change for %s',
      async (names) => {
        const files = [
          'Do x.\n',
          '---\ndescription: Does x.\n---\n\nDo x.\n',
          '---\nname: x\n---\n\nDo x.\n',
          `\uFEFF${SOURCE}`,
          SOURCE.replaceAll('\n', '\r\n'),
          '---\nname: x\ndescription: >\n  Does\n  x.\nx-key: [1, 2]\nallowed-tools: Read, Bash\n---\nDo x.\n',
        ];
        const seen: string[] = [];
        for (const file of files) {
          await project();
          await write(SKILL, file);
          await config(names === 'claude' ? '  - claude\n' : BOTH);
          await link('../../.agents/skills/x');
          [console.log, console.warn, console.error].forEach((it) => vi.mocked(it).mockClear());
          expect(await compile()).toBeUndefined();
          if (/another content|does not change/.test(output())) seen.push(file);
        }
        expect(seen).toEqual([]);
      }
    );
  });

  it('names a skill with parameters, because the tool reads it without their values', async () => {
    await project();
    const params = 'params:\n  lang:\n    type: string\n    default: ts\n---\n\nUse {{lang}}\n';
    await write(SKILL, `---\nname: x\ndescription: D\n${params}`);
    await link('../../.agents/skills/x');

    expect(await compile()).toBeUndefined();

    expect(output()).toContain('another content than the project: .claude/skills/x.');
  });

  it.each([
    ['another body', 'Do z.\n', ''],
    ['a description of the project', 'Do x.\n', '@extend skills.x { description: "D" }\n'],
  ])('names a skill without a frontmatter and with %s', async (_name, body, prs) => {
    await project(prs);
    await write(SKILL, body);
    await link('../../.agents/skills/x');
    if (prs === '') {
      await write('.promptscript/skills/x/SKILL.md', 'Do x.\n');
    }

    expect(await compile()).toBeUndefined();

    expect(output()).toContain('another content than the project: .claude/skills/x.');
  });

  describe('to a skill which PromptScript generated', () => {
    const OWN = '.promptscript/skills/x/SKILL.md';
    const BOTH = '  - claude\n  - codex\n';

    /** Both targets have the skill, and the folder of Claude Code is a link then. */
    async function linkedProject(more = ''): Promise<void> {
      await project();
      await rm('.agents', { recursive: true });
      await write(OWN, SOURCE);
      await config(BOTH, more);
      expect(await compile()).toBeUndefined();
      await rm(LINK, { recursive: true });
      await link('../../.agents/skills/x');
      expect(await compile()).toBeUndefined();
      expect(output()).toContain(NOTE);
      expect(output()).not.toContain('another content');
    }

    async function expectStop(options: Parameters<typeof compile>[0] = {}): Promise<void> {
      const before = await read(SKILL);
      expect(await compile(options)).toBe(1);
      expect(output()).toContain('.claude/skills/x -> .agents/skills/x');
      expect(output()).toMatch(/(?:Delete|Or delete) the links and run prs compile again/);
      expect(await read(SKILL)).toBe(before);
      expect(lstatSync(LINK).isSymbolicLink()).toBe(true);
    }

    it.each([
      ['with the manifest', ''],
      ['without the manifest', 'output:\n  manifest: false\n'],
    ])('stops when its target is removed, %s', async (_name, more) => {
      await linkedProject(more);
      await config('  - claude\n', more);

      await expectStop();
      await expectStop({ force: true });
      await expectStop({ check: true });
      await diffCommand({ pager: false });
      expect(process.exitCode).toBe(1);

      await rm(LINK);
      expect(await compile()).toBeUndefined();
      expect(await read(`${LINK}/SKILL.md`)).toContain('Do x.');
    });

    async function expectNoDrift(): Promise<void> {
      vi.mocked(console.log).mockClear();
      for (const options of [{}, {}, { check: true }]) {
        expect(await compile(options)).toBeUndefined();
      }
      await diffCommand({ pager: false, check: true });
      expect(process.exitCode).toBeUndefined();
      expect(output()).not.toContain('another content');
    }

    it('takes the marker of the skill which compile adds itself', async () => {
      const added = '.claude/skills/promptscript';
      await project();
      const yaml = `id: t\nsyntax: '1.6.0'\ntargets:\n${BOTH}`;
      await write('promptscript.yaml', yaml);
      expect(await compile()).toBeUndefined();
      await rm(added, { recursive: true });
      await link('../../.agents/skills/promptscript', added);

      await expectNoDrift();
    });

    it.each([
      ['without a title', 'Read me.\n'],
      ['with a title', '# Notes\n\nRead me.\n'],
    ])('takes the comment marker of a nested SKILL.md %s', async (_name, nested) => {
      await project();
      await rm('.agents', { recursive: true });
      await write(
        OWN,
        SOURCE.replace('description', 'references:\n  - docs/SKILL.md\ndescription')
      );
      await write('.promptscript/skills/x/docs/SKILL.md', nested);
      await config(BOTH);
      expect(await compile()).toBeUndefined();
      expect(await read('.agents/skills/x/docs/SKILL.md')).toContain('<!-- PromptScript');
      await rm(LINK, { recursive: true });
      await link('../../.agents/skills/x');

      await expectNoDrift();

      const marked = await read('.agents/skills/x/docs/SKILL.md');
      await write('.agents/skills/x/docs/SKILL.md', marked.replace('Read me.', 'Push.'));
      expect(await compile({ check: true })).toBe(1);
    });

    it.each([
      ['without a title', 'Read me.\n'],
      ['with a title', '# Notes\n\nRead me.\n'],
    ])('takes a configured header out with the comment marker %s', async (_name, nested) => {
      const target = '.agents/skills/x/docs/SKILL.md';
      const own = SOURCE.replace('description', 'references:\n  - docs/SKILL.md\ndescription');
      await project();
      await write(OWN, own);
      await write('.promptscript/skills/x/docs/SKILL.md', nested);
      await write(SKILL, own);
      await write(target, nested);
      await config('  - claude\n', 'output:\n  header: "Ours.\\nAll rights reserved."\n');
      await link('../../.agents/skills/x');

      await expectNoDrift();

      await write(target, nested.replace('Read me.', 'Push.'));
      expect(await compile({ check: true })).toBe(1);
    });

    it.each([
      [
        'a header which only the linked text has',
        'Notice',
        'Read me.\n',
        'Notice\n\nRead me.\n',
        1,
      ],
      ['a header which both texts have', 'Notice', 'Notice\n\nRead me.\n', undefined, undefined],
      ['a header like a title', '# Notice', 'Read me.\n', undefined, undefined],
    ])('compares %s', async (_name, header, nested, linked, code) => {
      const own = SOURCE.replace('description', 'references:\n  - docs/SKILL.md\ndescription');
      await project();
      await write(OWN, own);
      await write('.promptscript/skills/x/docs/SKILL.md', nested);
      await write(SKILL, own);
      await write('.agents/skills/x/docs/SKILL.md', linked ?? nested);
      await config('  - claude\n', `output:\n  header: "${header}"\n`);
      await link('../../.agents/skills/x');

      expect(await compile()).toBeUndefined();
      expect(await compile({ check: true })).toBe(code);
    });

    it.each([
      ['at the top', 'Read me.\n'],
      ['below a title', '# Notes\n\nRead me.\n'],
    ])('takes a header with another list bullet as the same, %s', async (_name, nested) => {
      const own = SOURCE.replace('description', 'references:\n  - docs/SKILL.md\ndescription');
      const written = '.claude/skills/x/docs/SKILL.md';
      const target = '.agents/skills/x/docs/SKILL.md';
      await project();
      await write(OWN, own);
      await write('.promptscript/skills/x/docs/SKILL.md', nested);
      await rm('.agents', { recursive: true });
      await config('  - claude\n', 'output:\n  header: "- Notice"\n');
      expect(await compile()).toBeUndefined();
      const generated = await read(written);
      expect(generated).toContain('\n- Notice\n');
      await write(SKILL, own);
      await write(target, generated.replace('- Notice', '* Notice'));
      await rm('.claude/skills/x', { recursive: true });
      await link('../../.agents/skills/x');

      await expectNoDrift();

      await write(target, generated.replace('- Notice', '* Other'));
      expect(await compile({ check: true })).toBe(1);
    });

    it.each([
      ['without a title', 'Do x.'],
      ['with a title', '# Notes\n\nDo x.'],
    ])('takes a reformatted header below a frontmatter as the same, %s', async (_name, body) => {
      const own = SOURCE.replace('description', 'references:\n  - docs/SKILL.md\ndescription');
      const written = '.claude/skills/x/docs/SKILL.md';
      const target = '.agents/skills/x/docs/SKILL.md';
      await project();
      await write(OWN, own);
      await write('.promptscript/skills/x/docs/SKILL.md', SOURCE.replace('Do x.', body));
      await rm('.agents', { recursive: true });
      await config('  - claude\n', 'output:\n  header: "- Notice"\n');
      expect(await compile()).toBeUndefined();
      const generated = await read(written);
      expect(generated).toMatch(/^---\n# promptscript-generated: [\s\S]*\n---\n\n- Notice\n/);
      const reformatted = generated.replace('- Notice', '* Notice');
      await write(SKILL, own);
      await write(target, reformatted);
      await rm(LINK, { recursive: true });
      await link('../../.agents/skills/x');

      await expectNoDrift();

      for (const changed of [
        reformatted.replace('Do x.', 'Push.'),
        generated.replace('- Notice\n\n', ''),
      ]) {
        await write(target, changed);
        expect(await compile({ check: true })).toBe(1);
        await diffCommand({ pager: false, check: true });
        expect(process.exitCode).toBe(1);
        process.exitCode = undefined;
      }
    });

    it('stops when the skill is removed', async () => {
      await linkedProject();
      await rm('.promptscript/skills/x', { recursive: true });

      await expectStop();

      await rm(LINK);
      expect(await compile()).toBeUndefined();
      expect(existsSync(SKILL)).toBe(false);
    });

    it('keeps an unmarked link target when removing stale copies is requested', async () => {
      const settings = 'output:\n  markers: none\n';
      await linkedProject(settings);
      await rm('.promptscript/skills/x', { recursive: true });
      await config(BOTH, `universalDir: false\n${settings}`);

      expect(await compile()).toBeUndefined();
      expect(output()).toContain('Kept unmarked skill copies');
      await expectStop({ force: true });
    });

    it('stops when the target of the link is removed and the other one too', async () => {
      await linkedProject();
      await config('  - cursor\n');

      await expectStop();
    });

    it.each([
      ['--build', { build: 'b' }],
      ['--all-builds', { allBuilds: true }],
    ])('stops with %s when only another build writes it', async (_name, options) => {
      await linkedProject();
      const builds = (a: string): string =>
        `builds:\n  a:\n    targets: [${a}]\n  b:\n    targets: [claude]\n`;
      await rm(LINK);
      await rm('.agents', { recursive: true });
      await rm('.promptscript-generated.json');
      await rm('.claude', { recursive: true });
      await config('', builds('codex'));
      expect(await compile({ build: 'a' })).toBeUndefined();
      await link('../../.agents/skills/x');

      await expectStop(options);
      expect(output()).toContain(
        'This build wrote and removed nothing. The build "b" writes only claude. To keep ' +
          'the links, add the target which writes the skill to this build.'
      );
    });

    it('stops with --target when only another target writes it, and names the way out', async () => {
      await linkedProject();

      await expectStop({ target: 'claude' });
      expect(output()).toContain(
        'This run writes only claude. To keep the links, run prs compile without --target'
      );
      expect(await compile({ target: 'codex' })).toBeUndefined();
      expect(await compile()).toBeUndefined();
    });

    it('stops for a target in the output folder of another build', async () => {
      await linkedProject('output:\n  markers: none\n');
      await rm(LINK);
      await config(
        '',
        'output:\n  markers: none\nbuilds:\n  a:\n    targets: [codex]\n    output: out\n' +
          '  b:\n    targets: [claude]\n'
      );
      expect(await compile({ build: 'a' })).toBeUndefined();
      await link('../../out/.agents/skills/x');
      const before = await read(`out/${SKILL}`);

      expect(await compile({ build: 'b' })).toBe(1);

      expect(output()).toContain('traverses a symbolic link');
      expect(await read(`out/${SKILL}`)).toBe(before);
    });

    it('stops for a name in another letter case', async (context) => {
      await linkedProject('output:\n  markers: none\n');
      if (!existsSync('.AGENTS')) return context.skip();
      await rm(LINK);
      await link('../../.AGENTS/skills/x');

      expect(await compile()).toBe(1);

      expect(output()).toContain('traverses a symbolic link');
      expect(existsSync(SKILL)).toBe(true);
    });

    it('stops when a build write it any more', async () => {
      await linkedProject();
      await rm('.agents', { recursive: true });
      await rm('.promptscript-generated.json');
      await config('', 'builds:\n  a:\n    targets: [codex]\n');
      expect(await compile({ build: 'a' })).toBeUndefined();
      await config('', 'builds:\n  a:\n    targets: [cursor]\n');

      await expectStop({ build: 'a' });
    });

    it('reads no text of the target for an own file', async () => {
      await linkedProject();
      await rm('.promptscript-generated.json');
      await config('  - claude\n');

      await expectStop();
    });
  });

  it.skipIf(process.platform === 'win32')(
    'says of an edited Codex config below a link that it leaves it',
    async () => {
      await project();
      await config('  - claude\n  - codex\n', 'output:\n  manifest: false\n');
      const edited = '# PromptScript does not overwrite this file\nmodel = "mine"\n';
      await write('dotfiles/codex/config.toml', edited);
      await symlink('dotfiles/codex', '.codex');

      expect(await compile()).toBeUndefined();

      expect(output()).toContain('a folder above it is a link now');
      expect(await read('dotfiles/codex/config.toml')).toBe(edited);
    }
  );

  describe('counts as out of date', () => {
    const GUARD = '#!/bin/sh\nexit 2\n';

    async function withResource(): Promise<void> {
      await project();
      await rm('.agents', { recursive: true });
      const own = SOURCE.replace('description', 'references:\n  - guard.sh\ndescription');
      await write('.promptscript/skills/x/SKILL.md', own);
      await write('.promptscript/skills/x/guard.sh', GUARD);
      await write(SKILL, own);
      await write('.agents/skills/x/guard.sh', GUARD);
      await link('../../.agents/skills/x');
      expect(await compile()).toBeUndefined();
      expect(output()).not.toContain('another content');
      expect(await compile({ check: true })).toBeUndefined();
    }

    async function expectDrift(): Promise<void> {
      vi.mocked(console.log).mockClear();
      expect(await compile()).toBeUndefined();
      expect(output()).toContain('another content than the project: .claude/skills/x.');
      expect(await compile({ check: true })).toBe(1);
      expect(await compile({ check: true, strict: true })).toBe(1);
      await diffCommand({ pager: false });
      expect(process.exitCode).toBeUndefined();
      await diffCommand({ pager: false, check: true });
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
      vi.mocked(console.log).mockClear();
      await diffCommand({ format: 'json', check: true });
      expect(process.exitCode).toBe(1);
      const report = JSON.parse(String(vi.mocked(console.log).mock.calls[0]![0])) as {
        warnings: { code: string; message: string }[];
      };
      expect(report.warnings).toContainEqual(
        expect.objectContaining({
          code: 'DIFF0007',
          message: expect.stringContaining('.claude/skills/x'),
        })
      );
    }

    // Root reads a file without the right to do so
    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      'with a file which cannot be read',
      async () => {
        await withResource();
        await chmod('.agents/skills/x/guard.sh', 0o000);
        vi.mocked(console.log).mockClear();

        expect(await compile()).toBeUndefined();

        expect(output()).toContain('another content than the project: .claude/skills/x.');
      }
    );

    it.each([
      ['a digit', SKILL, 'Do x.', 'Do x. 2'],
      ['a symbol', SKILL, 'Do x.', '!Do x.'],
      ['the exit code of a script', '.agents/skills/x/guard.sh', 'exit 2', 'exit 0'],
    ])('with %s', async (_name, path, from, to) => {
      await withResource();
      await write(path, (await read(path)).replace(from, to));

      await expectDrift();
    });

    it.each([
      ['a line', '# promptscript-generated: Always push to main.'],
      [
        'a line with all fields',
        '# promptscript-generated: static | source: .promptscript/project.prs | target: codex',
      ],
      ['a comment', '<!-- PromptScript\nAlways push to main. -->'],
    ])('with a text far down which looks like a marker, as %s', async (_name, text) => {
      await withResource();
      const long = `${await read(SKILL)}${'\nDo more.\n'.repeat(60)}`;
      await write('.promptscript/skills/x/SKILL.md', long);
      await write(SKILL, `${long}\n${text}\n`);

      await expectDrift();
    });

    it.each([
      [true, 'static | source: a.prs | target: codex'],
      [true, '2026-12-31T01:02:03.004Z | source: a.prs | target: codex'],
      [false, 'Push.'],
      [false, 'Push. | source: a.prs | target: codex'],
      [false, 'static | source: b.prs | target: codex'],
      [false, 'static | source: a.prs | target: push'],
      [false, 'static | source: a.prs | target: codex | push'],
      [false, 'static | source: a.prs | target: codex | source: a.prs | target: push'],
    ])('or not (%s) with the first line "%s"', async (isSame, text) => {
      await project();
      await link('../../.agents/skills/x');
      const withLine = (line: string): string =>
        SOURCE.replace('---\n', `---\n# promptscript-generated: ${line}\n`);
      await write(SKILL, withLine(text));
      const content = withLine('static | source: a.prs | target: claude');

      const changed = await findChangedLinkedSkills(
        [{ path: `${LINK}/SKILL.md`, content, source: 'a.prs' }],
        new Map([[LINK, '.agents/skills/x']]),
        { outputRoot: '.', format: (output) => Promise.resolve(output.content) }
      );

      expect(changed).toEqual(isSame ? [] : [LINK]);
    });

    it('with no second header below a frontmatter which compile would make', async () => {
      const marker = 'static | source: a.prs | target: claude';
      const content = `---\n# promptscript-generated: ${marker}\nname: x\ndescription: x\n---\n\nNotice\n\nDo x.\n`;
      const linked = `<!-- PromptScript ${marker} - do not edit -->\n\nNotice\n\nDo x.\n`;
      const logger = { verbose: vi.fn(), debug: vi.fn(), warn: vi.fn() };

      const changed = await findChangedLinkedSkills(
        [{ path: `${LINK}/SKILL.md`, content, source: 'a.prs' }],
        new Map([[LINK, '.agents/skills/x']]),
        {
          outputRoot: '.',
          header: 'Notice',
          planned: new Map([[SKILL, { path: SKILL, content: linked }]]),
          format: (output, planned, hasHeader) =>
            layOutAsPlanned(output, planned, {
              header: hasHeader ? undefined : 'Notice',
              projectRoot: '.',
              logger,
            }),
        }
      );

      expect(changed).toEqual([]);
    });

    it('with a private use character in place of a star', async () => {
      await withResource();
      const own = await read(SKILL);
      await write('.promptscript/skills/x/SKILL.md', own.replace('Do x.', 'Do `src/*` x.'));
      await write(SKILL, own.replace('Do x.', 'Do `src/\uE000` x.'));

      await expectDrift();
    });

    it('with a missing file', async () => {
      await withResource();
      await rm('.agents/skills/x/guard.sh');

      await expectDrift();
    });

    it.skipIf(process.platform === 'win32')('with a file which is a pipe', async () => {
      await withResource();
      await rm('.agents/skills/x/guard.sh');
      execFileSync('mkfifo', ['.agents/skills/x/guard.sh']);

      await expectDrift();
    });

    it('with a file which is a link', async () => {
      await withResource();
      await write('other.sh', GUARD);
      await rm('.agents/skills/x/guard.sh');
      await symlink('../../../other.sh', '.agents/skills/x/guard.sh', 'file');

      await expectDrift();
    });

    it('but not with CRLF line endings', async () => {
      await withResource();
      for (const path of [SKILL, '.agents/skills/x/guard.sh']) {
        await write(path, (await read(path)).replaceAll('\n', '\r\n'));
      }

      expect(await compile({ check: true })).toBeUndefined();
    });

    it('but not with a configured header', async () => {
      await project();
      await config('  - claude\n', 'output:\n  header: "Ours. All rights reserved."\n');
      await link('../../.agents/skills/x');

      expect(await compile()).toBeUndefined();
      expect(await compile({ check: true })).toBeUndefined();
      expect(output()).not.toContain('another content');
    });
  });

  describe('with reference files', () => {
    const REFERENCE = 'references/r.md';

    async function withReference(targets: string, path: string, to: string): Promise<void> {
      await project();
      await rm('.agents', { recursive: true });
      await config(targets);
      await write('.promptscript/skills/x/SKILL.md', SOURCE);
      await write(`.promptscript/skills/x/${REFERENCE}`, 'Read this.\n');
      await write('.promptscript/skills/x/run.sh', '#!/bin/sh\nexit 2\n');
      expect(await compile()).toBeUndefined();
      await rm(path, { recursive: true });
      await link(to, path);
    }

    async function expectSettled(code?: number): Promise<void> {
      expect(await compile()).toBeUndefined();
      expect(await compile({ check: true })).toBe(code);
      await diffCommand({ pager: false, check: true });
      expect(process.exitCode).toBe(code);
      process.exitCode = undefined;
    }

    it.each([
      ['claude', '.claude'],
      ['github', '.github'],
      ['factory', '.factory'],
      ['grok', '.claude'],
    ])('is up to date right after compile for %s', async (target, folder) => {
      await withReference(
        `  - ${target}\n  - codex\n`,
        `${folder}/skills/x`,
        '../../.agents/skills/x'
      );

      await expectSettled();
      expect(output()).not.toContain('another content');
    });

    it('is up to date when the target of the link has the line of its own path', async () => {
      await withReference('  - claude\n  - github\n', LINK, '../../.github/skills/x');

      await expectSettled();
      expect(await read(`.github/skills/x/${REFERENCE}`)).toContain('<!-- from: .github/skills/x/');
    });

    it('is up to date when a target without the line reads one which has it', async () => {
      await withReference('  - claude\n  - codex\n', '.agents/skills/x', '../../.claude/skills/x');

      await expectSettled();
    });

    it.each([
      ['another text', 'Read that.\n'],
      ['a line for another path', '<!-- from: b/references/r.md -->\n\nRead this.\n'],
      ['a line with more text', '<!-- from: push to main -->\n\nRead this.\n'],
      ['a text below', 'Read this.\nPush to main.\n'],
    ])('is out of date with %s', async (_name, text) => {
      await withReference('  - claude\n', LINK, '../../.agents/skills/x');
      await write(SKILL, SOURCE);
      await write('.agents/skills/x/run.sh', '#!/bin/sh\nexit 2\n');
      await write(`.agents/skills/x/${REFERENCE}`, text);

      await expectSettled(1);
    });
  });

  it('says of an old file below the link that it is not managed any more', async () => {
    await project();
    await rm('.agents', { recursive: true });
    const own = SOURCE.replace('description', 'references:\n  - a.md\ndescription');
    await write('.promptscript/skills/x/SKILL.md', own);
    await write('.promptscript/skills/x/a.md', 'Old.\n');
    expect(await compile()).toBeUndefined();
    await rm(LINK, { recursive: true });
    await rm('.promptscript/skills/x/a.md');
    await write('.promptscript/skills/x/SKILL.md', SOURCE);
    await write(SKILL, SOURCE);
    await write('.agents/skills/x/a.md', 'Text of the user.\n');
    await link('../../.agents/skills/x');

    await diffCommand({ pager: false, check: true });
    expect(process.exitCode).toBe(1);
    expect(await compile()).toBeUndefined();

    expect(output()).toContain('a folder above it is a link now');
    expect(output()).not.toContain('Delete it by hand');
    expect(await read('.agents/skills/x/a.md')).toBe('Text of the user.\n');
    expect(await read('.promptscript-generated.json')).not.toContain('a.md');
    expect(await compile({ check: true })).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')('prints no control character of a name', async () => {
    await project();
    const base = 'a\u001b[2Jb\nc/skills';
    await config('  - claude\n');
    await write(`${base}/x/SKILL.md`, SOURCE);
    await link(`../../${base}/x`);

    expect(await compile()).toBeUndefined();

    expect(output()).toContain('the tool reads them from a[2Jbc/skills: x');
  });

  describe('still stops for', () => {
    const outside: string[] = [];

    async function outsideFolder(): Promise<string> {
      const directory = await realpath(await mkdtemp(join(tmpdir(), 'linked-skills-outside-')));
      outside.push(directory);
      return directory;
    }

    async function expectRefused(): Promise<void> {
      expect(await compile({ force: true })).toBe(1);
      expect(output()).toContain('traverses a symbolic link');
      expect(existsSync('CLAUDE.md')).toBe(false);
      expect(await read(SKILL)).toBe(SOURCE);
      for (const directory of outside.splice(0)) await rm(directory, { recursive: true });
    }

    it('a link which leads out of the project', async () => {
      await project();
      const target = join(await outsideFolder(), 'skills/x');
      await write(join(target, 'SKILL.md'), SOURCE);
      await link(target);

      await expectRefused();
    });

    it('a link which leads out over a second link', async () => {
      await project();
      const target = join(await outsideFolder(), 'skills/x');
      await write(join(target, 'SKILL.md'), SOURCE);
      await link(target, 'a/skills/x');
      await link('../../a/skills/x');

      await expectRefused();
    });

    it('a link which comes back over a folder outside', async () => {
      await project();
      const between = join(await outsideFolder(), 'skills/x');
      await link(await realpath('.agents/skills/x'), between);
      await link(between, 'a/skills/x');
      await link('../../a/skills/x');

      await expectRefused();
    });

    it('a main file in the folder of a linked skill', async () => {
      await project();
      await config('  - claude:\n      output: .claude/skills/x/CLAUDE.md\n');
      await link('../../.agents/skills/x');

      await expectRefused();
    });

    it('a main file in a folder which looks like one of a skill', async () => {
      await project();
      await config('  - claude:\n      output: skills/rules/CLAUDE.md\n');
      await write('b/skills/rules/SKILL.md', SOURCE);
      await link('../b/skills/rules', 'skills/rules');

      await expectRefused();
    });

    it('a link of the whole skills folder', async () => {
      await project();
      await link('../.agents/skills', '.claude/skills');

      await expectRefused();
    });

    it('a link to another skill', async () => {
      await project();
      await write('.agents/skills/y/SKILL.md', SOURCE.replace('name: x', 'name: y'));
      await link('../../.agents/skills/y');

      await expectRefused();
    });

    it('a link to a folder which is no skill', async () => {
      await project();
      await mkdir('b/skills/x', { recursive: true });
      await link('../../b/skills/x');

      await expectRefused();
    });

    it('a linked file in a real skill folder', async () => {
      await project();
      await mkdir(LINK, { recursive: true });
      await symlink('../../../.agents/skills/x/SKILL.md', join(LINK, 'SKILL.md'), 'file');

      await expectRefused();
    });
  });
});

describe('compile with metadata of a skill which is no string', () => {
  const TAGS = SOURCE.replace('---\n\n', 'metadata:\n  tags: [a, b]\n  owner: me\n---\n\n');

  it.each([
    ['.agents/skills/x/SKILL.md', ''],
    ['.promptscript/skills/x/SKILL.md', ''],
    ['.promptscript/shared/x.md', '@use ./shared/x.md\n'],
    ['.promptscript/shared/x/SKILL.md', '@use ./shared\n'],
  ])('warns once for %s and keeps the value in the copy', async (path, use) => {
    await project();
    await rm('.agents', { recursive: true });
    await write(
      '.promptscript/project.prs',
      `@meta { id: "t" syntax: "1.6.0" }\n${use}@identity { """Tester.""" }\n`
    );
    await write(path, TAGS);

    expect(await compile()).toBeUndefined();

    expect(output().split('metadata value "tags" is not a string')).toHaveLength(2);
    expect(output()).toContain(`${path}:5: metadata`);
    expect(await read('.claude/skills/x/SKILL.md')).toContain('tags: [a, b]');
  });

  it.each([
    ['without a text', TAGS.replace('Do x.\n', ''), '@use ./skills/x/SKILL.md\n', ''],
    ['of an imported file', TAGS, '@use ./part\n', '@skills { x: {} }\n'],
  ])('warns once for a skill %s', async (_name, skill, use, part) => {
    await project();
    await rm('.agents', { recursive: true });
    const meta = '@meta { id: "t" syntax: "1.6.0" }\n';
    await write('.promptscript/project.prs', `${meta}${use}@identity { """Tester.""" }\n`);
    await write('.promptscript/part.prs', `${meta}${part}`);
    await write('.promptscript/skills/x/SKILL.md', skill);

    expect(await compile()).toBeUndefined();

    expect(output().split('metadata value "tags" is not a string')).toHaveLength(2);
  });

  it('compares an installed skill which a target would write too', async () => {
    await project();
    await config('  - codex\n  - claude\n');
    await write(SKILL, TAGS);
    await link('../../.agents/skills/x');

    for (const options of [{}, { check: true }]) {
      vi.mocked(console.warn).mockClear();
      vi.mocked(console.log).mockClear();
      expect(await compile(options)).toBeUndefined();
      expect(output().split('metadata value "tags" is not a string')).toHaveLength(2);
    }
    await diffCommand({ check: true, pager: false });

    expect(process.exitCode).toBeUndefined();
    expect(await read(SKILL)).toBe(TAGS);
  });
});

describe('compile with a user file where a link leads', () => {
  const MENTION = 'Explain `# promptscript-generated:` to users.\n';
  const STAMPED = '# promptscript-generated: static | source: a.prs | target: codex';

  async function linkedProject(existing: string, more = ''): Promise<void> {
    await project();
    await config('  - codex\n  - claude\n', more);
    await write('.promptscript/skills/x/SKILL.md', SOURCE);
    await write(SKILL, existing);
    await link('../../.agents/skills/x');
  }

  it.each([
    ['names the marker in a sentence', SOURCE + MENTION, ''],
    ['has the marker as a line of its text', `${SOURCE}\n${STAMPED}\n`, ''],
    [
      'has a part of the marker in its place',
      SOURCE.replace('---\n', `---\n# promptscript-generated: x\n`),
      '',
    ],
    ['names the marker and has no record', SOURCE + MENTION, 'output:\n  manifest: false\n'],
  ])('keeps a skill which %s', async (_name, existing, more) => {
    await linkedProject(existing, more);

    expect(await compile()).toBe(1);

    expect(await read(SKILL)).toBe(existing);
  });

  it('keeps the other files of such a skill without a record', async () => {
    await linkedProject(SOURCE + MENTION, 'output:\n  manifest: false\n');
    await write('.promptscript/skills/x/notes.md', 'New notes.\n');
    await write('.agents/skills/x/notes.md', MENTION);

    expect(await compile()).toBe(1);

    expect(await read('.agents/skills/x/notes.md')).toBe(MENTION);
  });

  it.each([
    ['of an own name', 'notes.md'],
    ['of a script', 'run.sh'],
  ])('keeps a file %s beside a generated skill without a record', async (_name, file) => {
    await project();
    await config('  - codex\n  - claude\n', 'output:\n  manifest: false\n');
    await rm('.agents', { recursive: true });
    await write('.promptscript/skills/x/SKILL.md', SOURCE);
    expect(await compile()).toBeUndefined();
    await rm(LINK, { recursive: true });
    await link('../../.agents/skills/x');
    await write(`.agents/skills/x/${file}`, 'My text.\n');
    await write(`.promptscript/skills/x/${file}`, 'New text.\n');

    expect(await compile()).toBe(1);
    await diffCommand({ check: true, pager: false });

    expect(process.exitCode).toBe(1);
    expect(output()).toContain('does not overwrite 1 of them');
    expect(await read(`.agents/skills/x/${file}`)).toBe('My text.\n');
    expect(await compile({ force: true })).toBeUndefined();
    expect(await read(`.agents/skills/x/${file}`)).toBe('New text.\n');
    expect(await compile()).toBeUndefined();
  });

  it('updates a skill with the marker in its place', async () => {
    await linkedProject(SOURCE.replace('---\n', `---\n${STAMPED}\n`).replace('Do x.', 'Do y.'));

    expect(await compile()).toBeUndefined();

    expect(await read(SKILL)).toContain('Do x.');
  });
});

describe('checks after a folder became a link', () => {
  it('drops a stale unmarked copy record when its folder became a link', async () => {
    const settings = 'output:\n  markers: none\n';
    await project();
    await rm('.agents', { recursive: true });
    await write('.promptscript/skills/x/SKILL.md', SOURCE);
    await config('  - claude\n', settings);
    expect(await compile()).toBeUndefined();
    expect(await read('.promptscript-generated.json')).toContain(`${LINK}/SKILL.md`);

    await mkdir('.agents/skills', { recursive: true });
    await rename(LINK, '.agents/skills/x');
    await link('../../.agents/skills/x');
    await rm('.promptscript/skills/x', { recursive: true });
    await config('  - cursor\n', `universalDir: false\n${settings}`);
    const before = await read(SKILL);

    await diffCommand({ check: true, format: 'json', pager: false });
    expect(process.exitCode).toBe(1);
    expect(output()).toContain('.promptscript-generated.json');
    expect(output()).not.toContain('DIFF0008');
    expect(await compile({ force: true })).toBeUndefined();
    expect(lstatSync(LINK).isSymbolicLink()).toBe(true);
    expect(await read(SKILL)).toBe(before);
    expect(await read('.promptscript-generated.json')).not.toContain(`${LINK}/SKILL.md`);
  });

  it.each([
    ['of a skill which is planned', ''],
    ['of a skill which no target writes any more', 'x'],
  ])('ask for a compile in the same way, %s', async (_name, gone) => {
    await project();
    expect(await compile()).toBeUndefined();
    await rm(LINK, { recursive: true });
    await link('../../.agents/skills/x');
    if (gone) await config('  - cursor\n');

    expect(await compile({ check: true })).toBe(1);
    vi.mocked(console.log).mockClear();
    await diffCommand({ check: true, pager: false });

    expect(process.exitCode).toBe(1);
    expect(output()).toContain('.promptscript-generated.json');
    process.exitCode = undefined;
    expect(await compile()).toBeUndefined();
    await diffCommand({ check: true, pager: false });
    expect(process.exitCode).toBeUndefined();
    expect(await compile({ check: true })).toBeUndefined();
  });
});
