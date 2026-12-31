import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { noopLogger, type MarkerMode } from '@promptscript/core';
import { Compiler } from '@promptscript/compiler';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';
import { postFormatWithPrettier } from '../prettier/post-format.js';
import { applyConfiguredHeader, finalizeOutputPlan } from '../utils/output-plan.js';

const MAX_CODEX_BYTES = 32 * 1024;
const directories: string[] = [];
let consoleLog: ReturnType<typeof vi.spyOn>;

function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '');
}

function ps4002Lines(): string[] {
  return consoleLog.mock.calls
    .map((args: unknown[]) => stripAnsi(args.map(String).join(' ')))
    .filter((line: string) => line.includes('PS4002:'));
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

async function measureSizes(
  dir: string,
  options: {
    formatters: Array<{ name: string; config?: Record<string, unknown> }>;
    markers: MarkerMode;
    header?: string;
    postFormat: boolean;
    verbatimMarkdown?: boolean;
  }
): Promise<{ beforeBytes: number; uncutFinalBytes: number; finalContent: string }> {
  const compiler = new Compiler({
    resolver: { registryPath: dir, localPath: join(dir, '.promptscript') },
    formatters: options.formatters,
    markers: options.markers,
    ...(options.verbatimMarkdown ? { verbatimMarkdown: true } : {}),
  });
  const compiled = await compiler.compile(join(dir, '.promptscript', 'project.prs'));
  expect(compiled.success).toBe(true);
  const beforeBytes = Buffer.byteLength(compiled.outputs.get('AGENTS.md')?.content ?? '', 'utf8');

  const uncutOutputs = new Map(
    [...compiled.outputs.entries()].map(([path, output]) => [path, { ...output }])
  );
  applyConfiguredHeader(uncutOutputs, options.header);
  if (options.postFormat) {
    await postFormatWithPrettier(uncutOutputs, dir, noopLogger);
  }
  const uncutFinalBytes = Buffer.byteLength(uncutOutputs.get('AGENTS.md')?.content ?? '', 'utf8');

  const finalized = await finalizeOutputPlan(compiled, {
    ...(options.header ? { header: options.header } : {}),
    projectRoot: dir,
    logger: noopLogger,
    postFormat: options.postFormat,
  });
  const finalContent = finalized.outputs.get('AGENTS.md')?.content ?? '';
  return { beforeBytes, uncutFinalBytes, finalContent };
}

async function dryCompileAndExpectSingleWarning(dir: string): Promise<string> {
  await compileCommand({ cwd: dir, dryRun: true });
  expect(process.exitCode).toBeUndefined();
  const warnings = ps4002Lines();
  expect(warnings).toHaveLength(1);
  return warnings[0] ?? '';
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
    'warns with the exact uncut byte count for codex alone in version=%s with markers=%s',
    async (version, markers) => {
      const dir = await createProject({
        targetsYaml: `  - codex:\n      version: ${version}`,
        outputYaml: `  markers: ${markers}`,
        formattingYaml: '  postFormat: false',
        identityBody: 'A'.repeat(40000),
      });

      const warning = await dryCompileAndExpectSingleWarning(dir);
      const { uncutFinalBytes, finalContent } = await measureSizes(dir, {
        formatters: [{ name: 'codex', config: { version } }],
        markers,
        postFormat: false,
        verbatimMarkdown: true,
      });

      if (version === 'simple') {
        expect(warning).toContain(
          `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
            `The file of 'codex' is used, and it has ${uncutFinalBytes} bytes.`
        );
      } else {
        expect(Buffer.byteLength(finalContent, 'utf8')).toBeLessThanOrEqual(MAX_CODEX_BYTES);
        expect(warning).toContain(
          `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
            `The file of 'codex' was cut from ${uncutFinalBytes} bytes.`
        );
      }
    }
  );

  it('truncates non-ASCII text by UTF-8 bytes and reports the exact uncut byte count', async () => {
    // 20,000 two-byte letters = 40,000 UTF-8 bytes, fewer than 32,768 UTF-16 code units
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: full',
      outputYaml: '  markers: none',
      formattingYaml: '  postFormat: false',
      identityBody: 'ż'.repeat(20000),
    });

    const warning = await dryCompileAndExpectSingleWarning(dir);
    const { uncutFinalBytes, finalContent } = await measureSizes(dir, {
      formatters: [{ name: 'codex', config: { version: 'full' } }],
      markers: 'none',
      postFormat: false,
      verbatimMarkdown: true,
    });
    expect(Buffer.byteLength(finalContent, 'utf8')).toBeLessThanOrEqual(MAX_CODEX_BYTES);
    expect(new TextDecoder().decode(new TextEncoder().encode(finalContent))).toBe(finalContent);
    expect(warning).toContain(
      `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
        `The file of 'codex' was cut from ${uncutFinalBytes} bytes.`
    );
  });

  it('does not cut when {{prs.dotDir}} replacement brings AGENTS.md within 32 KiB', async () => {
    // Each `{{prs.dotDir}}` (14 bytes) shortens to `.agents` (7 bytes).
    // 100 tokens save 700 bytes so the raw formatted text is > 32 KiB but fits after tokens.
    const tokens = '{{prs.dotDir}} '.repeat(100);
    const body = `${'ż'.repeat(15800)}\n\n${tokens}`;
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: full',
      outputYaml: '  markers: none',
      formattingYaml: '  postFormat: false',
      identityBody: body,
    });

    await compileCommand({ cwd: dir, dryRun: true });
    expect(process.exitCode).toBeUndefined();
    expect(ps4002Lines()).toEqual([]);

    const { uncutFinalBytes, finalContent } = await measureSizes(dir, {
      formatters: [{ name: 'codex', config: { version: 'full' } }],
      markers: 'none',
      postFormat: false,
      verbatimMarkdown: true,
    });
    expect(uncutFinalBytes).toBeLessThanOrEqual(MAX_CODEX_BYTES);
    expect(Buffer.byteLength(finalContent, 'utf8')).toBe(uncutFinalBytes);
  });

  it('cuts after marker, output.header, and Prettier so the output stays within 32 KiB', async () => {
    const header = `Generated header: ${'H'.repeat(140)}`;
    const body =
      `${'C'.repeat(32640)}\n\n` +
      '```json\n{"alpha":1,"beta":2,"gamma":3,"delta":4,"epsilon":5,"zeta":6,"eta":7,"theta":8}\n```';
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: multifile',
      outputYaml: `  markers: static\n  header: "${header}"`,
      formattingYaml: '  postFormat: true',
      identityBody: body,
    });

    const warning = await dryCompileAndExpectSingleWarning(dir);
    const { uncutFinalBytes, finalContent } = await measureSizes(dir, {
      formatters: [{ name: 'codex', config: { version: 'multifile' } }],
      markers: 'static',
      header,
      postFormat: true,
    });
    expect(uncutFinalBytes).toBeGreaterThan(MAX_CODEX_BYTES);
    expect(Buffer.byteLength(finalContent, 'utf8')).toBeLessThanOrEqual(MAX_CODEX_BYTES);
    expect(warning).toContain(
      `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
        `The file of 'codex' was cut from ${uncutFinalBytes} bytes.`
    );
  });

  it('cuts after output.header pushes a sub-32 KiB AGENTS.md past 32 KiB', async () => {
    const header = `Generated header: ${'H'.repeat(140)}`;
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: multifile',
      outputYaml: `  markers: static\n  header: "${header}"`,
      formattingYaml: '  postFormat: false',
      identityBody: 'B'.repeat(32580),
    });

    const warning = await dryCompileAndExpectSingleWarning(dir);
    const { beforeBytes, uncutFinalBytes, finalContent } = await measureSizes(dir, {
      formatters: [{ name: 'codex', config: { version: 'multifile' } }],
      markers: 'static',
      header,
      postFormat: false,
      verbatimMarkdown: true,
    });
    expect(beforeBytes).toBeLessThanOrEqual(MAX_CODEX_BYTES);
    expect(uncutFinalBytes).toBeGreaterThan(MAX_CODEX_BYTES);
    expect(Buffer.byteLength(finalContent, 'utf8')).toBeLessThanOrEqual(MAX_CODEX_BYTES);
    expect(warning).toContain(
      `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
        `The file of 'codex' was cut from ${uncutFinalBytes} bytes.`
    );
  });

  it('emits only one PS4002 warning with kode full byte count when codex is paired with kode', async () => {
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: full\n  - kode',
      outputYaml: '  markers: none',
      formattingYaml: '  postFormat: false',
      identityBody: 'D'.repeat(40000),
    });

    const warning = await dryCompileAndExpectSingleWarning(dir);
    const { uncutFinalBytes, finalContent } = await measureSizes(dir, {
      formatters: [{ name: 'codex', config: { version: 'full' } }, { name: 'kode' }],
      markers: 'none',
      postFormat: false,
      verbatimMarkdown: true,
    });
    expect(Buffer.byteLength(finalContent, 'utf8')).toBe(uncutFinalBytes);
    expect(warning).toContain(
      `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
        `The file of 'kode' is used, and it has ${uncutFinalBytes} bytes.`
    );
  });

  it('deduplicates PS4002 warnings when two identical codex entries are configured', async () => {
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: multifile\n  - codex:\n      version: multifile',
      outputYaml: '  markers: none',
      formattingYaml: '  postFormat: false',
      identityBody: 'E'.repeat(40000),
    });

    const warning = await dryCompileAndExpectSingleWarning(dir);
    const { uncutFinalBytes } = await measureSizes(dir, {
      formatters: [
        { name: 'codex', config: { version: 'multifile' } },
        { name: 'codex', config: { version: 'multifile' } },
      ],
      markers: 'none',
      postFormat: false,
      verbatimMarkdown: true,
    });
    expect(warning).toContain(
      `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
        `The file of 'codex' was cut from ${uncutFinalBytes} bytes.`
    );
  });

  it('reports PS4002 in prs diff --format json when output.header pushes AGENTS.md past 32 KiB', async () => {
    const header = `Generated header: ${'H'.repeat(140)}`;
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: multifile',
      outputYaml: `  markers: static\n  header: "${header}"`,
      formattingYaml: '  postFormat: false',
      identityBody: 'F'.repeat(32580),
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
    const { uncutFinalBytes } = await measureSizes(dir, {
      formatters: [{ name: 'codex', config: { version: 'multifile' } }],
      markers: 'static',
      header,
      postFormat: false,
      verbatimMarkdown: true,
    });
    const report = JSON.parse(reportJson) as {
      warnings: Array<{ code: string; message: string }>;
    };
    const ps4002 = report.warnings.filter((warning) => warning.code === 'PS4002');
    expect(ps4002).toHaveLength(1);
    expect(ps4002[0]?.message).toContain(
      `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
        `The file of 'codex' was cut from ${uncutFinalBytes} bytes.`
    );
  });

  it('preserves a generated ownership marker when truncation drops an embedded marker', async () => {
    const dir = await createProject({
      targetsYaml: '  - codex:\n      version: full',
      outputYaml: '  markers: static\n  manifest: false',
      formattingYaml: '  postFormat: false',
      identityBody: `${'A'.repeat(40000)}\n\n<!-- PromptScript example -->`,
    });

    const warning = await dryCompileAndExpectSingleWarning(dir);
    const { uncutFinalBytes, finalContent } = await measureSizes(dir, {
      formatters: [{ name: 'codex', config: { version: 'full' } }],
      markers: 'static',
      postFormat: false,
      verbatimMarkdown: true,
    });
    expect(Buffer.byteLength(finalContent, 'utf8')).toBeLessThanOrEqual(MAX_CODEX_BYTES);
    expect(finalContent).toContain('<!-- PromptScript static');
    expect(warning).toContain(
      `'codex' reads only the first 32768 bytes of 'AGENTS.md'. ` +
        `The file of 'codex' was cut from ${uncutFinalBytes} bytes.`
    );
  });
});
