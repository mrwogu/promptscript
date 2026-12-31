import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectPlaceOf } from './project-place.js';
import { openFileResult, type ResolvedEntry } from './open-file-result.js';
import { whoSet, whoSetText } from './who-set.js';
import { createEditorResolver } from '@promptscript/resolver';
import { readProjectSettings } from './project-settings.js';
import { resolveProject, type ProjectResult } from './resolve-project.js';

/** The origin of a file in a copy of a repository. */
const repositoryOf = (path: string): object => ({
  kind: 'repository',
  repository: { addresses: ['https://me:word@example.com/r'], path },
});

const META = '@meta { id: "t" syntax: "1.6.0" }\n';

describe('resolving a project', () => {
  let base: string;
  let root: string;

  beforeEach(() => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-resolve-')));
    root = join(base, 'work');
    mkdirSync(root);
  });

  afterEach(() => {
    rmSync(base, { recursive: true, force: true });
  });

  function write(files: Record<string, string>): void {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
  }

  function resolve(
    files: Record<string, string>,
    texts: Record<string, string> = {}
  ): Promise<ProjectResult> {
    write(files);
    const open = Object.entries(texts).map(([name, text]) => [join(root, name), text] as const);
    const place = projectPlaceOf(join(root, 'main.prs'), [root])!;
    return resolveProject({ place, texts: new Map(open) }, readProjectSettings);
  }

  it('should read the files of all entries', async () => {
    const result = await resolve({
      'promptscript.yaml': 'builds: { a: { entry: main.prs }, b: { entry: other.prs } }',
      'main.prs': `${META}@use ./part\n`,
      'other.prs': META,
      'part.prs': META,
    });

    expect(result.errors).toEqual([]);
    expect([...result.sources].sort((a, b) => a.localeCompare(b))).toEqual(
      ['main.prs', 'other.prs', 'part.prs'].map((name) => join(root, name))
    );
    expect(result).toMatchObject({ unverified: [], isComplete: true });
  });

  it('should use the unsaved text, and say an error of two entries once', async () => {
    const result = await resolve(
      {
        'promptscript.yaml': 'builds: { a: { entry: main.prs }, b: { entry: other.prs } }',
        'main.prs': `${META}@use ./part\n`,
        'other.prs': `${META}@use ./part\n`,
        'part.prs': META,
      },
      { 'part.prs': `${META}\n@use ./missing\n` }
    );

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toContain('missing.prs');
  });

  it('should see a file which was added since the last call', async () => {
    const files = { 'promptscript.yaml': 'input: { entry: main.prs }', 'main.prs': '' };
    const main = { ...files, 'main.prs': `${META}@use ./part\n` };

    expect((await resolve(main)).errors).toHaveLength(1);
    expect((await resolve({ 'part.prs': META })).errors).toEqual([]);
  });

  describe('about an open file', () => {
    const CONFIG = 'input: { entry: main.prs }';

    /** What the project says about main.prs. */
    async function about(text: string, files: Record<string, string> = {}, config = CONFIG) {
      const result = await resolve(
        { 'main.prs': META, 'promptscript.yaml': config, ...files },
        { 'main.prs': META + text }
      );
      return result.files.get(join(root, 'main.prs'))!;
    }

    it('should tell the place of a missing file, without a path of the disk', async () => {
      const { findings } = await about('@use ./missing\n');

      expect(findings).toEqual([
        {
          code: 'PS2001',
          severity: 1,
          range: { start: { line: 1, character: 5 }, end: { line: 1, character: 14 } },
          message: expect.stringContaining('Cannot read "./missing"') as string,
        },
      ]);
      expect(findings[0]?.message).not.toContain(root);
    });

    it('should tell an @extend without a target', async () => {
      const { findings } = await about('@use ./part\n@extend standards.code { a: 1 }\n', {
        'part.prs': META,
      });

      expect(findings).toMatchObject([
        { severity: 2, range: { start: { line: 2, character: 0 } } },
      ]);
      expect(findings[0]?.message).toContain('"standards.code" not found');
    });

    it('should not tell it when a file is missing, which can have the target', async () => {
      const { findings } = await about('@use ./missing\n@extend standards.code { a: 1 }\n');

      expect(findings.map(({ code }) => code)).toEqual(['PS2001']);
    });

    it('should tell a missing file of a registry folder only when nothing can add it', async () => {
      const files = { 'registry/@core/base.prs': META };
      const incomplete = `${CONFIG}\nextends: ./base.yaml`;

      const known = await about('@use @core/missing\n', files);
      const alias = await about('@use @company/missing\n', files);
      const unknown = await about('@use @core/missing\n', files, incomplete);

      expect(known.findings.map(({ code }) => code)).toEqual(['PS2001']);
      expect(alias.findings).toEqual([]);
      expect(unknown.findings).toEqual([]);
    });

    it('should lead to the file of a registry and to the skills of a folder', async () => {
      const skill = (name: string): string => `---\nname: ${name}\ndescription: d\n---\nText\n`;
      const { imports, findings } = await about('@use @core/base\n@use ./all\n@use ./all/one\n', {
        'registry/@core/base.prs': META,
        'all/one/SKILL.md': skill('one'),
        'all/two/SKILL.md': skill('two'),
        'all/none/other.txt': 'x',
      });

      const one = join(root, 'all/one/SKILL.md');
      expect(findings).toEqual([]);
      expect(imports).toEqual([
        { raw: '@core/base', targets: [join(root, 'registry/@core/base.prs')], isVerified: true },
        { raw: './all', targets: [one, join(root, 'all/two/SKILL.md')], isVerified: true },
        { raw: './all/one', targets: [one], isVerified: true },
      ]);
    });

    it.each([
      ['a repository', { kind: 'repository', repository: { addresses: [], path: 'a' } }],
      ['a Git registry', { kind: 'registry', path: 'a', repository: { addresses: [], path: 'a' } }],
      ['an unknown place', undefined],
    ])('should tell that nobody verified a copy of %s', async (_, origin) => {
      const { files } = await resolve(
        {
          'promptscript.yaml': CONFIG,
          'main.prs': `${META}@use ./part\n`,
          'part.prs': META,
        },
        { 'main.prs': META }
      );
      const file = join(root, 'main.prs');
      const place = projectPlaceOf(file, [root])!;
      const entry = {
        result: {
          errors: [],
          imports: { targetOf: () => join(root, 'part.prs') },
          origins: { of: () => origin },
        },
        warnings: [],
      } as unknown as ResolvedEntry;

      const settings = await readProjectSettings(place);
      const { imports } = openFileResult(file, '@use @acme/a\n', [entry], place, settings);

      expect(files.get(file)?.imports).toEqual([]);
      expect(imports).toMatchObject([{ raw: '@acme/a', isVerified: false }]);
    });
  });

  describe('who sets a value', () => {
    const CONFIG = 'input: { entry: main.prs }';
    const BASE = `${META}@standards {\n  code: "a"\n  deep: { x: 1, y: 1 }\n}\n`;

    /** What the hover says about each field of a file, by its name. */
    async function told(
      name: string,
      files: Record<string, string>,
      config = CONFIG
    ): Promise<Record<string, string>> {
      const result = await resolve(
        { 'promptscript.yaml': config, 'base.prs': BASE, ...files },
        { [name]: files[name] ?? BASE }
      );
      const text = files[name] ?? BASE;
      return Object.fromEntries(
        result.files
          .get(join(root, name))!
          .whoSet.map((found) => [text.slice(found.start, found.end), whoSetText(found)])
      );
    }

    it('should tell what a value replaces, but not for merged values', async () => {
      const main = `${META}@inherit ./base\n@standards {\n  code: "b"\n  deep: { x: 2 }\n  own: "c"\n}\n`;

      expect(await told('main.prs', { 'main.prs': main })).toEqual({
        code: '**Set here.** It replaces `base.prs:3`.',
        x: '**Set here.** It replaces `base.prs:4`.',
      });
    });

    it('should tell which place wins', async () => {
      const main = `${META}@use ./base\n@standards { code: "b" }\n@extend standards { code!: "c" }\n`;

      expect(await told('base.prs', { 'main.prs': main })).toEqual({
        code: '**Not used here.** The value comes from `main.prs:4`.',
      });
    });

    it('should name the last replaced place first, and only some of many', async () => {
      const extend = (value: number): string => `@extend standards { code!: "${value}" }\n`;
      const main = `${META}@use ./base\n${[1, 2, 3, 4, 5, 6].map(extend).join('')}@extend standards { "code"!: "7" }\n`;

      expect(await told('main.prs', { 'main.prs': main })).toMatchObject({
        '"code"':
          '**Set here.** It replaces `main.prs:8`, `main.prs:7`, `main.prs:6`, `main.prs:5`, `main.prs:4` and 2 more.',
      });
    });

    it('should never have a value', async () => {
      const base = `${META}@standards {\n  code: "https://user:pass@example.com/x"\n  token: "sk-old"\n}\n`;
      const main = `${META}@inherit ./base\n@standards {\n  code: "https://me:word@example.com"\n  token: "sk-new"\n}\n`;

      const all = await told('main.prs', { 'main.prs': main, 'base.prs': base });

      expect(all).toEqual({
        code: '**Set here.** It replaces `base.prs:3`.',
        token: '**Set here.** It replaces `base.prs:4`.',
      });
    });

    it('should tell nothing when it is not sure', async () => {
      const main = `${META}@inherit ./base\n@standards {\n  code: "b"\n}\n`;
      const other = `${META}@inherit ./base\n`;
      const both = 'builds: { a: { entry: main.prs }, b: { entry: other.prs } }';

      const entries = await told('base.prs', { 'main.prs': main, 'other.prs': other }, both);
      const missing = await told('main.prs', { 'main.prs': `${main}@use ./missing\n` });
      const config = await told('main.prs', { 'main.prs': main }, `${CONFIG}\nextends: ./x.yaml`);

      expect([entries, missing, config]).toEqual([{}, {}, {}]);
    });

    it.each([
      ['a repository', repositoryOf('base/a.prs'), '`base/a.prs:3` of a repository (not verified)'],
      ['an unknown place', undefined, undefined],
      ['a path with a login', repositoryOf('https:/me:word@host/a.prs'), undefined],
      ['a path with Markdown', repositoryOf('a`[x](y).prs'), undefined],
    ])('should not say more than the path in the repository: %s', async (_, origin, shown) => {
      const main = `${META}@inherit ./base\n@standards {\n  code: "b"\n}\n`;
      write({ 'promptscript.yaml': CONFIG, 'main.prs': main, 'base.prs': BASE });
      const file = join(root, 'main.prs');
      const result = await createEditorResolver({
        registryPath: join(root, 'registry'),
        localPath: join(root, '.promptscript'),
        projectRoot: root,
      }).resolve(file);
      const origins = {
        of: (path: string) => (path === file ? { kind: 'local', path: 'main.prs' } : origin),
      } as unknown as typeof result.origins;

      const found = whoSet(file, main, [{ ...result, origins }], projectPlaceOf(file, [root])!);

      expect(found.map(({ replaced }) => replaced)).toEqual(shown ? [[shown]] : []);
    });
  });

  it.skipIf(process.platform === 'win32')(
    'should not read an entry which leads out of the workspace',
    async () => {
      writeFileSync(join(base, 'other.prs'), `${META}@use ./missing\n`);
      symlinkSync(join(base, 'other.prs'), join(root, 'main.prs'));

      const result = await resolve({ 'promptscript.yaml': 'input: { entry: main.prs }' });

      expect(result).toMatchObject({ sources: [], errors: [] });
    }
  );
});
