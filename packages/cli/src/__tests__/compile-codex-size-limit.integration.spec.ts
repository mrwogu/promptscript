import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { noopLogger } from '@promptscript/core';
import { Compiler } from '@promptscript/compiler';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';
import { finalizeOutputPlan } from '../utils/output-plan.js';

const MAX_CODEX_BYTES = 32 * 1024;
const directories: string[] = [];
let consoleLog: ReturnType<typeof vi.spyOn>;

function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '');
}

function loggedLines(): string[] {
  return consoleLog.mock.calls.map((args: unknown[]) => stripAnsi(args.map(String).join(' ')));
}

function ps4002Lines(): string[] {
  return loggedLines().filter((line) => line.includes('PS4002:'));
}

async function createProject(options: {
  targetsYaml: string;
  outputYaml?: string;
  formattingYaml?: string;
  identityBody: string;
}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'prs-codex-size-'));
  directories.push(dir);
  await mkdir(join(dir, '.promptscript'), { recursive: true });
  await writeFile(
    join(dir, 'promptscript.yaml'),
    `id: codex-size-test
syntax: "1.4.0"
includePromptScriptSkill: false
targets:
${options.targetsYaml}
${options.outputYaml ? `output:\n${options.outputYaml}\n` : ''}${options.formattingYaml ? `formatting:\n${options.formattingYaml}\n` : ''}`,
    'utf8'
  );
  await writeFile(
    join(dir, '.prettierrc.json'),
    JSON.stringify({ embeddedLanguageFormatting: 'auto' }, null, 2) + '\n',
    'utf8'
  );
  await writeFile(
    join(dir, '.promptscript', 'project.prs'),
    `@meta {
  id: "codex-size-test"
  syntax: "1.4.0"
}

@identity {
  """
${options.identityBody}
  """
}
`,
    'utf8'
  );
  return dir;
}

describe('codex AGENTS.md 32 KiB size warnings and truncation', () => {
  beforeEach(() => {
    process.exitCode = undefined;
    consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(async () => {
    consoleLog.mockRestore();
    process.exitCode = undefined;
    while (directories.length > 0) {
      const dir = directories.pop()!;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ['simple', 'none'],
    ['simple', 'static'],
    ['multifile', 'none'],
    ['multifile', 'static'],
    ['full', 'none'],
    ['full', 'static'],
  ] as const)(
    'warns with the uncut byte count for codex alone in version=%s with markers=%s',
    async (version, markers) => {
      const body = 'A'.repeat(40000);
      const dir = await createProject({
        targetsYaml: `  - codex:\n      version: ${version}`,
        outputYaml: `  markers: ${markers}`,
        formattingYaml: '  postFormat: false',
        identityBody: body,
      });

      await compileCommand({ cwd: dir, dryRun: true });
      expect(process.exitCode).toBeUndefined();

      const warnings = ps4002Lines();
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("'codex' reads only the first 32768 bytes of 'AGENTS.md'.");
      const reportedBytes = Number(/(\d+) bytes\./.exec(warnings[0] ?? '')?.[1] ?? 0);
      expect(reportedBytes).toBeGreaterThan(40000);

      if (version !== 'simple') {
        expect(warnings[0]).toContain("The file of 'codex' was cut from");
      }
    }
  );

  it('truncates non-ASCII text by UTF-8 bytes and warns with the uncut byte count', async () => {
    // 20,000 two-byte letters = 40,000 UTF-8 bytes, fewer than 32,768 UTF-16 code units
    const body = 'ż'.repeat(20000);
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: full',
      outputYaml: '  markers: none',
      formattingYaml: '  postFormat: false',
      identityBody: body,
    });

    await compileCommand({ cwd: dir, dryRun: true });
    expect(process.exitCode).toBeUndefined();

    const warnings = ps4002Lines();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("The file of 'codex' was cut from");
    const reportedBytes = Number(/was cut from (\d+) bytes\./.exec(warnings[0] ?? '')?.[1] ?? 0);
    expect(reportedBytes).toBeGreaterThan(40000);

    const compiler = new Compiler({
      resolver: { registryPath: dir, localPath: join(dir, '.promptscript') },
      formatters: [{ name: 'codex', config: { version: 'full' } }],
      markers: 'none',
      verbatimMarkdown: true,
    });
    const compiled = await compiler.compile(join(dir, '.promptscript', 'project.prs'));
    expect(compiled.success).toBe(true);
    const plannedContent = compiled.outputs.get('AGENTS.md')?.content ?? '';
    expect(Buffer.byteLength(plannedContent, 'utf8')).toBeLessThanOrEqual(MAX_CODEX_BYTES);
    expect(new TextDecoder().decode(new TextEncoder().encode(plannedContent))).toBe(plannedContent);
  });

  it('counts output.header when it pushes AGENTS.md past 32 KiB', async () => {
    // Without the header, AGENTS.md (with static marker) stays below 32,768 bytes.
    // The configured header pushes the finalized output over 32,768 bytes.
    const body = 'B'.repeat(32580);
    const header = `Generated header: ${'H'.repeat(140)}`;
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: multifile',
      outputYaml: `  markers: static\n  header: "${header}"`,
      formattingYaml: '  postFormat: false',
      identityBody: body,
    });

    await compileCommand({ cwd: dir, dryRun: true });
    expect(process.exitCode).toBeUndefined();

    const compiler = new Compiler({
      resolver: { registryPath: dir, localPath: join(dir, '.promptscript') },
      formatters: [{ name: 'codex', config: { version: 'multifile' } }],
      markers: 'static',
      verbatimMarkdown: true,
    });
    const compiled = await compiler.compile(join(dir, '.promptscript', 'project.prs'));
    const beforeHeaderBytes = Buffer.byteLength(
      compiled.outputs.get('AGENTS.md')?.content ?? '',
      'utf8'
    );
    expect(beforeHeaderBytes).toBeLessThanOrEqual(MAX_CODEX_BYTES);

    const finalized = await finalizeOutputPlan(compiled, {
      header,
      projectRoot: dir,
      logger: noopLogger,
      postFormat: false,
    });
    const finalBytes = Buffer.byteLength(finalized.outputs.get('AGENTS.md')?.content ?? '', 'utf8');
    expect(finalBytes).toBeGreaterThan(MAX_CODEX_BYTES);

    const warnings = ps4002Lines();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
        `The file of 'codex' is used, and it has ${finalBytes} bytes.`
    );
  });

  it('counts Prettier formatting when it pushes AGENTS.md past 32 KiB', async () => {
    // Prettier expands compact JSON inside a fenced code block across indented lines,
    // pushing a sub-32 KiB file over 32,768 bytes after post-formatting.
    const padding = 'C'.repeat(32640);
    const body =
      `${padding}\n\n` +
      '```json\n{"alpha":1,"beta":2,"gamma":3,"delta":4,"epsilon":5,"zeta":6,"eta":7,"theta":8}\n```';
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: multifile',
      outputYaml: '  markers: none',
      formattingYaml: '  postFormat: true',
      identityBody: body,
    });

    await compileCommand({ cwd: dir, dryRun: true });
    expect(process.exitCode).toBeUndefined();

    const compiler = new Compiler({
      resolver: { registryPath: dir, localPath: join(dir, '.promptscript') },
      formatters: [{ name: 'codex', config: { version: 'multifile' } }],
      markers: 'none',
    });
    const compiled = await compiler.compile(join(dir, '.promptscript', 'project.prs'));
    const beforePrettierBytes = Buffer.byteLength(
      compiled.outputs.get('AGENTS.md')?.content ?? '',
      'utf8'
    );
    expect(beforePrettierBytes).toBeLessThanOrEqual(MAX_CODEX_BYTES);

    const finalized = await finalizeOutputPlan(compiled, {
      projectRoot: dir,
      logger: noopLogger,
      postFormat: true,
    });
    const finalBytes = Buffer.byteLength(finalized.outputs.get('AGENTS.md')?.content ?? '', 'utf8');
    expect(finalBytes).toBeGreaterThan(MAX_CODEX_BYTES);

    const warnings = ps4002Lines();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
        `The file of 'codex' is used, and it has ${finalBytes} bytes.`
    );
  });

  it('emits only one PS4002 warning when codex is paired with kode on a long AGENTS.md', async () => {
    const body = 'D'.repeat(40000);
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: full\n  - kode',
      outputYaml: '  markers: none',
      formattingYaml: '  postFormat: false',
      identityBody: body,
    });

    await compileCommand({ cwd: dir, dryRun: true });
    expect(process.exitCode).toBeUndefined();

    const warnings = ps4002Lines();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("'codex' reads only the first 32768 bytes of 'AGENTS.md'.");
    expect(warnings[0]).toContain("The file of 'kode' is used, and it has ");
    const reportedBytes = Number(/it has (\d+) bytes\./.exec(warnings[0] ?? '')?.[1] ?? 0);
    expect(reportedBytes).toBeGreaterThan(40000);
  });

  it('deduplicates PS4002 warnings when two identical codex entries are configured', async () => {
    const body = 'E'.repeat(40000);
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: multifile\n  - codex:\n      version: multifile',
      outputYaml: '  markers: none',
      formattingYaml: '  postFormat: false',
      identityBody: body,
    });

    await compileCommand({ cwd: dir, dryRun: true });
    expect(process.exitCode).toBeUndefined();

    const warnings = ps4002Lines();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("The file of 'codex' was cut from");
  });

  it('reports PS4002 in prs diff --format json when output.header pushes AGENTS.md past 32 KiB', async () => {
    const body = 'F'.repeat(32580);
    const header = `Generated header: ${'H'.repeat(140)}`;
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: multifile',
      outputYaml: `  markers: static\n  header: "${header}"`,
      formattingYaml: '  postFormat: false',
      identityBody: body,
    });

    const originalCwd = process.cwd();
    let reportJson: string;
    try {
      process.chdir(dir);
      await diffCommand({ format: 'json' });
      const call = consoleLog.mock.calls.find(
        (args: unknown[]) => typeof args[0] === 'string' && args[0].trimStart().startsWith('{')
      );
      reportJson = String(call?.[0] ?? '');
    } finally {
      process.chdir(originalCwd);
    }

    expect(process.exitCode).toBeUndefined();
    const report = JSON.parse(reportJson) as {
      warnings: Array<{ code: string; message: string }>;
    };
    const ps4002 = report.warnings.filter((warning) => warning.code === 'PS4002');
    expect(ps4002).toHaveLength(1);
    expect(ps4002[0]?.message).toContain(
      "'codex' reads only the first 32768 bytes of 'AGENTS.md'."
    );
    const reportedBytes = Number(/it has (\d+) bytes\./.exec(ps4002[0]?.message ?? '')?.[1] ?? 0);
    expect(reportedBytes).toBeGreaterThan(MAX_CODEX_BYTES);
  });
});
