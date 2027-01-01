import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectPlaceOf } from './project-place.js';
import type { MachineConfig } from './machine-config.js';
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
    texts: Record<string, string> = {},
    machine: Partial<MachineConfig> = {}
  ): Promise<ProjectResult> {
    write(files);
    const open = Object.entries(texts).map(([name, text]) => [join(root, name), text] as const);
    const place = projectPlaceOf(join(root, 'main.prs'), [root])!;
    return resolveProject(
      {
        place,
        texts: new Map(open),
        machine: {
          cacheDir: join(base, 'cache'),
          replacesConfig: false,
          addsRegistries: false,
          ...machine,
        },
      },
      readProjectSettings
    );
  }

  it('should not read the local registry folder in the place of a Git registry', async () => {
    const text = `${META}@use ./missing\n`;

    const { sources, files } = await resolve(
      {
        'promptscript.yaml':
          'input: { entry: main.prs }\nregistry: { git: { url: https://github.com/a/b } }',
        'main.prs': `${META}@use @core/base\n`,
        'registry/@core/base.prs': text,
      },
      { 'registry/@core/base.prs': text }
    );

    expect(sources).not.toContain(join(root, 'registry/@core/base.prs'));
    expect(files.size).toBe(0);
  });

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

  it('should say nothing about a registry file which is deleted while the project is resolved', async () => {
    const name = 'registry/@core/base.prs';
    const files = {
      'promptscript.yaml': 'input: { entry: main.prs }',
      'main.prs': `${META}@use @core/base\n`,
      [name]: META,
      'registry/.git/HEAD': 'x',
    };
    const before = await resolve(files, { [name]: META });
    /** The open files. They are read when all entries are resolved, and the file is gone then. */
    class DeletedLater extends Map<string, string> {
      override [Symbol.iterator](): MapIterator<[string, string]> {
        rmSync(join(root, name));
        return super[Symbol.iterator]();
      }
    }
    const texts = new DeletedLater();
    texts.set(join(root, name), META);

    const after = await resolveProject(
      {
        place: projectPlaceOf(join(root, 'main.prs'), [root])!,
        texts,
        machine: { cacheDir: join(base, 'cache'), replacesConfig: false, addsRegistries: false },
      },
      readProjectSettings
    );

    expect([...before.files.keys()]).toEqual([join(root, name)]);
    expect([...after.files.keys()]).toEqual([]);
    expect(after.errors).toEqual([]);
  });

  describe('about an open file', () => {
    const CONFIG = 'input: { entry: main.prs }';

    /** What the project says about main.prs. */
    async function about(
      text: string,
      files: Record<string, string> = {},
      config = CONFIG,
      machine: Partial<MachineConfig> = {}
    ) {
      const result = await resolve(
        { 'main.prs': META, 'promptscript.yaml': config, ...files },
        { 'main.prs': META + text },
        machine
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

    it.each([{ addsRegistries: true }, { replacesConfig: true }])(
      'should say nothing about a name which another config can decide: %o',
      async (machine) => {
        const files = { 'registry/@core/base.prs': META };
        const text = '@use @core/base\n@extend standards.code { a: 1 }\n';

        const missing = await about('@use @core/missing\n', files, CONFIG, machine);
        const known = await about(text, files, CONFIG, machine);

        expect(missing.findings).toEqual([]);
        expect(known).toEqual({ imports: [], findings: [], whoSet: [] });
      }
    );

    it.each(['extends: ./base.yaml', 'registry: { git: { url: https://example.com/a/b } }'])(
      'should not lead to the registry folder when it is not sure to be the one: %s',
      async (line) => {
        const files = { 'registry/@core/base.prs': META };

        const { imports } = await about('@use @core/base\n', files, `${CONFIG}\n${line}`);

        expect(imports).toEqual([]);
      }
    );

    it.each([
      ['a checkout, which is read from the disk', { 'registry/.git/HEAD': 'x' }, undefined],
      ['a plain folder, where the unsaved text counts', {}, [4]],
    ])('should have no wrong place in an unsaved file of %s', async (_, git, lines) => {
      const name = 'registry/@core/base.prs';
      const text = `${META}@use ./gone\n@use ./fine\n`;
      const files = {
        'promptscript.yaml': CONFIG,
        'main.prs': `${META}@use @core/base\n`,
        [name]: text,
        'registry/@core/fine.prs': META,
        ...git,
      };

      const saved = await resolve(files, { [name]: text });
      const changed = await resolve({}, { [name]: `${META}\n@use ./fine\n\n@use ./gone\n` });

      expect(saved.files.get(join(root, name))?.findings).toHaveLength(1);
      expect(
        changed.files.get(join(root, name))?.findings.map(({ range }) => range.start.line)
      ).toEqual(lines);
    });

    it('should have a limit for the findings of a file', async () => {
      const extend = '@extend missing { a: 1 }\n'.repeat(1200);

      expect((await about(extend)).findings).toHaveLength(1000);
    });

    it('should lead to the file of a registry and to the skills of a folder', async () => {
      const skill = (name: string): string => `---\nname: ${name}\ndescription: d\n---\nText\n`;
      const { imports, findings } = await about('@use @core/base\n@use ./all\n@use ./all/one\n', {
        'registry/@core/base.prs': META,
        'all/one/SKILL.md': skill('one'),
        'all/two/SKILL.md': skill('two'),
        'all/none/other.txt': 'x',
        'all/none/three/three.md': skill('three'),
        'all/one/below/SKILL.md': skill('below'),
      });

      const one = join(root, 'all/one/SKILL.md');
      const three = join(root, 'all/none/three/three.md');
      expect(findings).toEqual([]);
      expect(imports).toEqual([
        { raw: '@core/base', targets: [join(root, 'registry/@core/base.prs')], isVerified: true },
        { raw: './all', targets: [one, join(root, 'all/two/SKILL.md'), three], isVerified: true },
        {
          raw: './all/one',
          targets: [one, join(root, 'all/one/below/SKILL.md')],
          isVerified: true,
        },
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
      const { imports } = openFileResult(file, '@use @acme/a\n', [entry], {
        place,
        settings,
        cacheDir: join(base, 'cache'),
        isNameKnown: () => true,
        isSure: true,
        outdated: new Set(),
      });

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
      expect(await told('base.prs', { 'main.prs': main })).toEqual({
        code: '**Not used here.** The value comes from `main.prs:4`.',
        x: '**Not used here.** The value comes from `main.prs:5`.',
      });
    });

    it.each([
      ['a block twice', `@inherit ./base\n@standards { code: "b" }\n@standards { code: "c" }\n`],
      [
        'a file which is imported again',
        `@use ./base\n@override standards.code { "b" }\n@use ./base\n`,
      ],
      ['a block above its import', `@standards { code: "b" }\n@inherit ./base\n`],
    ])('should tell nothing when the history does not tell it surely: %s', async (_, text) => {
      expect(await told('main.prs', { 'main.prs': META + text })).toEqual({});
    });

    it('should tell nothing about the files of a project which is in the cache', async () => {
      const main = `${META}@inherit ./base\n@standards {\n  code: "b"\n}\n`;
      const files = { 'promptscript.yaml': CONFIG, 'main.prs': main, 'base.prs': BASE };

      const result = await resolve(files, { 'main.prs': main }, { cacheDir: base });

      expect(result.files.get(join(root, 'main.prs'))?.whoSet).toEqual([]);
    });

    it('should tell nothing about a text which is made of several skills', async () => {
      const skillWith = (description: string): string =>
        `${META}@skills {\n  s: { description: "${description}" content: "c" }\n}\n`;
      const main = `${META}@inherit ./base\n@skills {\n  s: { description: "b" content: "d" }\n  @use ./part\n}\n@extend skills.s { content: "e" }\n`;

      const files = { 'main.prs': main, 'base.prs': skillWith('a'), 'part.prs': skillWith('p') };

      expect(await told('main.prs', files)).toEqual({
        description: '**Set here.** It replaces `base.prs:3`.',
      });
    });

    it('should tell which place wins', async () => {
      const main = `${META}@use ./base\n@standards { code: "b" }\n@extend standards { code!: "c" }\n`;

      expect(await told('base.prs', { 'main.prs': main })).toEqual({
        code: '**Not used here.** The value comes from `main.prs:4`.',
      });
    });

    it.each([
      ['1.4.0', '1.4.0', {}, {}],
      ['1.6.0', '1.4.0', {}, {}],
      [
        '1.6.0',
        '1.6.0',
        { code: '**Set here.** It replaces `deep.prs:3`.' },
        { code: '**Not used here.** The value comes from `base.prs:4`.' },
      ],
    ])(
      'should name only the place which is used for two equal values: main file with %s, its parent with %s',
      async (syntax, parentSyntax, inBase, inDeep) => {
        const metaOf = (version: string): string => `@meta { id: "t" syntax: "${version}" }\n`;
        const files = {
          'main.prs': `${metaOf(syntax)}@inherit ./base\n`,
          'base.prs': `${metaOf(parentSyntax)}@use ./deep\n@standards {\n  code: "a"\n}\n`,
          'deep.prs': `${metaOf(parentSyntax)}@standards {\n  code: "a"\n}\n`,
        };

        expect([await told('base.prs', files), await told('deep.prs', files)]).toEqual([
          inBase,
          inDeep,
        ]);
      }
    );

    it('should name the last replaced place first, and only some of many', async () => {
      const extend = (value: number): string => `@extend standards { code!: "${value}" }\n`;
      const main = `${META}@use ./base\n${[1, 2, 3, 4, 5, 6].map(extend).join('')}@extend standards { "code"!: "7" }\n`;

      expect(await told('main.prs', { 'main.prs': main })).toMatchObject({
        '"code"':
          '**Set here.** It replaces `main.prs:8`, `main.prs:7`, `main.prs:6`, `main.prs:5`, `main.prs:4` and 2 more.',
      });
    });

    it.each([
      ['a checkout, which is read from the disk', { 'registry/.git/HEAD': 'x' }, []],
      ['a plain folder', {}, [['`registry/@core/base.prs:4`']]],
    ])('should have the right line of an unsaved file of %s', async (_, git, lines) => {
      const main = `${META}@use @core/base\n@standards {\n  code: "b"\n}\n`;
      const name = 'registry/@core/base.prs';
      const files = { 'promptscript.yaml': CONFIG, 'main.prs': main, [name]: BASE, ...git };
      const unsaved = BASE.replace(META, `${META}\n`);

      const result = await resolve(files, { 'main.prs': main, [name]: unsaved });

      const found = result.files.get(join(root, 'main.prs'))?.whoSet;
      expect(found?.map(({ replaced }) => replaced)).toEqual(lines);
    });

    it('should tell nothing about a name with dots which can be read in two ways', async () => {
      const both = (value: number): string =>
        `@standards {\n  "a.b": ${value}\n  a: { b: ${value} }\n  "c.d": ${value}\n}\n`;
      const files = {
        'main.prs': `${META}@inherit ./base\n${both(2)}`,
        'base.prs': META + both(1),
      };

      expect(Object.keys(await told('main.prs', files))).toEqual(['"c.d"']);
    });

    it('should tell nothing about a file of a vendored copy without an origin', async () => {
      const copy = '.promptscript/vendor/github.com/acme/a/base';
      const main = `${META}@inherit ./${copy}\n@standards {\n  code: "b"\n}\n`;

      expect(await told('main.prs', { 'main.prs': main, [`${copy}.prs`]: BASE })).toEqual({});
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

    it.for<[string, string, string | undefined]>([
      ['which is there', 'other.prs', '**Not used here.** The value comes from `main.prs:4`.'],
      ['out of the workspace', '../other.prs', undefined],
      ['which is missing', 'missing.prs', undefined],
      ['which links out of the workspace', 'linked.prs', undefined],
      ['which is too large', 'large.prs', undefined],
    ])(
      'should tell which place wins only with each entry: one %s',
      async ([, entry, code], { skip }) => {
        const isLinked = entry === 'linked.prs';
        skip(
          isLinked && process.platform === 'win32',
          'a symbolic link needs more rights on Windows'
        );
        const main = `${META}@inherit ./base\n@standards {\n  code: "b"\n}\n`;
        const config = `builds: { a: { entry: main.prs }, b: { entry: ${entry} } }`;
        writeFileSync(join(base, 'other.prs'), META);
        if (isLinked) symlinkSync(join(base, 'other.prs'), join(root, entry));
        const files = {
          'main.prs': main,
          'other.prs': META,
          'large.prs': `${META}#${' '.repeat(1024 * 1024)}`,
        };

        expect((await told('base.prs', files, config))['code']).toBe(code);
      }
    );

    it.each<[string, object | undefined, string | undefined, string?]>([
      ['a repository', repositoryOf('base/a.prs'), '`base/a.prs:3` of a repository (not verified)'],
      ['an unknown place', undefined, undefined],
      ['a path with a login', repositoryOf('https:/me:word@host/a.prs'), undefined],
      ['a path with Markdown', repositoryOf('a`[x](y).prs'), undefined],
      ['a local file in the cache', { kind: 'local', path: 'base.prs' }, undefined, 'work'],
    ])(
      'should not say more than the path in the repository: %s',
      async (_, origin, shown, cache = 'cache') => {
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

        const found = whoSet(file, main, [{ ...result, origins }], {
          place: projectPlaceOf(file, [root])!,
          outdated: new Set(),
          cacheDir: join(base, cache),
        });

        expect(found.map(({ replaced }) => replaced)).toEqual(shown ? [[shown]] : []);
      }
    );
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
