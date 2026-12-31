import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, symlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { diffCommand } from '../commands/diff.js';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';
import {
  compile,
  enterDirectory,
  expectSettled,
  forgetOrigins,
  read,
  skillFile,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const SOURCE = '.promptscript/skills/alpha';
const UNIVERSAL = '.agents/skills/alpha';
const CLAUDE = '.claude/skills/alpha';
const COPIES = [UNIVERSAL, CLAUDE];
const KEPT = `Delete ${UNIVERSAL} if`;

const project = (rest = ''): Promise<void> =>
  write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n${rest}`
  );

/**
 * A compiled project without markers, with the skill alpha in both targets. Its SKILL.md does not
 * declare the resource, so the skill can be read without it.
 */
async function createProject(targets = ['claude', 'codex'], config = ''): Promise<void> {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n${targets.map((name) => `  - ${name}\n`).join('')}` +
      `includePromptScriptSkill: false\noutput:\n  markers: none\n  manifest: true\n${config}`
  );
  await project();
  const declared = 'references:\n  - references/r.md\n';
  await write(`${SOURCE}/SKILL.md`, skillFile('Text.').replace(declared, ''));
  await write(`${SOURCE}/references/r.md`, 'Reference.\n');
  await expectSettled();
}

/** All that the console got since the last call. */
function printed(): string {
  const spies = [console.log, console.warn, console.error].map((spy) => vi.mocked(spy));
  const lines = spies.flatMap((spy) => spy.mock.calls.map((call) => call.join(' ')));
  for (const spy of spies) spy.mockClear();
  return lines.join('\n');
}

/** What is in the files of the universal copy, undefined for one which is not there. */
const contents = (): Promise<Array<string | undefined>> =>
  Promise.all(
    ['SKILL.md', 'references/r.md', 'notes/mine.md'].map((name) =>
      read(`${UNIVERSAL}/${name}`).catch(() => undefined)
    )
  );

const deleteSource = (): Promise<void> => rm(SOURCE, { recursive: true });

/** Move a file or a folder away and leave a link to it, so its content stays the same. */
async function replaceByLink(path: string): Promise<void> {
  await rename(path, 'moved');
  await symlink(resolve('moved'), path);
}

useCompileHooks();

describe('the copy of a deleted skill without markers', () => {
  it.each(['codex', 'openclaw'])('goes from the universal directory: %s', async (target) => {
    await createProject([target]);
    await deleteSource();
    printed();

    expect(await compile()).toBeUndefined();

    expect(printed()).not.toContain('Kept ');
    expect(existsSync('.agents')).toBe(false);
    expect(await read(GENERATED_MANIFEST_FILE)).not.toContain('alpha');
    await expectSettled();
  });

  it('is only listed by a dry run, --check and diff', async () => {
    await createProject();
    await deleteSource();
    printed();

    await compile({ dryRun: true });
    expect(printed()).toContain('Would remove stale generated file');
    expect(await compile({ check: true })).toBe(1);
    printed();
    await diffCommand({ check: true, pager: false });
    expect(printed()).toContain(`${UNIVERSAL}/SKILL.md`);

    for (const copy of COPIES) expect(await read(`${copy}/SKILL.md`)).toContain('Text.');
  });

  it('is not read by a run of another target, which leaves it', async () => {
    await createProject();
    await deleteSource();

    expect(await compile({ target: 'claude' })).toBeUndefined();
    expect(COPIES.map((copy) => existsSync(copy))).toEqual([true, false]);

    expect(await compile()).toBeUndefined();
    expect(existsSync(UNIVERSAL)).toBe(false);
  });

  it('is not read by a build with its own output directory', async () => {
    const builds = 'builds:\n  docs:\n    output: out\n    targets:\n      - claude\n';
    await createProject(['claude', 'codex'], builds);
    await compile({ build: 'docs' });
    expect(existsSync(`out/${CLAUDE}`)).toBe(true);
    await deleteSource();

    expect(await compile({ build: 'docs' })).toBeUndefined();

    expect(existsSync(`out/${CLAUDE}`)).toBe(false);
    expect(existsSync(UNIVERSAL)).toBe(true);
  });

  it('goes when the universal directory is turned off', async () => {
    await createProject();
    await deleteSource();
    await write('promptscript.yaml', `${await read('promptscript.yaml')}universalDir: false\n`);

    await expectSettled();

    for (const copy of COPIES) expect(existsSync(copy), copy).toBe(false);
  });

  it('goes when the source has another name now', async () => {
    await createProject();
    await rename(SOURCE, '.promptscript/skills/beta');
    await write(
      '.promptscript/skills/beta/SKILL.md',
      skillFile('Text.').replace('name: alpha', 'name: beta')
    );

    await expectSettled();

    for (const copy of COPIES) expect(existsSync(copy), copy).toBe(false);
    expect(await read('.agents/skills/beta/SKILL.md')).toContain('Text.');
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      'a checkout with CRLF line endings',
      async () => {
        for (const path of [`${UNIVERSAL}/SKILL.md`, `${UNIVERSAL}/references/r.md`]) {
          await write(path, (await read(path)).replaceAll('\n', '\r\n'));
        }
      },
    ],
    ['a file of the system', () => write(`${UNIVERSAL}/.DS_Store`, 'x')],
    // Git does not record one, so it must not decide
    ['an empty folder', () => mkdir(`${UNIVERSAL}/notes`)],
  ])('goes after %s', async (_, change) => {
    await createProject();
    await deleteSource();
    await change();

    await expectSettled();

    for (const copy of COPIES) expect(existsSync(`${copy}/SKILL.md`), copy).toBe(false);
  });

  // Each of these can be a skill of the user, so nothing of it is deleted
  it.each<[string, () => Promise<unknown>]>([
    ['its SKILL.md', () => write(`${UNIVERSAL}/SKILL.md`, skillFile('Mine.'))],
    ['a resource', () => write(`${UNIVERSAL}/references/r.md`, 'Mine.\n')],
    ['an added file', () => write(`${UNIVERSAL}/notes/mine.md`, 'Mine.\n')],
    ['a deleted resource', () => rm(`${UNIVERSAL}/references/r.md`)],
    ['a resource which is a link now', () => replaceByLink(`${UNIVERSAL}/references/r.md`)],
    ['a folder which is a link now', () => replaceByLink(`${UNIVERSAL}/references`)],
  ])('stays when the user changed %s', async (_, change) => {
    await createProject();
    await deleteSource();
    await change();
    const before = await contents();

    await expectSettled();

    expect(await contents()).toEqual(before);
    expect(existsSync(`${CLAUDE}/SKILL.md`)).toBe(true);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['is missing', () => rm(`${UNIVERSAL}/references/r.md`)],
    ['is a link now', () => replaceByLink(`${UNIVERSAL}/references/r.md`)],
  ])('stays when compile fails because a declared resource %s', async (_, change) => {
    await createProject();
    await write(`${SOURCE}/SKILL.md`, skillFile('Text.'));
    await expectSettled();
    await deleteSource();
    await change();
    const before = await contents();

    expect(await compile()).toBe(1);

    expect(await contents()).toEqual(before);
    expect(existsSync(`${CLAUDE}/SKILL.md`)).toBe(true);
  });

  it('stays with a warning when its folder is a link now', async () => {
    await createProject();
    await deleteSource();
    await replaceByLink(UNIVERSAL);
    const before = await contents();
    printed();

    expect(await compile()).toBeUndefined();

    expect(printed()).toContain(KEPT);
    expect(await contents()).toEqual(before);
    await expectSettled();
  });

  it.each<[string, () => Promise<unknown>]>([
    ['is gone too', () => rm(GENERATED_MANIFEST_FILE)],
    ['of an earlier release records no origin', forgetOrigins],
  ])('stays when the manifest %s', async (_, change) => {
    await createProject();
    await deleteSource();
    await change();

    await expectSettled();

    for (const copy of COPIES) expect(await read(`${copy}/SKILL.md`)).toContain('Text.');
    expect(await read(`${UNIVERSAL}/references/r.md`)).toBe('Reference.\n');
  });

  it.each([
    ['@skills', '@skills { alpha: { description: "Alpha overlay" } }'],
    ['@extend skills.alpha', '@extend skills.alpha { description: "Alpha overlay" }'],
    ['@extend skills', '@extend skills { alpha: { description: "Alpha overlay" } }'],
  ])('stays while %s names the skill without supplying content', async (_name, declaration) => {
    await createProject();
    await write(
      '.promptscript/skills/beta/SKILL.md',
      '---\nname: beta\ndescription: Unreferenced skill\n---\n\nUnreferenced.\n'
    );
    await project(`${declaration}\n`);
    await expectSettled();
    expect(await read(`${CLAUDE}/SKILL.md`)).toContain('Alpha overlay');
    expect(await read('.agents/skills/beta/SKILL.md')).toContain('Unreferenced.');
    await rm('.promptscript/skills', { recursive: true });
    await project(`${declaration.replace('Alpha overlay', 'Retained alpha')}\n`);
    printed();

    expect(await compile()).toBeUndefined();

    expect(printed()).toContain(KEPT);
    for (const target of ['.agents', '.claude']) {
      const skill = await read(`${target}/skills/alpha/SKILL.md`);
      expect(skill).toContain('Retained alpha');
      expect(skill).toContain('Text.');
      expect(await read(`${target}/skills/alpha/references/r.md`)).toContain('Reference.');
      expect(existsSync(`${target}/skills/beta`)).toBe(false);
    }
    await expectSettled();
  });

  it.each([
    ['one imported fragment', false],
    ['two imported fragments', true],
  ])('stays with metadata from %s', async (_, two) => {
    await createProject();
    await write(
      '.promptscript/skills/beta/SKILL.md',
      '---\nname: beta\ndescription: Unreferenced skill\n---\n\nUnreferenced.\n'
    );
    await expectSettled();
    await rm('.promptscript/skills', { recursive: true });
    const writeDescription = async (description: string): Promise<void> => {
      await write(
        '.promptscript/alpha-info.prs',
        '@meta { id: "alpha-info" syntax: "1.0.0" }\n' +
          `@extend skills.alpha { description: "${description}" }\n`
      );
      if (two) {
        await write(
          '.promptscript/alpha-details.prs',
          '@meta { id: "alpha-details" syntax: "1.0.0" }\n' +
            `@extend skills { alpha: { description: "${description}" } }\n`
        );
      }
    };
    await writeDescription('Retained alpha');
    await project('@use ./alpha-info\n' + (two ? '@use ./alpha-details\n' : ''));
    printed();

    const exitCode = await compile();
    const report = printed();
    expect(exitCode, report).toBeUndefined();

    expect(report).toContain(KEPT);
    for (const target of ['.agents', '.claude']) {
      const skill = await read(`${target}/skills/alpha/SKILL.md`);
      expect(skill).toContain('Retained alpha');
      expect(skill.match(/Text\./g)).toHaveLength(1);
      expect(await read(`${target}/skills/alpha/references/r.md`)).toContain('Reference.');
      expect(existsSync(`${target}/skills/beta`)).toBe(false);
    }
    await writeDescription('Updated alpha');

    await expectSettled();

    for (const copy of COPIES) expect(await read(`${copy}/SKILL.md`)).toContain('Updated alpha');
  });

  it.each(['a user edit', 'an older manifest'] as const)(
    'refreshes a recovered copy until it has %s',
    async (change) => {
      await createProject();
      await deleteSource();
      const path = `${UNIVERSAL}/SKILL.md`;
      const description = (text: string): Promise<void> =>
        project(`@extend skills.alpha { description: "${text}" }\n`);
      await description('Retained alpha');
      await expectSettled();
      const recovered = await read(path);

      await description('Updated alpha');
      expect(await compile({ check: true })).toBe(1);
      printed();
      await diffCommand({ check: true, format: 'json', pager: false });
      const report = JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])) as {
        changes: { path: string; kind: string }[];
      };
      expect(report.changes).toContainEqual(expect.objectContaining({ path, kind: 'changed' }));
      expect(await read(path)).toBe(recovered);
      await expectSettled();

      const updated = await read(path);
      expect(updated).toContain('Updated alpha');
      const own = change === 'a user edit' ? updated.replace('Text.', 'User text.') : updated;
      if (change === 'a user edit') {
        await write(path, own);
      } else {
        const manifest = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
          files: Record<string, { recovered?: true }>;
        };
        expect(manifest.files[path]?.recovered).toBe(true);
        delete manifest.files[path]?.recovered;
        await write(GENERATED_MANIFEST_FILE, JSON.stringify(manifest));
      }
      await description('Later alpha');
      await expectSettled();

      expect(await read(path)).toBe(own);
      expect(await read(`${CLAUDE}/SKILL.md`)).toContain('Later alpha');
    }
  );

  it.each(['./alpha-info', './wrapper'])(
    'goes when the import of %s excludes the skill',
    async (path) => {
      await createProject();
      await deleteSource();
      await write(
        '.promptscript/alpha-info.prs',
        '@meta { id: "alpha-info" syntax: "1.0.0" }\n' +
          '@extend skills.alpha { description: "Excluded alpha" }\n'
      );
      await write(
        '.promptscript/wrapper.prs',
        '@meta { id: "wrapper" syntax: "1.0.0" }\n@use ./alpha-info\n'
      );
      await project(`@use ${path}(excludes: ["alpha"])\n`);
      printed();

      expect(await compile()).toBeUndefined();

      expect(printed()).not.toContain(KEPT);
      for (const copy of COPIES) expect(existsSync(copy), copy).toBe(false);
    }
  );

  it.each([
    ['before', '@extend skills.alpha { content: "Replacement." }'],
    ['after', '@extend skills.alpha { content: "Replacement." }'],
    ['after', '@extend skills { alpha: { content: "Replacement." } }'],
    ['before', '@extend skills.alpha {\n  @use ./phase\n}'],
    ['after', '@extend skills.alpha {\n  @use ./phase\n}'],
  ])('ignores a body change %s the metadata extension: %s', async (order, extension) => {
    await createProject();
    await deleteSource();
    await write(
      '.promptscript/phase.prs',
      '@meta { id: "phase" syntax: "1.0.0" }\n' +
        '@skills { phase: { description: "Phase" content: "Phase instructions." } }\n'
    );
    const metadata = '@extend skills.alpha { description: "Retained alpha" }';
    const extensions = order === 'before' ? [extension, metadata] : [metadata, extension];
    await project(extensions.join('\n') + '\n');
    printed();

    expect(await compile()).toBeUndefined();

    expect(printed()).toContain('@extend target "skills.alpha" not found');
    for (const copy of COPIES) {
      const skill = await read(`${copy}/SKILL.md`);
      expect(skill).toContain('Retained alpha');
      expect(skill).toContain('Text.');
      expect(skill).not.toContain('Replacement.');
      expect(skill).not.toContain('Phase instructions.');
      expect(await read(`${copy}/references/r.md`)).toContain('Reference.');
    }
  });

  it.each([
    { extension: '@extend skills.alpha { content: "Replacement." }', declaresBeta: false },
    {
      extension:
        '@extend skills { alpha: { content: "Replacement." } beta: { content: "Updated beta." } }',
      declaresBeta: true,
    },
  ])('ignores a body change after an imported metadata extension: $extension', async (test) => {
    await createProject();
    await deleteSource();
    await write(
      '.promptscript/alpha-info.prs',
      '@meta { id: "alpha-info" syntax: "1.0.0" }\n' +
        '@extend skills.alpha { description: "Retained alpha" }\n'
    );
    const beta = test.declaresBeta
      ? '@skills { beta: { description: "Declared beta" content: "Original beta body." } }\n'
      : '';
    await project(`@use ./alpha-info\n${beta}${test.extension}\n`);
    printed();

    const exitCode = await compile();
    const report = printed();

    expect(exitCode, report).toBeUndefined();
    expect(report).toContain('@extend target "skills.alpha" not found');
    for (const copy of COPIES) {
      const skill = await read(`${copy}/SKILL.md`);
      expect(skill).toContain('Retained alpha');
      expect(skill).toContain('Text.');
      expect(skill).not.toContain('Replacement.');
      expect(await read(`${copy}/references/r.md`)).toContain('Reference.');
    }
    if (test.declaresBeta) {
      expect(await read('.claude/skills/beta/SKILL.md')).toContain('Updated beta.');
    }
  });

  it.each([
    ['@extend skills.alpha', '@extend skills.alpha { content: "Replacement." }'],
    ['@extend skills', '@extend skills { alpha: { content: "Replacement." } }'],
  ])('goes while %s replaces the body of the skill', async (_name, extension) => {
    await createProject();
    await project(`${extension}\n`);
    await expectSettled();
    expect(await read(`${CLAUDE}/SKILL.md`)).toContain('Replacement.');
    await deleteSource();

    await expectSettled();

    for (const copy of COPIES) expect(existsSync(copy), copy).toBe(false);
  });
});

describe('a skill source moved over its copy without markers', () => {
  async function move(): Promise<void> {
    await rm(UNIVERSAL, { recursive: true });
    await rename(SOURCE, UNIVERSAL);
  }

  // Nothing in the files tells it from the copy of a deleted skill
  it('goes when all its files are the same as the generated ones', async () => {
    await createProject();
    await move();

    await compile();

    for (const copy of COPIES) expect(existsSync(copy), copy).toBe(false);
  });

  it('stays when it is moved after a compile without it', async () => {
    await createProject();
    await rename(SOURCE, 'aside');
    await compile();
    await mkdir('.agents/skills', { recursive: true });
    await rename('aside', UNIVERSAL);

    await expectSettled();

    for (const copy of COPIES) expect(await read(`${copy}/SKILL.md`)).toContain('Text.');
  });

  it('stays when it is moved into a folder beside its copy', async () => {
    await createProject();
    await mkdir('.agents/skills/group');
    await rename(SOURCE, '.agents/skills/group/alpha');

    await expectSettled();

    for (const copy of COPIES) expect(await read(`${copy}/SKILL.md`)).toContain('Text.');
  });
});

describe('a skill of the user in a deeper folder of the universal directory', () => {
  it('is read there, and not from its unedited copy', async () => {
    const source = '.agents/skills/group/beta/SKILL.md';
    const beta = (text: string): string => `---\nname: beta\ndescription: Beta\n---\n\n${text}\n`;
    await createProject();
    for (const text of ['First.', 'Second.']) {
      await write(source, beta(text));

      await expectSettled();

      for (const target of ['.agents', '.claude']) {
        expect(await read(`${target}/skills/beta/SKILL.md`)).toContain(text);
      }
    }
  });
});
