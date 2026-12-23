import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkCommand } from '../commands/check.js';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';
import { lockCommand } from '../commands/lock.js';
import { migrateCommand } from '../commands/migrate.js';
import { registryAddCommand } from '../commands/registry/add.js';
import { resolveCommand } from '../commands/resolve-cmd.js';
import { skillsUpdateCommand } from '../commands/skills.js';
import { validateCommand } from '../commands/validate.js';
import { vendorSyncCommand } from '../commands/vendor.js';
import { parseConfigYaml } from '../config/env-yaml.js';
import { loadUserConfig } from '../config/user-config.js';
import { parseYaml } from '../utils/yaml.js';

const SECRET = 's3cretvalue';

/** YAML that does not parse, with the secret on or next to the broken line. */
const BROKEN: [string, string, RegExp][] = [
  [
    'a URL password',
    `registries:\n  '@x': http://bot:${SECRET}@h.example/r.git: x\n`,
    /Nested mappings .* at line 2, column \d+/,
  ],
  ['a token value', `auth:\n  token: ${SECRET}: x\n`, /Nested mappings .* at line 2, column \d+/],
  ['a quote over lines', `auth:\n  token: "${SECRET}\n  other: 1\n`, /quote.* at line \d+/],
  ['a block header', `token: |${SECRET}\n`, /Block scalar header .* at line 1/],
  ['an alias', `token: *${SECRET}\n`, /Unresolved alias/],
  ['an escape', `token: "\\U${SECRET}"\n`, /Invalid escape sequence at line 1/],
  ['a tag handle', `token: !x!${SECRET} a\n`, /at line 1/],
];

describe('parseConfigYaml errors', () => {
  it.each(BROKEN)('name the place and the reason but not %s', (_name, yaml, expected) => {
    let message = '';
    try {
      parseConfigYaml(yaml);
    } catch (error) {
      message = `${(error as Error).message} ${String((error as Error).cause ?? '')}`;
    }

    expect(message).toMatch(expected);
    expect(message).not.toContain(SECRET.slice(0, 6));
  });

  it.each([
    `registries:\n  "@x": {{ ${SECRET} }}\n`,
    `auth:\n  token: {{${SECRET}}}\n`,
    `? {token: ${SECRET}}\n: a\n`,
    `? [${SECRET}]\n: a\n`,
    `k: &k [${SECRET}]\nm:\n  *k : a\n`,
  ])('warn with the place only about a key that is a map or a list: %j', (yaml) => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);

    parseConfigYaml(yaml);

    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/^A key that is a map or a list .* at line \d+, column \d+$/)
    );
    expect(String(warn.mock.calls)).not.toContain(SECRET);
    warn.mockRestore();
  });

  it.each([
    `token: *a\u2028${SECRET}\n`,
    `token: *a\u2029${SECRET}\n`,
    `token: !a\u2028${SECRET} b\n`,
    `%YAML 1.3\r${SECRET}\n---\na: 1\n`,
    `token: |a\r${SECRET}\n`,
  ])('keep text after a line separator out: %j', (yaml) => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    let message = '';

    try {
      parseConfigYaml(yaml);
    } catch (error) {
      message = (error as Error).message;
    }

    expect(`${message} ${String(warn.mock.calls)}`).not.toContain(SECRET);
    warn.mockRestore();
  });

  it('give the line of an alias without an anchor in other YAML files', () => {
    expect(() => parseYaml(`a: 1\ntoken: *${SECRET}\n`)).toThrow(
      /^Unresolved alias .* at line 2, column 8$/
    );
  });

  it('give the line of an alias without an anchor', () => {
    expect(() => parseConfigYaml(`a: 1\ntoken: *${SECRET}\n`)).toThrow(
      /Unresolved alias .* at line 2, column 8$/
    );
  });

  it('do not name an environment value that repeats a key', () => {
    expect(() => parseConfigYaml(`${SECRET}: 1\n\${KEY}: 2\n`, () => SECRET)).toThrow(
      /^Map keys must be unique: a key is defined twice at line 2, column 1$/
    );
  });

  it.each([
    `%YAML ${SECRET}\n---\na: 1\n`,
    `%${SECRET} a\n---\na: 1\n`,
    `a: !<!${SECRET} b\n`,
    `a: !<!> ${SECRET}\n`,
    `a: !${SECRET}! b\n`,
    `a: !!${SECRET} b\n`,
    `a: [${SECRET}\n`,
    `a: ${SECRET}\n a: b\n`,
    `a: "${SECRET}" x\n`,
    `a: @${SECRET}\n`,
  ])('never repeat the file: %j', (yaml) => {
    vi.spyOn(process, 'emitWarning').mockImplementation((warning) => {
      expect(String(warning)).not.toContain(SECRET);
    });

    try {
      parseConfigYaml(yaml);
    } catch (error) {
      expect((error as Error).message).not.toContain(SECRET);
    }
    vi.restoreAllMocks();
  });

  it('do not quote the line of a warning', () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);

    parseConfigYaml(`token: !${SECRET} a\n`);

    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Unresolved tag at line 1/));
    expect(String(warn.mock.calls)).not.toContain(SECRET);
    warn.mockRestore();
  });
});

describe('commands with a YAML file that does not parse', () => {
  const originalCwd = process.cwd();
  const line = `  '@x': http://bot:${SECRET}@h.example/r.git: x`;
  let project: string;
  let output: string[];

  beforeEach(async () => {
    project = await mkdtemp(join(tmpdir(), 'prs-yaml-errors-'));
    process.chdir(project);
    await mkdir('.promptscript');
    await writeFile('.promptscript/project.prs', '@meta { id: "p" syntax: "1.0.0" }\n');
    output = [];
    const capture = (...values: unknown[]): void => {
      output.push(values.map(String).join(' '));
    };
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation(capture);
    }
    vi.spyOn(process, 'emitWarning').mockImplementation(capture);
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk));
      return true;
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    await rm(project, { recursive: true, force: true });
  });

  const commands: [string, () => Promise<unknown>][] = [
    ['compile', () => compileCommand({})],
    ['validate', () => validateCommand({})],
    ['validate as JSON', () => validateCommand({ format: 'json' })],
    ['check', () => checkCommand({})],
    ['diff', () => diffCommand({})],
    ['lock', () => lockCommand({})],
    ['vendor sync', () => vendorSyncCommand({})],
    ['resolve', () => resolveCommand('@x/a', {})],
    ['migrate', () => migrateCommand({})],
    ['registry add', () => registryAddCommand('@y', 'https://h.example/r', {})],
  ];

  it.each(commands)('keeps the config line out of %s', async (_name, command) => {
    await writeFile('promptscript.yaml', `id: t\nregistries:\n${line}\n`);

    await command().catch((error: unknown) => output.push(String((error as Error).message)));

    expect(output.join('\n')).not.toContain(SECRET);
  });

  const lockReaders: [string, () => Promise<unknown>][] = [
    ['validate', () => validateCommand({})],
    ['check', () => checkCommand({})],
    ['resolve', () => resolveCommand('@x/a', {})],
    ['skills update', () => skillsUpdateCommand(undefined, {})],
    ['compile', () => compileCommand({})],
    ['lock', () => lockCommand({})],
    ['vendor sync', () => vendorSyncCommand({})],
  ];

  it.each(lockReaders)('keeps the lockfile line out of %s', async (_name, command) => {
    await writeFile(
      'promptscript.yaml',
      "id: t\nsyntax: '1.0.0'\nregistries:\n  '@x': https://h.example/r\ntargets:\n  - claude\n"
    );
    await writeFile('promptscript.lock', `version: 1\ndependencies:\n${line}\n`);

    await command().catch((error: unknown) => output.push(String((error as Error).message)));

    expect(output.join('\n')).not.toContain(SECRET);
  });

  it('keeps the config line out of vendor sync with a lockfile', async () => {
    await writeFile('promptscript.yaml', `id: t\nregistries:\n${line}\n`);
    await writeFile('promptscript.lock', 'version: 1\ndependencies: {}\n');

    await vendorSyncCommand({});

    expect(output.join('\n')).not.toContain(SECRET);
  });

  it('keeps the line of a user config warning out of the output', async () => {
    await writeFile('user.yaml', `version: '1'\nregistry:\n  git:\n    url: !${SECRET} a\n`);

    await loadUserConfig(join(project, 'user.yaml'));

    expect(output.join('\n')).not.toContain(SECRET);
  });
});
