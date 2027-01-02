import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { compileCommand } from '../commands/compile.js';
import { importCommand } from '../commands/import.js';
import { initCommand } from '../commands/init.js';
import { migrateCommand } from '../commands/migrate.js';
import { validateCommand } from '../commands/validate.js';
import { LogLevel, setContext } from '../output/console.js';

vi.mock('ora', () => ({
  default: vi.fn().mockReturnValue({
    start: vi.fn().mockReturnThis(),
    succeed: vi.fn().mockReturnThis(),
    fail: vi.fn().mockReturnThis(),
    stop: vi.fn().mockReturnThis(),
    warn: vi.fn().mockReturnThis(),
  }),
}));

/** Rules and style sections of a CLAUDE.md, with what CLAUDE.md must show after compile. */
const CASES: [string, string, string[]][] = [
  [
    'intro lines',
    '## Restrictions\n\nThese rules are mandatory:\n\n- Never commit secrets\n\n---\n\n## Style\n\nFollow the team style:\n\n- Use strict mode',
    ['- These rules are mandatory:', "- Don't commit secrets", '- Use strict mode'],
  ],
  [
    'nested bullets',
    "## Don'ts\n\n- Never commit secrets:\n  - API keys\n  - tokens\n\n## Style\n\n- Use strict mode:\n  - noImplicitAny\n  - tokens",
    [
      "- Don't commit secrets:\n  - API keys\n  - tokens",
      '- Use strict mode:\n  - noImplicitAny\n  - tokens',
    ],
  ],
  [
    'ordered lists and paragraphs',
    "## Don'ts\n\n1. Never skip lint\n2. Then tag\n\n## Style\n\n- Use this flow\n\n  Second paragraph of the item.",
    ['- 1. Never skip lint\n- 2. Then tag', '- Use this flow\n\n  Second paragraph of the item.'],
  ],
  [
    'tables and fences',
    "## Don'ts\n\n| Action | Allowed |\n| ------ | ------- |\n| push   | no      |\n\nNever run:\n\n~~~bash\nrm -rf /\n  indented\n~~~\n\n## Style\n\n- Use this command:\n\n  ```bash\n  pnpm i\n  ```",
    ['| push   | no      |', 'rm -rf /\n    indented', 'pnpm i'],
  ],
  [
    'quotes, templates and triple quotes in lists',
    '## Don\'ts\n\n- Never use `{{x}}` or \\d+ "quotes"\n\n## Style\n\n- Use """ docstrings or zażółć 🚀',
    ['- Don\'t use `{{x}}` or \\d+ "quotes"', '- Use """ docstrings or zażółć 🚀'],
  ],
  ['an empty section', "## Don'ts\n\n## Style\n\n- Use tabs", ['- Use tabs']],
];

describe('fresh import', () => {
  const originalCwd = process.cwd();
  let projectDir: string;

  beforeEach(async () => {
    process.exitCode = undefined;
    projectDir = await mkdtemp(join(tmpdir(), 'promptscript-import-canonical-'));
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

  it.each(CASES)('validates strictly and compiles %s', async (_name, sections, expected) => {
    await writeFile('CLAUDE.md', `You are a dev.\n\n${sections}\n`);

    await initCommand({ yes: true, autoImport: true, targets: ['claude'], hooks: false });
    await validateCommand({ strict: true });
    expect(process.exitCode ?? 0).toBe(0);
    await compileCommand({ force: true });

    expect(process.exitCode ?? 0).toBe(0);
    const output = await readFile('CLAUDE.md', 'utf-8');
    for (const text of expected) expect(output).toContain(text);
  });

  it('writes a file from prs import that validates strictly', async () => {
    await writeFile('CLAUDE.md', `You are a dev.\n\n${CASES[0]![1]}\n`);

    await importCommand('CLAUDE.md', { validate: true });
    await writeFile('promptscript.yaml', 'id: t\nsyntax: "1.0.0"\ntargets:\n  - claude\n');
    await writeFile(
      '.promptscript/project.prs',
      await readFile('.promptscript/imported.prs', 'utf-8')
    );
    await validateCommand({ strict: true });

    expect(process.exitCode ?? 0).toBe(0);
  });

  it.each([
    ['init', () => initCommand({ yes: true, autoImport: true, targets: ['claude'], hooks: false })],
    ['prs import', () => importCommand('CLAUDE.md', {})],
    ['migrate', () => migrateCommand({ static: true })],
  ])('%s keeps triple quotes and writes a valid project', async (name, run) => {
    await writeFile('CLAUDE.md', 'You are a dev.\n\n## Project\n\nWrite `"""` docstrings.\n');
    if (name === 'migrate') {
      await mkdir('.promptscript', { recursive: true });
      await writeFile('promptscript.yaml', 'id: t\nsyntax: "1.4.0"\ntargets:\n  - claude\n');
      await writeFile('.promptscript/project.prs', '@meta { id: "t" syntax: "1.5.0" }\n');
    }

    await run();

    const printed = [console.log, console.error]
      .flatMap((write) => vi.mocked(write).mock.calls.flat())
      .join('\n');
    expect(printed).not.toContain('double quotes');
    expect(process.exitCode ?? 0).toBe(0);
    if (name === 'prs import') {
      const imported = await readFile('.promptscript/imported.prs', 'utf-8');
      await writeFile('.promptscript/project.prs', imported);
      await writeFile('promptscript.yaml', 'id: t\nsyntax: "1.0.0"\ntargets:\n  - claude\n');
    }
    await validateCommand({ strict: true });
    expect(process.exitCode ?? 0).toBe(0);
    await compileCommand({ force: true });
    expect(process.exitCode ?? 0).toBe(0);
    expect(await readFile('CLAUDE.md', 'utf-8')).toContain('Write `"""` docstrings.');
    expect(await readFile('.promptscript/project.prs', 'utf-8')).toContain('syntax: "1.7.0"');
  });

  async function setUpMigration(entry?: string): Promise<void> {
    await writeFile('CLAUDE.md', 'You are a dev.\n\n## Project\n\nWrite `"""` docstrings.\n');
    await mkdir('.promptscript', { recursive: true });
    await writeFile('promptscript.yaml', 'id: t\nsyntax: "1.4.0"\ntargets:\n  - claude\n');
    if (entry) await writeFile('.promptscript/project.prs', entry);
  }

  function output(): string {
    return [console.log, console.error]
      .flatMap((write) => vi.mocked(write).mock.calls.flat())
      .join('\n');
  }

  it('migrate leaves an entry with four quotes and says what to set', async () => {
    await setUpMigration('# """"\n@meta { id: "t" syntax: "1.5.0" }\n');

    await migrateCommand({ static: true });

    expect(await readFile('.promptscript/project.prs', 'utf-8')).toContain('syntax: "1.5.0"');
    expect(output()).toContain('Set syntax "1.7.0" in');
  });

  it('migrate writes a new entry with syntax 1.7.0, also when run again', async () => {
    await setUpMigration();

    await migrateCommand({ static: true });
    const first = await readFile('.promptscript/project.prs', 'utf-8');
    await migrateCommand({ static: true, force: true });

    expect(first).toContain('  syntax: "1.7.0"');
    expect(await readFile('.promptscript/project.prs', 'utf-8')).toBe(first);
  });

  it.each([
    ['an entry below 1.5.0', '@meta { id: "t" syntax: "1.4.0" }\n', 'Raise the version in'],
    ['an entry without a syntax version', '@meta { id: "t" }\n', 'Raise the version in'],
    ['an entry that does not parse', '@meta { id: "t"\n', 'Fix the errors in'],
  ])('migrate writes nothing for %s', async (_name, entry, advice) => {
    await setUpMigration(entry);

    await migrateCommand({ static: true });

    expect(process.exitCode).toBe(1);
    expect(output()).toContain(`${advice} .promptscript/project.prs`);
    expect(output()).toContain('Nothing was written');
    expect(existsSync('.promptscript/migrated')).toBe(false);
    expect(await readFile('.promptscript/project.prs', 'utf-8')).toBe(entry);
  });

  it('migrate raises the version of @meta, not of a comment', async () => {
    const comment = '# @meta { syntax: "1.6.0" }\n';
    await setUpMigration(`${comment}@meta { id: "t" syntax: "1.6.0" }\n`);

    await migrateCommand({ static: true });

    const entry = await readFile('.promptscript/project.prs', 'utf-8');
    expect(entry).toContain(`${comment}@meta { id: "t" syntax: "1.7.0" }`);
  });

  it.each(['1.6', 'abc', '${V:-1.6.0}'])('migrate keeps the syntax "%s"', async (syntax) => {
    const entry = `@meta { id: "t" syntax: "${syntax}" }\n`;
    await setUpMigration(entry);

    await migrateCommand({ static: true });

    expect(process.exitCode ?? 0).toBe(0);
    expect(await readFile('.promptscript/project.prs', 'utf-8')).toContain(
      `${entry.trimEnd()}\n\n@use ./migrated/project`
    );
  });

  it('import says to raise the version of an older entry', async () => {
    await setUpMigration('@meta { id: "t" syntax: "1.6.0" }\n');

    await importCommand('CLAUDE.md', {});
    const printed = output();
    const entry = await readFile('.promptscript/project.prs', 'utf-8');
    await writeFile('.promptscript/project.prs', `${entry}\n@use ./imported\n`);
    await validateCommand({ fix: true });

    expect(printed).toContain('prs validate --fix');
    expect(await readFile('.promptscript/project.prs', 'utf-8')).toContain('syntax: "1.7.0"');
  });

  it('keeps instruction files through init', async () => {
    await writeFile('CLAUDE.md', 'You are a dev.\r\n\r\n## Rules\r\n\r\n- Never push\r\n');
    await mkdir('.github/instructions', { recursive: true });
    await writeFile(
      '.github/instructions/api.instructions.md',
      '---\napplyTo: "src/**"\n---\n\n# API\n\nUse REST_MARKER and """ docstrings.\n'
    );

    await initCommand({ yes: true, autoImport: true, targets: ['github'], hooks: false });
    await validateCommand({ strict: true });
    await compileCommand({ force: true });

    expect(process.exitCode ?? 0).toBe(0);
    const output = await readFile('.github/instructions/api.instructions.md', 'utf-8');
    expect(output).toContain('  - "src/**"');
    expect(output).toContain('Use REST_MARKER and """ docstrings.');
  });

  it('writes a directory import that validates', async () => {
    await mkdir('rules', { recursive: true });
    await writeFile(
      'rules/api.instructions.md',
      '---\napplyTo: "src/**"\n---\n\n# API\n\nUse REST. } @x {\n'
    );
    await writeFile('rules/plain.instructions.md', '# Plain\n\nNo frontmatter.\n');
    await writeFile('rules/empty.instructions.md', '');

    await importCommand('rules', {});
    const imported = await readFile('.promptscript/imported.prs', 'utf-8');
    await writeFile('.promptscript/project.prs', imported);
    await writeFile('promptscript.yaml', 'id: t\nsyntax: "1.0.0"\ntargets:\n  - claude\n');
    await validateCommand({ strict: true });

    expect(process.exitCode ?? 0).toBe(0);
    expect(imported).toContain('Use REST. } @x {');
    expect(imported).toContain('No frontmatter.');
    expect(imported).toContain('applyTo: ["**"]');
  });

  it.each([false, true])(
    'counts the sections with an unknown heading, verbose: %s',
    async (all) => {
      await writeFile(
        'CLAUDE.md',
        "You are a dev.\n\n## Style\n\nUse tabs.\n\n## Don'ts\n\n- Never push\n"
      );
      const printed: string[] = [];
      vi.spyOn(console, 'log').mockImplementation((...args) => printed.push(args.join(' ')));
      if (all) setContext({ logLevel: LogLevel.Verbose });

      await importCommand('CLAUDE.md', { output: 'out/base' });
      setContext({ logLevel: LogLevel.Normal });

      const text = printed.join('\n');
      expect(text).toContain(
        'CLAUDE.md: 1 of 3 sections does not fit a block of PromptScript. Its text is ' +
          'kept in the @context block of out/base/imported.prs.'
      );
      expect(text).not.toContain('Low confidence');
      expect(text.includes('Overall confidence')).toBe(all);
      expect(printed.map((line) => line.trim()).includes('Style')).toBe(all);
    }
  );

  it('names no file with the text when it writes none', async () => {
    await writeFile('CLAUDE.md', '## Style\n\nUse tabs.\n');
    await writeFile('imported.prs', 'mine');
    const printed: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => printed.push(args.join(' ')));
    vi.spyOn(console, 'error').mockImplementation((...args) => printed.push(args.join(' ')));

    await importCommand('CLAUDE.md', { output: 'new', dryRun: true });
    await importCommand('CLAUDE.md', { output: '.' });

    const text = printed.join('\n');
    expect(text.match(/not fit a block/g)).toHaveLength(1);
    expect(text).not.toContain('@context block of');
    expect(process.exitCode).toBe(2);
    process.exitCode = undefined;
  });

  it('warns about dropped frontmatter keys on a directory import', async () => {
    await mkdir('rules', { recursive: true });
    await writeFile(
      'rules/api.instructions.md',
      '---\napplyTo: a\nexcludeAgent: x\n---\n\nUse REST.\n'
    );
    const printed: string[] = [];
    for (const method of ['log', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => printed.push(args.join(' ')));
    }

    await importCommand('rules', { dryRun: true });

    expect(printed.join('\n')).toMatch(/api\.instructions\.md.*"excludeAgent"/);
  });

  it.each(['init', 'migrate', 'prs import'])(
    '%s says that a file without applyTo applies to every file',
    async (name) => {
      await mkdir('.github/instructions', { recursive: true });
      await writeFile('.github/instructions/api.instructions.md', 'Use REST.\n');
      await writeFile('CLAUDE.md', 'You are a dev.\n');
      const printed: string[] = [];
      for (const method of ['log', 'error'] as const) {
        vi.spyOn(console, method).mockImplementation((...args) => printed.push(args.join(' ')));
      }

      if (name === 'migrate') {
        await mkdir('.promptscript', { recursive: true });
        await writeFile('promptscript.yaml', 'id: t\nsyntax: "1.4.0"\ntargets:\n  - claude\n');
        await writeFile('.promptscript/project.prs', '@meta { id: "t" syntax: "1.5.0" }\n');
      }

      if (name === 'init') {
        await initCommand({ yes: true, autoImport: true, targets: ['github'], hooks: false });
      } else if (name === 'migrate') {
        await migrateCommand({ static: true, files: ['.github/instructions/api.instructions.md'] });
      } else {
        await importCommand('.github/instructions/api.instructions.md', {});
      }

      const lines = printed.filter((line) => line.includes('applies to every file'));
      expect(lines).toEqual([expect.stringContaining('api.instructions.md')]);
    }
  );

  describe('scoped Cursor rules', () => {
    const RULE =
      '---\ndescription: React rules\nglobs: src/**/*.tsx\n---\n\n- Use SCOPED_MARKER.\n';
    let printed: string[];

    beforeEach(async () => {
      printed = [];
      for (const method of ['log', 'error'] as const) {
        vi.spyOn(console, method).mockImplementation((...args) => printed.push(args.join(' ')));
      }
      await mkdir('.cursor/rules', { recursive: true });
      await writeFile('.cursor/rules/react.mdc', RULE);
      await writeFile('CLAUDE.md', 'You are a dev.\n');
    });

    it('init keeps the rule in the Cursor output and warns about other targets', async () => {
      await initCommand({
        yes: true,
        autoImport: true,
        targets: ['cursor', 'claude', 'opencode'],
        hooks: false,
      });
      await compileCommand({ force: true });

      expect(process.exitCode ?? 0).toBe(0);
      expect(await readFile('promptscript.yaml', 'utf-8')).toContain(
        '- cursor:\n      version: multifile'
      );
      const rule = await readFile('.cursor/rules/react.mdc', 'utf-8');
      expect(rule).toContain('SCOPED_MARKER');
      expect(rule).toContain('"src/**/*.tsx"');
      expect(printed.join('\n')).toMatch(
        /"react" \(\.cursor\/rules\/react\.mdc\).*do not delete.*do not write them: opencode\./
      );
    });

    it('migrate warns and leaves the config as it is', async () => {
      const config = 'id: t\nsyntax: "1.4.0"\ntargets:\n  - cursor\n';
      await mkdir('.promptscript', { recursive: true });
      await writeFile('promptscript.yaml', config);
      await writeFile('.promptscript/project.prs', '@meta { id: "t" syntax: "1.5.0" }\n');

      await migrateCommand({ static: true, files: ['.cursor/rules/react.mdc'] });

      expect(await readFile('promptscript.yaml', 'utf-8')).toBe(config);
      expect(printed.join('\n')).toContain('Configured targets that do not write them: cursor.');
    });

    it.each(['.cursor/rules/react.mdc', 'rules'])('prs import %s warns', async (source) => {
      await mkdir('rules', { recursive: true });
      await writeFile('rules/api.instructions.md', '---\napplyTo: "src/**"\n---\n\nUse REST.\n');

      await importCommand(source, { dryRun: true });

      expect(printed.join('\n')).toContain('do not delete the source files');
    });
  });
});
