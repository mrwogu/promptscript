import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { lstat, mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';

const directories: string[] = [];
let consoleLog: ReturnType<typeof vi.spyOn>;

// Formatting that Prettier would change: table padding and list markers.
const TEMPLATE = '# Report\n\n|a|b|\n|---|---|\n|1|2|\n\n*   item\n';
const SCRIPT = '#!/bin/sh\necho   "keep   spacing"\n';

function source(skills: string[], agents: string[]): string {
  const skillBlock = skills.map((name) => `  ${name}: {\n    description: "Skill ${name}"\n  }`);
  const agentBlock = agents.map(
    (name) => `  ${name}: {
    description: "Agent ${name}"
    content: """
      Review the code.
      * first
      * second
    """
  }`
  );
  return `@meta { id: "determinism" syntax: "1.6.0" }

@identity {
  """
  You are a helper.
  """
}
${skillBlock.length > 0 ? `\n@skills {\n${skillBlock.join('\n')}\n}\n` : ''}${
    agentBlock.length > 0 ? `\n@agents {\n${agentBlock.join('\n')}\n}\n` : ''
  }`;
}

async function writeSkill(directory: string, name: string): Promise<void> {
  const skill = join(directory, '.promptscript', 'skills', name);
  await mkdir(join(skill, 'templates'), { recursive: true });
  await mkdir(join(skill, 'scripts'), { recursive: true });
  await writeFile(
    join(skill, 'SKILL.md'),
    `---\nname: ${name}\ndescription: Skill ${name}\n---\n\nUse the template.\n`
  );
  await writeFile(join(skill, 'templates', 'report.md'), TEMPLATE);
  await writeFile(join(skill, 'scripts', 'run.sh'), SCRIPT);
}

async function project(config: string, skills = ['alpha'], agents = ['reviewer']): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'promptscript-determinism-'));
  directories.push(directory);
  await mkdir(join(directory, '.promptscript'), { recursive: true });
  await writeFile(
    join(directory, 'promptscript.yaml'),
    `version: '1'
targets:
  - claude
  - factory
includePromptScriptSkill: false
${config}`
  );
  for (const skill of skills) await writeSkill(directory, skill);
  await writeFile(join(directory, '.promptscript', 'project.prs'), source(skills, agents));
  return directory;
}

async function addContext(directory: string): Promise<void> {
  const file = join(directory, '.promptscript', 'project.prs');
  const text = await readFile(file, 'utf-8');
  await writeFile(
    file,
    `${text}
@context {
  """
  Code lives in services/*, gateways/*.

  Steps:
  - one
  - two
  """
}
`
  );
}

async function setSource(directory: string, skills: string[], agents: string[]): Promise<void> {
  // Skills in .promptscript/skills are found without a declaration, so a
  // removed skill loses its directory too.
  const skillsRoot = join(directory, '.promptscript', 'skills');
  for (const entry of existsSync(skillsRoot) ? await readdir(skillsRoot) : []) {
    if (!skills.includes(entry)) await rm(join(skillsRoot, entry), { recursive: true });
  }
  await writeFile(join(directory, '.promptscript', 'project.prs'), source(skills, agents));
}

async function compile(directory: string, options: { check?: boolean; target?: string } = {}) {
  process.exitCode = undefined;
  await compileCommand({ cwd: directory, ...options });
  return process.exitCode;
}

/** Every generated file in the project, without the sources, by relative path. */
async function snapshot(directory: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const walk = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      const rel = relative(directory, path);
      if (rel === '.promptscript' || rel === 'promptscript.yaml') continue;
      if (entry.isDirectory()) await walk(path);
      else files.set(rel, await readFile(path, 'utf-8'));
    }
  };
  await walk(directory);
  return files;
}

async function removeGenerated(directory: string): Promise<void> {
  for (const entry of await readdir(directory)) {
    if (entry === '.promptscript' || entry === 'promptscript.yaml') continue;
    await rm(join(directory, entry), { recursive: true, force: true });
  }
}

function outputText(): string {
  const calls = consoleLog.mock.calls as unknown[][];
  return calls.flatMap((call) => call.map(String)).join('\n');
}

beforeEach(() => {
  process.exitCode = undefined;
  consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describe('compile output determinism', () => {
  it('gives byte-identical output for two compiles into an empty directory', async () => {
    const directory = await project('output:\n  markers: static\n  manifest: true\n');

    expect(await compile(directory)).toBeUndefined();
    const first = await snapshot(directory);
    await removeGenerated(directory);
    expect(await compile(directory)).toBeUndefined();
    const second = await snapshot(directory);

    expect([...second.keys()].sort()).toEqual([...first.keys()].sort());
    for (const [path, content] of first) {
      expect(second.get(path), path).toBe(content);
    }
    expect(first.get('CLAUDE.md')).toContain('<!-- PromptScript static | source:');
    expect(first.get('.claude/skills/alpha/SKILL.md')).toContain(
      '# promptscript-generated: static | source:'
    );
    expect(first.has('.promptscript-generated.json')).toBe(true);
  });

  it('uses SOURCE_DATE_EPOCH for timestamp markers', async () => {
    vi.stubEnv('SOURCE_DATE_EPOCH', '1700000000');
    const directory = await project('');

    await compile(directory);

    const claude = await readFile(join(directory, 'CLAUDE.md'), 'utf-8');
    expect(claude).toContain('<!-- PromptScript 2023-11-14T22:13:20.000Z | source:');
  });

  it('writes no marker with markers none and records ownership in the manifest', async () => {
    const directory = await project('output:\n  markers: none\n');

    expect(await compile(directory)).toBeUndefined();

    const files = await snapshot(directory);
    for (const [path, content] of files) {
      expect(content, path).not.toContain('PromptScript static');
      expect(content, path).not.toContain('promptscript-generated:');
      expect(content, path).not.toMatch(/<!-- PromptScript \d/);
    }
    const manifest = JSON.parse(files.get('.promptscript-generated.json') ?? '{}') as {
      files: Record<string, { target?: string }>;
    };
    expect(manifest.files['CLAUDE.md']?.target).toBe('claude');
    expect(manifest.files['.factory/skills/alpha/scripts/run.sh']?.target).toBe('factory');

    // The next compile overwrites files that have no marker but are in the manifest.
    await setSource(directory, ['alpha'], ['reviewer', 'helper']);
    await writeFile(
      join(directory, '.promptscript', 'skills', 'alpha', 'SKILL.md'),
      '---\nname: alpha\ndescription: Skill alpha\n---\n\nUse the new template.\n'
    );
    expect(await compile(directory)).toBeUndefined();
    expect(await readFile(join(directory, '.claude/skills/alpha/SKILL.md'), 'utf-8')).toContain(
      'Use the new template.'
    );
  });
});

describe('skill resource files', () => {
  it('copies templates and scripts byte for byte, without marker or Prettier', async () => {
    const directory = await project('');

    await compile(directory);

    for (const target of ['.claude', '.factory']) {
      const skill = join(directory, target, 'skills', 'alpha');
      expect(await readFile(join(skill, 'templates', 'report.md'), 'utf-8')).toBe(TEMPLATE);
      expect(await readFile(join(skill, 'scripts', 'run.sh'), 'utf-8')).toBe(SCRIPT);
      expect(await readFile(join(skill, 'SKILL.md'), 'utf-8')).toContain(
        '# promptscript-generated:'
      );
    }
  });

  it('updates a changed resource of its own skill without --force', async () => {
    const directory = await project('');
    await compile(directory);

    const changed = '# Report v2\n';
    await writeFile(
      join(directory, '.promptscript', 'skills', 'alpha', 'templates', 'report.md'),
      changed
    );
    expect(await compile(directory)).toBeUndefined();

    expect(
      await readFile(join(directory, '.claude/skills/alpha/templates/report.md'), 'utf-8')
    ).toBe(changed);
  });

  it('keeps agent bodies as written with formatting.postFormat false', async () => {
    const directory = await project('formatting:\n  postFormat: false\n');

    await compile(directory);

    const agent = await readFile(join(directory, '.claude/agents/reviewer.md'), 'utf-8');
    expect(agent).toContain('* first\n* second');
  });

  it('keeps @context text in CLAUDE.md and AGENTS.md as written with formatting.postFormat false', async () => {
    const directory = await project('formatting:\n  postFormat: false\n');
    await addContext(directory);

    await compile(directory);

    for (const file of ['CLAUDE.md', 'AGENTS.md']) {
      const text = await readFile(join(directory, file), 'utf-8');
      expect(text, file).toContain('Code lives in services/*, gateways/*.\n\nSteps:\n- one\n- two');
    }
  });

  it('escapes the glob in @context text by default, never turns it into emphasis', async () => {
    const directory = await project('');
    await addContext(directory);

    await compile(directory);

    for (const file of ['CLAUDE.md', 'AGENTS.md']) {
      const text = await readFile(join(directory, file), 'utf-8');
      expect(text, file).toContain('services/\\*, gateways/\\*');
      expect(text, file).not.toContain('services/_');
    }
  });

  it('normalizes agent bodies for Prettier by default', async () => {
    const directory = await project('');

    await compile(directory);

    const agent = await readFile(join(directory, '.claude/agents/reviewer.md'), 'utf-8');
    expect(agent).toContain('- first\n- second');
  });
});

describe('stale generated files', () => {
  it('removes files of a removed skill and agent', async () => {
    const directory = await project('output:\n  manifest: true\n');
    await compile(directory);
    expect(existsSync(join(directory, '.claude/skills/alpha/scripts/run.sh'))).toBe(true);
    expect(existsSync(join(directory, '.factory/droids/reviewer.md'))).toBe(true);

    await setSource(directory, [], []);
    expect(await compile(directory)).toBeUndefined();

    for (const target of ['.claude', '.factory']) {
      expect(existsSync(join(directory, target, 'skills', 'alpha'))).toBe(false);
    }
    expect(existsSync(join(directory, '.claude/agents/reviewer.md'))).toBe(false);
    expect(existsSync(join(directory, '.factory/droids/reviewer.md'))).toBe(false);
    expect(existsSync(join(directory, 'CLAUDE.md'))).toBe(true);
    const manifest = await readFile(join(directory, '.promptscript-generated.json'), 'utf-8');
    expect(manifest).not.toContain('alpha');
    expect(manifest).not.toContain('reviewer');
  });

  it('keeps a stale file that was edited by hand and reports it', async () => {
    const directory = await project('output:\n  manifest: true\n');
    await compile(directory);
    const edited = join(directory, '.claude/skills/alpha/templates/report.md');
    await writeFile(edited, '# My own notes\n');

    await setSource(directory, [], ['reviewer']);
    await compile(directory);

    expect(await readFile(edited, 'utf-8')).toBe('# My own notes\n');
    expect(existsSync(join(directory, '.claude/skills/alpha/SKILL.md'))).toBe(false);
    expect(outputText()).toContain('Kept stale generated file');
    expect(await compile(directory, { check: true })).toBe(1);
  });

  it('keeps files of other targets when one target is compiled', async () => {
    const directory = await project('output:\n  manifest: true\n');
    await compile(directory);

    await compile(directory, { target: 'claude' });

    expect(existsSync(join(directory, '.factory/skills/alpha/SKILL.md'))).toBe(true);
    const manifest = await readFile(join(directory, '.promptscript-generated.json'), 'utf-8');
    expect(manifest).toContain('.factory/skills/alpha/SKILL.md');
  });

  it('does not write the manifest through a symbolic link', async () => {
    const directory = await project('output:\n  manifest: true\n');
    const elsewhere = join(directory, 'elsewhere.json');
    await writeFile(elsewhere, 'mine\n');
    await symlink(elsewhere, join(directory, '.promptscript-generated.json'));

    await compile(directory);

    expect((await lstat(join(directory, '.promptscript-generated.json'))).isSymbolicLink()).toBe(
      true
    );
    expect(await readFile(elsewhere, 'utf-8')).toBe('mine\n');
    expect(outputText()).toContain('it is a symbolic link');
  });

  it('leaves stale files alone with output.manifest: false', async () => {
    const directory = await project('output:\n  manifest: false\n');
    await compile(directory);

    await setSource(directory, [], []);
    await compile(directory);

    expect(existsSync(join(directory, '.promptscript-generated.json'))).toBe(false);
    expect(existsSync(join(directory, '.claude/skills/alpha/scripts/run.sh'))).toBe(true);
  });
});

describe('prs compile --check', () => {
  it('passes when the output is up to date and writes nothing', async () => {
    const directory = await project('output:\n  markers: static\n  manifest: true\n');
    await compile(directory);
    const before = await snapshot(directory);

    expect(await compile(directory, { check: true })).toBeUndefined();

    expect(await snapshot(directory)).toEqual(before);
    expect(outputText()).toContain('Generated files are up to date');
  });

  it('fails on a changed generated file without touching it', async () => {
    const directory = await project('output:\n  markers: static\n  manifest: true\n');
    await compile(directory);
    const claude = join(directory, 'CLAUDE.md');
    await writeFile(claude, 'edited\n');

    expect(await compile(directory, { check: true })).toBe(1);

    expect(await readFile(claude, 'utf-8')).toBe('edited\n');
  });

  it('fails on a missing generated file', async () => {
    const directory = await project('output:\n  markers: static\n');
    await compile(directory);
    await rm(join(directory, '.claude/skills/alpha/scripts/run.sh'));

    expect(await compile(directory, { check: true })).toBe(1);
    expect(existsSync(join(directory, '.claude/skills/alpha/scripts/run.sh'))).toBe(false);
  });

  it('fails on stale files and keeps them', async () => {
    const directory = await project('output:\n  markers: static\n  manifest: true\n');
    await compile(directory);
    await setSource(directory, [], []);

    expect(await compile(directory, { check: true })).toBe(1);

    expect(existsSync(join(directory, '.claude/skills/alpha/SKILL.md'))).toBe(true);
    expect(outputText()).toContain('Would remove stale generated file');
  });

  it('rewrites timestamp markers when the marker mode becomes static', async () => {
    const directory = await project('');
    await compile(directory);
    await writeFile(
      join(directory, 'promptscript.yaml'),
      `version: '1'
targets:
  - claude
  - factory
includePromptScriptSkill: false
output:
  markers: static
`
    );

    expect(await compile(directory, { check: true })).toBe(1);
    await compile(directory);

    expect(await readFile(join(directory, 'CLAUDE.md'), 'utf-8')).toContain(
      '<!-- PromptScript static |'
    );
    expect(await compile(directory, { check: true })).toBeUndefined();
  });
});

describe('prs compile --check with timestamp markers', () => {
  const HTML = /^<!-- PromptScript .+ -->\n/m;
  const YAML = /^# promptscript-generated: .+\n/m;
  const files = ['CLAUDE.md', '.claude/skills/alpha/SKILL.md'];

  async function compiledAt(epoch: string): Promise<string> {
    vi.stubEnv('SOURCE_DATE_EPOCH', epoch);
    const directory = await project('');
    await compile(directory);
    return directory;
  }

  async function edit(path: string, change: (text: string) => string): Promise<string> {
    const before = await readFile(path, 'utf-8');
    const after = change(before);
    expect(after).not.toBe(before);
    await writeFile(path, after);
    return after;
  }

  it('passes and keeps the files when only the timestamp differs', async () => {
    const directory = await compiledAt('1700000000');
    const before = await snapshot(directory);
    vi.stubEnv('SOURCE_DATE_EPOCH', '1800000000');

    expect(await compile(directory, { check: true })).toBeUndefined();
    expect(await compile(directory)).toBeUndefined();

    expect(await snapshot(directory)).toEqual(before);
  });

  it('rewrites a marker that names the source with backslashes', async () => {
    const directory = await compiledAt('1700000000');
    for (const file of files) {
      await edit(join(directory, file), (text) =>
        text.replace(/(source: )([^|]+)/, (_match, key: string, path: string) => {
          return `${key}${path.replaceAll('/', '\\')}`;
        })
      );
    }

    expect(await compile(directory, { check: true })).toBe(1);
    expect(await compile(directory)).toBeUndefined();
    expect(await compile(directory, { check: true })).toBeUndefined();
  });

  it.each([
    ['a removed marker', (text: string) => text.replace(HTML, '').replace(YAML, '')],
    [
      'an extra marker',
      (text: string) =>
        text.replace(HTML, (line) => line + line).replace(YAML, (line) => line + line),
    ],
    ['a changed source', (text: string) => text.replace(/source: [^|]+/, 'source: other.prs ')],
    ['a changed target', (text: string) => text.replace(/target: \w+/, 'target: other')],
    [
      'a timestamp that is no time',
      (text: string) => text.replace('2023-11-14T22:13:20.000Z', 'static'),
    ],
  ])('fails on %s and writes nothing', async (_name, change) => {
    const directory = await compiledAt('1700000000');

    for (const file of files) {
      const path = join(directory, file);
      const original = await readFile(path, 'utf-8');
      const edited = await edit(path, change);

      expect(await compile(directory, { check: true }), file).toBe(1);
      expect(await readFile(path, 'utf-8')).toBe(edited);
      await writeFile(path, original);
    }
  });

  it('writes the marker again after a hand edit', async () => {
    const directory = await compiledAt('1700000000');
    const path = join(directory, 'CLAUDE.md');
    const original = await readFile(path, 'utf-8');
    await edit(path, (text) => text.replace(/target: \w+/, 'target: other'));

    expect(await compile(directory)).toBeUndefined();

    expect(await readFile(path, 'utf-8')).toBe(original);
  });
});

describe('marker source label', () => {
  const originalCwd = process.cwd();

  afterEach(() => {
    process.chdir(originalCwd);
  });

  async function run(from: string, options: { cwd?: string; check?: boolean }) {
    process.chdir(from);
    process.exitCode = undefined;
    await compileCommand(options);
    return process.exitCode;
  }

  async function nested(): Promise<{ root: string; sub: string }> {
    const root = await project('');
    const sub = join(root, 'sub');
    await mkdir(sub);
    return { root, sub };
  }

  it('passes --cwd from a subdirectory after a compile in the root', async () => {
    const { root, sub } = await nested();
    await run(root, {});

    expect(await run(sub, { cwd: root, check: true })).toBeUndefined();

    const claude = await readFile(join(root, 'CLAUDE.md'), 'utf-8');
    expect(claude).toContain('| source: .promptscript/project.prs |');
  });

  it('passes a check in the root after a compile with --cwd from a subdirectory', async () => {
    const { root, sub } = await nested();
    await run(sub, { cwd: root });

    expect(await run(root, { check: true })).toBeUndefined();
  });

  it('passes a check inside a project compiled with --cwd from above it', async () => {
    const { root } = await nested();
    await run(dirname(root), { cwd: basename(root) });

    expect(await run(root, { check: true })).toBeUndefined();

    const claude = await readFile(join(root, 'CLAUDE.md'), 'utf-8');
    expect(claude).toContain('| source: .promptscript/project.prs |');
  });
});

describe('compile --check and diff --check', () => {
  const originalCwd = process.cwd();

  afterEach(() => {
    process.chdir(originalCwd);
  });

  async function exitCodes(): Promise<{ compile: unknown; diff: unknown }> {
    process.exitCode = undefined;
    await compileCommand({ check: true });
    const compileCode = process.exitCode;
    process.exitCode = undefined;
    await diffCommand({ check: true, pager: false });
    return { compile: compileCode, diff: process.exitCode };
  }

  async function compiled(markers = 'timestamp'): Promise<string> {
    const directory = await project(`output:\n  markers: ${markers}\n`);
    process.chdir(directory);
    process.exitCode = undefined;
    await compileCommand({});
    return directory;
  }

  async function replace(path: string, from: RegExp, to: string): Promise<void> {
    const before = await readFile(path, 'utf-8');
    expect(before).toMatch(from);
    await writeFile(path, before.replace(from, to));
  }

  const TIME = /\d{4}-\d{2}-\d{2}T[\d:.]+Z/;

  it.each(['timestamp', 'static', 'none'])('both pass after a compile with %s', async (markers) => {
    await compiled(markers);

    expect(await exitCodes()).toEqual({ compile: undefined, diff: undefined });
  });

  it.each([
    ['static written as the time', TIME, 'static'],
    ['backslashes in the source', /\.promptscript\//, '.promptscript\\'],
    ['another target', /target: claude/, 'target: other'],
  ])('both fail on %s, and pass after a compile', async (_name, from, to) => {
    const directory = await compiled();
    await replace(join(directory, 'CLAUDE.md'), from, to);

    expect(await exitCodes()).toEqual({ compile: 1, diff: 1 });
    expect(outputText()).toContain('CLAUDE.md');

    process.exitCode = undefined;
    await compileCommand({});
    expect(await exitCodes()).toEqual({ compile: undefined, diff: undefined });
  });

  it('keeps a file with a word as the time until --force', async () => {
    const directory = await compiled();
    await replace(join(directory, 'CLAUDE.md'), TIME, 'false');

    process.exitCode = undefined;
    await compileCommand({});
    expect(await exitCodes()).toEqual({ compile: 1, diff: 1 });

    process.exitCode = undefined;
    await compileCommand({ force: true });
    expect(await exitCodes()).toEqual({ compile: undefined, diff: undefined });
  });

  it('both fail after the config switches from timestamp to static', async () => {
    const directory = await compiled();
    await replace(join(directory, 'promptscript.yaml'), /markers: timestamp/, 'markers: static');

    expect(await exitCodes()).toEqual({ compile: 1, diff: 1 });

    process.exitCode = undefined;
    await compileCommand({});
    expect(await exitCodes()).toEqual({ compile: undefined, diff: undefined });
  });

  it('both fail on a removed marker and name --force', async () => {
    const directory = await compiled();
    await replace(join(directory, 'CLAUDE.md'), /<!-- PromptScript .+\n/, '');
    const errors = vi.mocked(console.error).mock.calls as unknown[][];

    expect(await exitCodes()).toEqual({ compile: 1, diff: 1 });

    const messages = `${outputText()}\n${errors.flat().map(String).join('\n')}`;
    expect(messages).toMatch(/delete (it|them) or run prs compile --force/);

    process.exitCode = undefined;
    await compileCommand({ force: true });
    expect(await exitCodes()).toEqual({ compile: undefined, diff: undefined });
  });

  it('both keep an edited skill resource which mentions a marker', async () => {
    const example = (stamp: string): string =>
      `# Example\n\n\`\`\`markdown\n<!-- PromptScript ${stamp} | source: .promptscript/project.prs | target: claude - do not edit -->\n\`\`\`\n`;
    const directory = await project('');
    process.chdir(directory);
    const resource = join('.promptscript', 'skills', 'alpha', 'templates', 'report.md');
    await writeFile(resource, example('2026-01-01T00:00:00.000Z'));
    process.exitCode = undefined;
    await compileCommand({});
    const copy = join('.claude', 'skills', 'alpha', 'templates', 'report.md');
    await writeFile(copy, example('2026-02-02T00:00:00.000Z'));

    expect(await exitCodes()).toEqual({ compile: 1, diff: 1 });

    process.exitCode = undefined;
    await compileCommand({});
    expect(await readFile(copy, 'utf-8')).toBe(example('2026-02-02T00:00:00.000Z'));

    process.exitCode = undefined;
    await compileCommand({ force: true });
    expect(await exitCodes()).toEqual({ compile: undefined, diff: undefined });

    // A copy which nobody edited follows the source
    await writeFile(resource, example('2026-03-03T00:00:00.000Z'));
    process.exitCode = undefined;
    await compileCommand({});
    expect(await readFile(copy, 'utf-8')).toBe(example('2026-03-03T00:00:00.000Z'));
  });

  it.each(['timestamp', 'static'])(
    'compiles without --force after markers change from none to %s',
    async (markers) => {
      const directory = await compiled('none');
      await replace(join(directory, 'promptscript.yaml'), /markers: none/, `markers: ${markers}`);

      process.exitCode = undefined;
      await compileCommand({});

      expect(process.exitCode).toBeUndefined();
      expect(await readFile(join(directory, 'CLAUDE.md'), 'utf-8')).toContain('<!-- PromptScript ');
      expect(await exitCodes()).toEqual({ compile: undefined, diff: undefined });
    }
  );
});

describe('bundled skill with markers none', () => {
  it('keeps the manifest after the second compile', async () => {
    const directory = await project('output:\n  markers: none\n');
    const config = join(directory, 'promptscript.yaml');
    const text = await readFile(config, 'utf-8');
    await writeFile(
      config,
      text
        .replace('  - claude\n  - factory\n', '  - codex\n')
        .replace('includePromptScriptSkill: false\n', '')
    );
    await compile(directory);
    const manifest = join(directory, '.promptscript-generated.json');
    const first = await readFile(manifest, 'utf-8');
    expect(first).toContain('.agents/skills/promptscript/SKILL.md');

    expect(await compile(directory, { check: true })).toBeUndefined();
    await compile(directory);

    expect(await readFile(manifest, 'utf-8')).toBe(first);
  });
});
