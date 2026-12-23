import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';
import { hooksCommand } from '../commands/hooks.js';
import { LogLevel, setContext } from '../output/console.js';
import { planLegacyFactoryHooksMigration } from '../utils/legacy-factory-hooks.js';
import { registryValidateCommand } from '../commands/registry/validate.js';
import { loadPrettierConfig } from '../prettier/loader.js';
import { createDefaultServices } from '../services.js';
import { loadManifest, loadManifestFromUrl } from '../utils/manifest-loader.js';

const SECRET = 's3cretvalue';

/** Files with the secret where the YAML parser would quote it. */
const BROKEN: [string, string][] = [
  ['a syntax error', `token: ${SECRET}: x\n`],
  ['an alias without an anchor', `token: *${SECRET}\n`],
];
/** Files that parse, but that the YAML parser warns about. */
const WARNED: [string, string][] = [
  ['a template', `token: {{ ${SECRET} }}\n`],
  ['an unknown tag', `token: !local ${SECRET}\n`],
];

describe('YAML errors of the registry manifest and of .prettierrc', () => {
  const originalCwd = process.cwd();
  let project: string;
  let printed: string[];

  const capture = (...values: unknown[]): void => {
    printed.push(values.map(String).join(' '));
  };
  const messagesOf = async (load: Promise<unknown>): Promise<string> => {
    try {
      await load;
      return '';
    } catch (error) {
      const { message, originalCause } = error as Error & { originalCause?: Error };
      return `${message} ${originalCause?.message ?? ''}`;
    }
  };
  const writeManifest = (content: string): Promise<void> =>
    writeFile('registry-manifest.yaml', content);

  beforeEach(async () => {
    project = await mkdtemp(join(tmpdir(), 'prs-yaml-files-'));
    process.chdir(project);
    await mkdir('.promptscript');
    printed = [];
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'warn').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
    vi.spyOn(process, 'emitWarning').mockImplementation(capture);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    setContext({ logLevel: LogLevel.Normal });
    await rm(project, { recursive: true, force: true });
  });

  describe.each(['text', 'json'] as const)('prs registry validate --format %s', (format) => {
    it.each(BROKEN)('names the place of %s, not the text', async (_name, content) => {
      await writeManifest(content);

      await registryValidateCommand(undefined, { format });

      expect(process.exitCode).toBe(1);
      expect(printed.join('\n')).toMatch(/Failed to parse manifest: .* at line 1, column \d+/);
      expect(printed.join('\n')).not.toContain(SECRET);
    });

    it.each(WARNED)('prints no text for %s', async (_name, content) => {
      await writeManifest(content);

      await registryValidateCommand(undefined, { format });

      expect(printed.join('\n')).not.toContain(SECRET);
    });
  });

  it.each([...BROKEN, ...WARNED])('keeps %s of a local manifest out', async (_name, content) => {
    await writeManifest(content);

    const message = await messagesOf(
      loadManifest({ registryPath: '.', useCache: false }, createDefaultServices())
    );

    expect(message).not.toBe('');
    expect(`${message} ${printed.join('\n')}`).not.toContain(SECRET);
  });

  it.each([...BROKEN, ...WARNED])('keeps %s of a fetched manifest out', async (_name, content) => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(content)));

    const message = await messagesOf(
      loadManifestFromUrl('https://example.invalid/registry-manifest.yaml', false)
    );

    expect(message).not.toBe('');
    expect(`${message} ${printed.join('\n')}`).not.toContain(SECRET);
  });

  describe.each(['.prettierrc', '.prettierrc.yaml'])('%s', (file) => {
    it.each([...BROKEN, ...WARNED])('prints no text for %s', async (_name, content) => {
      await writeFile(file, content);

      await loadPrettierConfig(join(project, file));

      expect(printed.join('\n')).not.toContain(SECRET);
    });
  });

  describe('a .prettierrc that Prettier cannot read', () => {
    beforeEach(async () => {
      await writeFile(
        'promptscript.yaml',
        "id: t\nsyntax: '1.0.0'\nincludePromptScriptSkill: false\ntargets:\n  - claude\n"
      );
      await writeFile('.promptscript/project.prs', '@meta { id: "p" syntax: "1.0.0" }\n');
      await writeFile('.prettierrc', `token: "${SECRET}\n`);
    });

    it.each([
      ['diff --format json', () => diffCommand({ format: 'json' })],
      ['diff --format json --verbose', () => diffCommand({ format: 'json' })],
      ['diff --verbose', () => diffCommand({})],
      ['compile --verbose', () => compileCommand({})],
    ])('keeps its text out of prs %s', async (name, command) => {
      if (name.includes('--verbose')) setContext({ logLevel: LogLevel.Debug });
      vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => (capture(chunk), true));
      vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => (capture(chunk), true));

      await command();

      const output = printed.join('\n');
      if (name !== 'diff --format json') {
        expect(output).toContain('Check the syntax of the Prettier config file');
      }
      expect(output).not.toContain(SECRET);
    });
  });

  describe('a settings file that is not JSON', () => {
    const BAD_JSON = `{"env": {"TOKEN": ${SECRET}}`;

    it.each([
      ['install', '.claude/settings.json'],
      ['uninstall', '.claude/settings.json'],
    ])('keeps its text out of prs hooks %s', async (action, file) => {
      await mkdir('.claude');
      await writeFile(file, BAD_JSON);

      await hooksCommand(action, 'claude');

      expect(process.exitCode).toBe(1);
      expect(printed.join('\n')).toContain('settings.json: it is not valid JSON');
      expect(printed.join('\n')).not.toContain(SECRET);
    });

    it('keeps its text out of the error of the Factory hooks migration', async () => {
      await mkdir('.factory');
      await writeFile('.factory/settings.json', BAD_JSON);

      const message = await messagesOf(planLegacyFactoryHooksMigration(project));

      expect(message).toContain('it is not valid JSON');
      expect(message).not.toContain(SECRET);
    });
  });
});
