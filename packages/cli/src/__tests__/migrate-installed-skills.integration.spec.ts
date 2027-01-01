import { existsSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { migrateCommand } from '../commands/migrate.js';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const INSTALLED = '---\nname: review\ndescription: Installed\n---\n\nFrom the installer.\n';
const MIGRATED = '---\nname: review\ndescription: Migrated\n---\n\nFrom rulesync.\n';
const MENTION =
  'A file with `<!-- PromptScript` or `# promptscript-generated: true` is generated.\n';
const PROJECT = '@meta { id: "t" syntax: "1.6.0" }\n@identity { """You are a tester.""" }\n';
const FOLDER = '.agents/skills/review';

useCompileHooks();

async function ownProject(targets: string): Promise<void> {
  await write('promptscript.yaml', `id: t\nsyntax: '1.6.0'\ntargets: [${targets}]\n`);
  await write('.promptscript/project.prs', PROJECT);
}

async function migrate(options: Parameters<typeof migrateCommand>[0]): Promise<unknown> {
  process.exitCode = undefined;
  await migrateCommand(options);
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

describe('migrate with an installed skill of the same name', () => {
  beforeEach(async () => {
    await enterDirectory();
    await write('.rulesync/skills/review/SKILL.md', MIGRATED);
    await write('.rulesync/skills/review/more.md', 'More.\n');
    await write(`${FOLDER}/SKILL.md`, INSTALLED);
    await write(`${FOLDER}/own.md`, 'Own.\n');
  });

  const rulesync = (...targets: string[]): Promise<void> =>
    write('rulesync.jsonc', JSON.stringify({ targets, features: ['*'] }));

  async function expectInstalled(): Promise<void> {
    expect(await read(`${FOLDER}/SKILL.md`)).toBe(INSTALLED);
    expect(await read(`${FOLDER}/own.md`)).toBe('Own.\n');
    expect(existsSync(`${FOLDER}/more.md`)).toBe(false);
  }

  it.each([true, false])(
    'replaces the installed one only with --force, own config: %j',
    async (isOwn) => {
      await rulesync('codexcli', 'claudecode');
      if (isOwn) await ownProject('codex, claude');

      expect(await migrate({ static: true })).toBeUndefined();

      expect(await read('.promptscript/skills/review/SKILL.md')).toBe(MIGRATED);
      await expectInstalled();
      expect(await compile()).toBe(1);
      await expectInstalled();
      expect(await compile({ force: true })).toBeUndefined();
      expect(await read(`${FOLDER}/SKILL.md`)).toContain('From rulesync.');
      expect(await read(`${FOLDER}/more.md`)).toBe('More.\n');
      expect(await read(`${FOLDER}/own.md`)).toBe('Own.\n');
      expect(await compile({ check: true })).toBeUndefined();
    }
  );

  it('leaves the installed one alone when no target writes there', async () => {
    await rulesync('claudecode');

    expect(await migrate({ static: true })).toBeUndefined();
    expect(await compile({ force: true })).toBeUndefined();

    expect(await read('.claude/skills/review/SKILL.md')).toContain('From rulesync.');
    await expectInstalled();
    expect(await compile({ check: true })).toBeUndefined();
  });
});

describe('migrate next to a file which only mentions the marker', () => {
  beforeEach(enterDirectory);

  it.each(['static', 'llm'])('does not write over it: %s', async (strategy) => {
    const isStatic = strategy === 'static';
    const path = isStatic
      ? '.promptscript/skills/review/SKILL.md'
      : '.promptscript/migration-prompt.md';
    const own = isStatic ? `${INSTALLED}\n${MENTION}` : `# Mine\n\n${MENTION}`;
    await ownProject('claude');
    await write('CLAUDE.md', '# Project\n\nUse tabs.\n');
    if (isStatic) {
      await write('rulesync.jsonc', '{"targets":["claudecode"],"features":["*"]}');
      await write('.rulesync/skills/review/SKILL.md', MIGRATED);
    }
    await write(path, own);

    expect(await migrate({ [strategy]: true })).toBe(1);

    expect(await read(path)).toBe(own);
    expect(await read('.promptscript/project.prs')).toBe(PROJECT);
  });

  it('imports it as a file of the user', async () => {
    await ownProject('claude');
    await write('CLAUDE.md', `# Rules\n\nUse tabs. ${MENTION}`);

    expect(await migrate({ static: true })).toBeUndefined();

    expect(await compile({ force: true })).toBeUndefined();
    expect(await read('CLAUDE.md')).toContain('Use tabs.');
  });
});
