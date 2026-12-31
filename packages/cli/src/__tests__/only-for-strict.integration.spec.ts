import { existsSync } from 'node:fs';
import { mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { checkCommand } from '../commands/check.js';
import { validateCommand } from '../commands/validate.js';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

useCompileHooks();

async function project(targets: string[], source: string, config = ''): Promise<void> {
  await enterDirectory();
  const list = targets.map((name) => `  - ${name}\n`).join('');
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.8.0'\nincludePromptScriptSkill: false\ntargets:\n${list}${config}`
  );
  await write('.promptscript/project.prs', `@meta { id: "t" syntax: "1.8.0" }\n${source}\n`);
}

async function validate(options: Parameters<typeof validateCommand>[0]): Promise<unknown> {
  process.exitCode = undefined;
  await validateCommand(options);
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

const skill = (list: string): string =>
  `@skills { s: { description: "S" content: "Do." onlyFor: ${list} } }`;
/** This version writes its skills to the folder of Codex */
const CURSOR = 'cursor:\n      version: full';
const SKILL_FILE = '.agents/skills/s/SKILL.md';

describe('--strict with onlyFor', () => {
  it('fails before a write when a left-out target reads the file', async () => {
    await project(['codex', CURSOR], skill('["codex"]'));

    expect(await compile({ strict: true })).toBe(1);
    expect(existsSync(SKILL_FILE)).toBe(false);
    expect(await compile()).toBeUndefined();
    expect(existsSync(SKILL_FILE)).toBe(true);
  });

  it('fails when a target reads the file which its includeSkills leaves out', async () => {
    await project(['codex', `${CURSOR}\n      includeSkills: false`], skill('["codex"]'));

    expect(await compile({ strict: true })).toBe(1);
    expect(existsSync(SKILL_FILE)).toBe(false);
  });

  it('fails when only one target is compiled and another one reads the file', async () => {
    await project(['codex', CURSOR], skill('["codex"]'));

    expect(await compile({ strict: true, target: 'codex' })).toBe(1);
    expect(existsSync(SKILL_FILE)).toBe(false);
    expect(await compile({ target: 'codex' })).toBeUndefined();
    expect(
      vi.mocked(console.log).mock.calls.join() + vi.mocked(console.warn).mock.calls.join()
    ).toContain(`'cursor' reads '${SKILL_FILE}' too`);
  });

  it('fails in compile and validate when no configured target gets the entry', async () => {
    await project(['claude'], skill('["codex"]'));

    expect(await compile({ strict: true })).toBe(1);
    expect(await validate({ strict: true })).toBe(1);
    expect(await validate({})).toBeUndefined();
  });

  it('passes when the list fits', async () => {
    await project(['codex', CURSOR], skill('["codex", "cursor"]'));

    expect(await compile({ strict: true })).toBeUndefined();
    expect(await validate({ strict: true })).toBeUndefined();
  });
});

describe('onlyFor with the config', () => {
  it('stops a required guard which does not reach a configured target', async () => {
    await project(
      ['claude', 'cursor'],
      '@guards { g: { applyTo: ["a/**"] content: "G." onlyFor: ["claude"] } }',
      'validation:\n  requiredGuards: [g]\n'
    );

    expect(await compile()).toBe(1);
    expect(await validate({})).toBe(1);
  });

  it('checks each entry with the targets of its builds', async () => {
    const guards = (list: string): string =>
      `@meta { id: "t" syntax: "1.8.0" }
@guards { g: { applyTo: ["a/**"] content: "G." onlyFor: ["${list}"] } }`;
    await enterDirectory();
    await write(
      'promptscript.yaml',
      `id: t
syntax: '1.8.0'
validation:
  requiredGuards: [g]
builds:
  dev: { targets: [claude] }
  docs: { entry: docs.prs, targets: [cursor] }
`
    );
    await write('.promptscript/project.prs', guards('claude'));
    await write('docs.prs', guards('cursor'));

    expect(await validate({})).toBeUndefined();
    expect(await validate({ files: ['docs.prs'] })).toBeUndefined();
    await checkCommand({});
    expect(process.exitCode).toBeUndefined();

    await write('docs.prs', guards('claude'));
    expect(await validate({ files: ['docs.prs'] })).toBe(1);
    await checkCommand({});
    expect(process.exitCode).toBe(1);
    process.exitCode = undefined;
  });

  /** A project with two entries, whose folder also has a second path over a link. */
  async function linkedProject(entries: (link: string) => string): Promise<void> {
    await enterDirectory();
    const folder = process.cwd();
    await mkdir('real');
    await symlink(join(folder, 'real'), join(folder, 'link'));
    process.chdir('real');
    await write(
      'promptscript.yaml',
      `id: t\nsyntax: '1.8.0'\nvalidation: { requiredGuards: [g] }\n${entries(join(folder, 'link'))}`
    );
    await write(
      'docs.prs',
      `@meta { id: "t" syntax: "1.8.0" }
@guards { g: { applyTo: ["a/**"] content: "G." onlyFor: ["claude"] } }`
    );
  }

  it.each<[string, (link: string) => string, number | undefined]>([
    [
      'the default entry',
      (link) =>
        `input: { entry: '${link}/docs.prs' }\ntargets: [cursor]\nbuilds: { dev: { entry: docs.prs, targets: [claude] } }`,
      1,
    ],
    [
      'the entry of a build',
      (link) =>
        `targets: [cursor]\nbuilds: { dev: { entry: '${link}/docs.prs', targets: [claude] } }`,
      undefined,
    ],
  ])('finds the targets when a link leads to %s', async (_name, entries, code) => {
    await linkedProject(entries);

    expect(await validate({ files: ['docs.prs'] })).toBe(code);
    // The top level of the second config has no file for its default entry, which is an error too
    if (code === undefined)
      await write(
        '.promptscript/project.prs',
        '@meta { id: "t" syntax: "1.8.0" }\n@guards { g: { applyTo: ["a/**"] content: "G." } }'
      );
    await checkCommand({});
    expect(process.exitCode).toBe(code);
    process.exitCode = undefined;
  });

  it.each([
    ['a build', 'targets: [claude]\nbuilds: { dev: { targets: [{}] } }'],
    ['the top level', 'targets: [{}]\nbuilds: { docs: { entry: docs.prs, targets: [cursor] } }'],
    ['no build', 'targets: [claude]\nbuilds: { dev: null }'],
  ])('validates without onlyFor as before with a wrong target in %s', async (_name, config) => {
    const source = '@meta { id: "t" syntax: "1.8.0" }\n@identity { """You.""" }\n';
    await enterDirectory();
    await write('promptscript.yaml', `id: t\nsyntax: '1.8.0'\n${config}\n`);
    await write('.promptscript/project.prs', source);
    await write('docs.prs', source);

    expect(await validate({})).toBeUndefined();
    expect(await validate({ files: ['docs.prs'] })).toBeUndefined();
    vi.mocked(console.log).mockClear();
    await checkCommand({});
    expect(process.exitCode).toBe(1);
    process.exitCode = undefined;
    expect(vi.mocked(console.log).mock.calls.join()).toContain('Project resolution: Syntax');
  });

  it('only warns about a list without effect in an older syntax', async () => {
    await project(['claude'], '');
    await write(
      '.promptscript/project.prs',
      `@meta { id: "t" syntax: "1.7.0" }\n${skill('["codex"]')}\n`
    );

    expect(await compile({ strict: true })).toBeUndefined();
  });

  it('stops a required guard which a target outside the config does not get', async () => {
    const config = 'validation:\n  requiredGuards: [g]\n';
    const source = (list: string): string =>
      `@guards { g: { applyTo: ["a/**"] content: "G." ${list} } }`;
    await project(['claude'], source('onlyFor: ["claude"]'), config);

    expect(await compile()).toBeUndefined();
    expect(await compile({ target: 'cursor' })).toBe(1);
    await project(['claude'], source(''), config);
    expect(await compile({ target: 'cursor', strict: true })).toBeUndefined();
  });

  it('passes with an agent which the config leaves out for the target', async () => {
    await project(
      ['claude:\n      version: full', `${CURSOR}\n      excludeAgents: [a]`],
      `@agents { a: { description: "A" content: "Act" skills: ["s"] } }\n${skill('"claude"')}`
    );

    expect(await compile({ strict: true })).toBeUndefined();
    expect(await validate({ strict: true })).toBeUndefined();
  });

  it('stops a guard which an extended config requires', async () => {
    await project(
      ['claude', 'cursor'],
      '@guards { g: { applyTo: ["a/**"] content: "G." onlyFor: ["claude"] } }',
      'extends: ./company.yaml\n'
    );
    await write(
      'company.yaml',
      `id: company\nsyntax: '1.8.0'\ntargets: [claude]\nvalidation:\n  requiredGuards: [g]\n`
    );

    expect(await compile()).toBe(1);
    expect(await validate({})).toBe(1);
    // The rule is about the configured targets, not about the one of this run
    expect(await compile({ target: 'claude' })).toBe(1);
  });

  it('limits a skill which only has a SKILL.md', async () => {
    await project(['claude', 'codex'], '@skills { found: { onlyFor: ["codex"] } }');
    await write(
      '.promptscript/skills/found/SKILL.md',
      '---\nname: found\ndescription: Found\n---\n\nFound text.\n'
    );

    expect(await compile({ strict: true })).toBeUndefined();
    expect(await read('.agents/skills/found/SKILL.md')).toContain('Found text.');
    expect(existsSync('.claude/skills/found/SKILL.md')).toBe(false);
  });
});

describe('a skill of a registry with a sealed onlyFor', () => {
  it.each([
    ['another list', 'only-for: [claude]\n', 1],
    ['no list', '', undefined],
    ['the same name', 'only-for: codex\n', undefined],
  ])('and an own SKILL.md with %s', async (_name, fields, code) => {
    await project(['claude', 'codex'], '@use @co/base', 'registry:\n  path: ./registry\n');
    await write(
      'registry/@co/base.prs',
      '@meta { id: "@co/base" syntax: "1.8.0" }\n' +
        '@skills { found: { description: "F" onlyFor: ["codex"] sealed: ["onlyFor"] } }\n'
    );
    await write(
      '.promptscript/skills/found/SKILL.md',
      `---\nname: found\ndescription: F\n${fields}---\n\nOwn text.\n`
    );

    expect(await compile()).toBe(code);
    expect(existsSync('.claude/skills/found/SKILL.md')).toBe(false);
    expect(existsSync('.agents/skills/found/SKILL.md')).toBe(code === undefined);
  });
});

describe('only-for in the frontmatter of a found file', () => {
  const BASE = '.promptscript';
  const found = (fields: string, body = 'Found text.'): string =>
    `---\nname: found\ndescription: Found\n${fields}---\n\n${body}\n`;
  const CLAUDE = '.claude/skills/found/SKILL.md';
  const CODEX = '.agents/skills/found/SKILL.md';

  it.each([
    ['a flow list', 'only-for: [claude]\n'],
    ['a block list', 'only-for:\n  - claude\n'],
    ['a comment in a block list', 'only-for:\n# why\n  - claude\nlicense: MIT\n'],
    ['a block list in the first column', 'only-for:\n- claude\nlicense: MIT\n'],
    ['one name', 'license: MIT\nonly-for: claude\n'],
    ['a key which starts with a dash below it', 'only-for: [claude]\n-x: Hello\nlicense: MIT\n'],
  ])('limits a skill with %s and does not write the field', async (_name, fields) => {
    await project(['claude', 'codex'], '');
    await write(`${BASE}/skills/found/SKILL.md`, found(fields));

    expect(await compile({ strict: true })).toBeUndefined();
    const written = await read(CLAUDE);
    expect(written).toContain('Found text.');
    expect(written).not.toMatch(/only-for|onlyFor|- claude|# why/);
    expect(written.includes('license: MIT')).toBe(fields.includes('MIT'));
    expect(existsSync(CODEX)).toBe(false);
  });

  it('limits an agent and a command', async () => {
    await project(['claude', 'opencode'], '');
    for (const folder of ['agents', 'commands']) {
      await write(`${BASE}/${folder}/found.md`, found('only-for: [claude]\n'));
    }

    expect(await compile({ strict: true })).toBeUndefined();
    for (const folder of ['agents', 'commands']) {
      expect(await read(`.claude/${folder}/found.md`)).toContain('Found text.');
      expect(await read(`.claude/${folder}/found.md`)).not.toContain('only-for');
      expect(existsSync(`.opencode/${folder}/found.md`)).toBe(false);
    }
  });

  it.each([
    ['a quoted key', '"only-for": [claude]\n'],
    ['a space before the colon', 'only-for : [claude]\n'],
  ])('limits files which are not valid YAML, with %s', async (_name, fields) => {
    await project(['claude', 'opencode'], '');
    for (const folder of ['agents', 'commands']) {
      await write(
        `${BASE}/${folder}/found.md`,
        `---\nname: found\ndescription: Use when: yes\n${fields}---\n\nFound text.\n`
      );
    }

    expect(await compile()).toBeUndefined();
    for (const folder of ['agents', 'commands']) {
      expect(await read(`.claude/${folder}/found.md`)).toContain('Found text.');
      expect(existsSync(`.opencode/${folder}/found.md`)).toBe(false);
    }
  });

  it('writes a file as it is with an older syntax version', async () => {
    await project(['claude', 'codex'], '@skills { found: { onlyFor: ["codex"] } }');
    for (const path of ['promptscript.yaml', `${BASE}/project.prs`]) {
      await write(path, (await read(path)).replace('1.8.0', '1.7.0'));
    }
    await write(`${BASE}/skills/found/SKILL.md`, found('only-for: 5\n'));

    expect(await compile()).toBeUndefined();
    expect(await read(CLAUDE)).toContain('only-for: 5');
    expect(await read(CODEX)).toContain('Found text.');
  });

  it('uses the list of the .prs file when both have one', async () => {
    await project(['claude', 'codex'], '@skills { found: { onlyFor: ["codex"] } }');
    await write(`${BASE}/skills/found/SKILL.md`, found('only-for: [claude]\n'));

    expect(await compile()).toBeUndefined();
    expect(existsSync(CLAUDE)).toBe(false);
    expect(await read(CODEX)).not.toContain('only-for');
  });

  it.each([
    ['keeps the list of a shared skill when the own file has none', '', CLAUDE, CODEX],
    ['takes the list of the own file', 'only-for: [codex]\n', CODEX, CLAUDE],
  ])('%s', async (_name, fields, has, hasNot) => {
    await project(['claude', 'codex'], '@use ./shared/found/SKILL.md');
    await write(`${BASE}/shared/found/SKILL.md`, found('only-for: [claude]\n', 'Shared text.'));
    await write(`${BASE}/skills/found/SKILL.md`, found(fields));

    expect(await compile()).toBeUndefined();
    expect(await read(has)).toContain('Found text.');
    expect(existsSync(hasNot)).toBe(false);
  });

  it.each([
    ['a field without a name', 'only-for:\n'],
    ['a wrong name', 'only-for: [cluade]\n'],
    ['a number', 'only-for: 5\n'],
  ])('fails for %s instead of writing it for every target', async (_name, fields) => {
    for (const path of ['skills/found/SKILL.md', 'agents/found.md', 'commands/found.md']) {
      await project(['claude', 'codex'], '');
      await write(`${BASE}/${path}`, found(fields));

      expect(await compile()).toBe(1);
    }
  });
});
