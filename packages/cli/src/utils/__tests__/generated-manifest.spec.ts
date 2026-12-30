import { afterEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { link, mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildGeneratedManifest,
  cleanupRecords,
  findStaleManifestFiles,
  GENERATED_MANIFEST_FILE,
  hashContent,
  isInScope,
  isManifestTracked,
  isOwnedByManifest,
  readGeneratedManifest,
  readRecords,
  renderGeneratedManifest,
  withPlannedCase,
  type GeneratedManifest,
} from '../generated-manifest.js';

const directories: string[] = [];

async function outputRoot(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'promptscript-manifest-'));
  directories.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describe('generated files manifest', () => {
  it('renders sorted paths so equal input gives equal bytes', () => {
    const first = renderGeneratedManifest({
      'b.md': { sha256: 'b', target: 'claude' },
      'a.md': { sha256: 'a', target: 'factory', build: 'docs' },
    });
    const second = renderGeneratedManifest({
      'a.md': { build: 'docs', target: 'factory', sha256: 'a' },
      'b.md': { target: 'claude', sha256: 'b' },
    });
    expect(first).toBe(second);
    expect(first.indexOf('a.md')).toBeLessThan(first.indexOf('b.md'));
    expect(first.endsWith('}\n')).toBe(true);
  });

  it('reads what it renders and gives undefined for a broken file', async () => {
    const files = { 'a.md': { sha256: hashContent('a'), target: 'claude' } };
    const good = await outputRoot({ [GENERATED_MANIFEST_FILE]: renderGeneratedManifest(files) });
    expect(await readGeneratedManifest(good)).toEqual({ version: 1, files });

    const broken = await outputRoot({ [GENERATED_MANIFEST_FILE]: '{ not json' });
    expect(await readGeneratedManifest(broken)).toBeUndefined();
    const wrongVersion = await outputRoot({
      [GENERATED_MANIFEST_FILE]: '{"version": 2, "files": {}}',
    });
    expect(await readGeneratedManifest(wrongVersion)).toBeUndefined();
    expect(await readGeneratedManifest(await outputRoot({}))).toBeUndefined();
  });

  it('drops entries without a hash when reading', async () => {
    const root = await outputRoot({
      [GENERATED_MANIFEST_FILE]: '{"version": 1, "files": {"a.md": {}, "b.md": {"sha256": "x"}}}',
    });
    expect(await readGeneratedManifest(root)).toEqual({
      version: 1,
      files: { 'b.md': { sha256: 'x' } },
    });
  });

  it('takes the case of the planned path only for one and the same file', async () => {
    const entry = { sha256: hashContent('a'), target: 'claude' };
    const manifest: GeneratedManifest = { version: 1, files: { 'Skill/a.md': entry } };
    const planned = new Set(['skill/a.md']);
    const keys = async (root: string): Promise<string[]> =>
      Object.keys((await withPlannedCase(manifest, planned, root, {}))?.files ?? {});

    expect(await keys(await outputRoot({}))).toEqual(['Skill/a.md']);

    // Where case counts, a hard link makes the two paths one file
    const root = await outputRoot({ 'Skill/a.md': 'a' });
    if (!existsSync(join(root, 'skill/a.md'))) {
      await mkdir(join(root, 'skill'));
      await link(join(root, 'Skill/a.md'), join(root, 'skill/a.md'));
    }
    expect(await keys(root)).toEqual(['skill/a.md']);
  });

  it('reads and writes the other users of a file, without broken ones', async () => {
    const other = { target: 'claude', build: 'b' };
    const root = await outputRoot({
      [GENERATED_MANIFEST_FILE]: JSON.stringify({
        version: 1,
        files: {
          'a.md': { sha256: 'x', target: 'claude', also: [other, null, 'b', { build: 3 }] },
          'b.md': { sha256: 'x', target: 'claude', also: 'b' },
          'c.md': { sha256: 'x', target: 'claude', also: [{ project: ['c.yaml'] }] },
        },
      }),
    });

    const manifest = await readGeneratedManifest(root);

    expect(manifest?.files).toEqual({
      'a.md': { sha256: 'x', target: 'claude', also: [other] },
      'b.md': { sha256: 'x', target: 'claude' },
      'c.md': { sha256: 'x', target: 'claude' },
    });
    expect(renderGeneratedManifest(manifest!.files)).toContain(
      '"a.md": {"sha256":"x","target":"claude","also":[{"target":"claude","build":"b"}]}'
    );
  });

  it('removes no file which another build lists under a name in another case', async () => {
    const sha256 = hashContent('a');
    const manifest: GeneratedManifest = {
      version: 1,
      files: { 'Skill/a.md': { sha256, build: 'docs' }, 'skill/a.md': { sha256 } },
    };
    const stale = async (root: string): Promise<string[]> =>
      (await findStaleManifestFiles(manifest, new Set(), root, { build: 'docs' })).unchanged;

    // Where case counts, a hard link makes the two paths one file
    const root = await outputRoot({ 'Skill/a.md': 'a' });
    if (!existsSync(join(root, 'skill/a.md'))) {
      expect(await stale(root)).toEqual(['Skill/a.md']);
      await mkdir(join(root, 'skill'));
      await link(join(root, 'Skill/a.md'), join(root, 'skill/a.md'));
    }
    expect(await stale(root)).toEqual([]);
  });

  it('keeps a skill whole which was changed under the name of another build', async () => {
    const folder = '.gemini/skills/a';
    const sha256 = hashContent('old');
    const manifest: GeneratedManifest = {
      version: 1,
      files: {
        [`${folder}/SKILL.md`]: { sha256 },
        [`${folder}/skill.md`]: { sha256, build: 'docs' },
        [`${folder}/references/r.md`]: { sha256, build: 'docs' },
      },
    };
    const root = await outputRoot({
      [`${folder}/SKILL.md`]: 'mine',
      [`${folder}/references/r.md`]: 'old',
    });
    if (!existsSync(join(root, folder, 'skill.md'))) {
      await link(join(root, folder, 'SKILL.md'), join(root, folder, 'skill.md'));
    }

    const stale = await findStaleManifestFiles(manifest, new Set(), root, { build: 'docs' });

    // The record of skill.md stays, so the next run keeps the folder too
    expect(stale).toEqual({
      unchanged: [],
      edited: [`${folder}/references/r.md`],
      skillFolders: [`${folder}/`],
      goneSkillFiles: [`${folder}/skill.md`],
    });
  });

  it('owns a file only while its content matches the hash', () => {
    const manifest: GeneratedManifest = {
      version: 1,
      files: { 'a.md': { sha256: hashContent('generated') } },
    };
    expect(isOwnedByManifest(manifest, 'a.md', 'generated')).toBe(true);
    expect(isOwnedByManifest(manifest, 'a.md', 'edited')).toBe(false);
    expect(isOwnedByManifest(manifest, 'b.md', 'generated')).toBe(false);
    expect(isOwnedByManifest(undefined, 'a.md', 'generated')).toBe(false);
  });

  it('leaves hook and merged files to the hook ownership rules', () => {
    expect(isManifestTracked({ path: 'CLAUDE.md', content: '' })).toBe(true);
    expect(isManifestTracked({ path: '.claude/settings.json', content: '{}' })).toBe(false);
    expect(
      isManifestTracked({
        path: '.mcp.json',
        content: '{}',
        merge: { format: 'json', ownedPaths: [] } as never,
      })
    ).toBe(false);
  });

  it('scopes entries by build and target', () => {
    const entry = { sha256: 'x', target: 'claude' };
    expect(isInScope(entry, {})).toBe(true);
    expect(isInScope(entry, { targets: new Set(['claude']) })).toBe(true);
    expect(isInScope(entry, { targets: new Set(['factory']) })).toBe(false);
    expect(isInScope(entry, { build: 'docs' })).toBe(false);
    expect(isInScope({ ...entry, build: 'docs' }, { build: 'docs' })).toBe(true);
  });

  it('names the files of other projects, builds and targets', () => {
    const files = {
      'own.md': { sha256: 'x', target: 'claude' },
      'target.md': { sha256: 'x', target: 'factory' },
      'build.md': { sha256: 'x', target: 'claude', build: 'docs' },
      'project.md': { sha256: 'x', target: 'claude', project: 'b.yaml' },
      'gone.md': { sha256: 'y', target: 'claude', project: 'c.yaml', isGone: true },
      'gone-target.md': { sha256: 'y', target: 'factory', project: 'c.yaml', isGone: true },
    };

    const manifest: GeneratedManifest = { version: 1, files };
    const scope = { targets: new Set(['claude']) };
    const recordedElsewhere = ['target.md', 'build.md', 'project.md', 'gone-target.md'];

    expect(cleanupRecords(manifest, scope, true)).toEqual({
      recordedElsewhere,
      recordedHashes: { 'own.md': 'x', 'gone.md': 'y' },
    });
    expect(cleanupRecords(manifest, scope)).toEqual({
      recordedElsewhere,
      recordedHashes: { 'gone.md': 'y' },
    });
    expect(cleanupRecords(undefined, {})).toEqual({ recordedElsewhere: [], recordedHashes: {} });
  });

  it('reads paths with a backslash as paths with a slash', async () => {
    const paths = [
      '.promptscript\\skills\\alpha\\references\\r.md',
      '.claude\\CLAUDE.md',
      '.claude\\old.md',
    ];
    // On Windows these are the files in the folders, elsewhere files with such a name
    const root = await outputRoot(Object.fromEntries(paths.map((path) => [path, 'x'])));
    const files = Object.fromEntries(paths.map((path) => [path, { sha256: hashContent('x') }]));
    const sources = {
      directories: [],
      read: [join(await realpath(root), '.promptscript/skills/alpha/SKILL.md')],
      inline: new Set<string>(),
      from: new Map<string, string>(),
      written: new Set<string>(),
    };

    const stale = await findStaleManifestFiles(
      { version: 1, files },
      new Set(['.claude/CLAUDE.md']),
      root,
      {},
      sources
    );

    expect(stale).toEqual({ unchanged: ['.claude\\old.md'], edited: [] });
  });

  it('takes a config for gone only when no folder can have it', async () => {
    const owners = [
      'gone/b.yaml',
      '../gone-b.yaml',
      'sub/b.yaml',
      'sub/gone.yaml',
      'sub/b.yaml/c.yaml',
    ];
    const unsure = ['D:/x/b.yaml', '/x/b.yaml', 'loop/b.yaml', 'sub/../SUB/B.yaml'];
    const files = Object.fromEntries(
      [...owners, ...unsure].map((project, index) => [`${index}.md`, { sha256: 'x', project }])
    );
    const root = await outputRoot({
      'sub/b.yaml': '',
      [GENERATED_MANIFEST_FILE]: renderGeneratedManifest(files),
    });
    // A link to itself cannot be read, with any rights
    await symlink('loop', join(root, 'loop'));

    const records = await readRecords(root, new Map(), {});

    const gone = Object.values(records?.files ?? {}).filter((entry) => entry.isGone);
    expect(gone.map((entry) => entry.project)).toEqual([
      'gone/b.yaml',
      '../gone-b.yaml',
      'sub/gone.yaml',
      'sub/b.yaml/c.yaml',
    ]);
  });

  it('splits stale files into unchanged and edited ones', async () => {
    const root = await outputRoot({
      'kept.md': 'kept',
      'old.md': 'old',
      'edited.md': 'mine now',
      'other.md': 'other',
    });
    const manifest: GeneratedManifest = {
      version: 1,
      files: {
        'kept.md': { sha256: hashContent('kept'), target: 'claude' },
        'old.md': { sha256: hashContent('old'), target: 'claude' },
        'edited.md': { sha256: hashContent('edited'), target: 'claude' },
        'gone.md': { sha256: hashContent('gone'), target: 'claude' },
        'other.md': { sha256: hashContent('other'), target: 'factory' },
      },
    };

    const stale = await findStaleManifestFiles(manifest, new Set(['kept.md']), root, {
      targets: new Set(['claude']),
    });

    expect(stale).toEqual({ unchanged: ['old.md'], edited: ['edited.md'] });
  });

  it('preserves bytes when normalizing CRLF line endings for stale files', async () => {
    const root = await outputRoot({ 'utf8.md': 'café\r\n' });
    await writeFile(join(root, 'invalid.md'), Buffer.from([0xff, 0x0d, 0x0a]));
    const manifest: GeneratedManifest = {
      version: 1,
      files: {
        'utf8.md': { sha256: hashContent('café\n'), target: 'claude' },
        'invalid.md': { sha256: hashContent('\uFFFD\n'), target: 'claude' },
      },
    };

    const stale = await findStaleManifestFiles(manifest, new Set(), root, {
      targets: new Set(['claude']),
    });

    expect(stale).toEqual({ unchanged: ['utf8.md'], edited: ['invalid.md'] });
  });

  it('builds the next manifest from disk and keeps entries of other scopes', async () => {
    const root = await outputRoot({ 'new.md': 'new content', 'edited.md': 'mine' });
    const previous: GeneratedManifest = {
      version: 1,
      files: {
        'old.md': { sha256: 'o', target: 'claude' },
        'edited.md': { sha256: 'e', target: 'claude' },
        'other.md': { sha256: 'x', target: 'factory' },
      },
    };

    const files = await buildGeneratedManifest(
      previous,
      [
        { path: 'new.md', content: 'new content', target: 'claude' },
        { path: 'missing.md', content: 'never written', target: 'claude' },
      ],
      root,
      { targets: new Set(['claude']) },
      ['edited.md']
    );

    expect(files).toEqual({
      'new.md': { sha256: hashContent('new content'), target: 'claude' },
      'edited.md': { sha256: 'e', target: 'claude' },
      'other.md': { sha256: 'x', target: 'factory' },
    });
  });
  it.each([
    ['displaced by a file on disk', new Set(['SKILL.md']), 'promptscript'],
    ['not injected by this run', new Set<string>(), 'codex'],
  ])('labels the bundled skill that was %s', async (_name, displaced, target) => {
    const root = await outputRoot({ 'SKILL.md': 'bundled' });
    const sha256 = hashContent('bundled');

    const files = await buildGeneratedManifest(
      { version: 1, files: { 'SKILL.md': { sha256, target: 'promptscript' } } },
      [{ path: 'SKILL.md', content: 'bundled', target: 'codex' }],
      root,
      {},
      [],
      { displacedSkills: displaced }
    );

    expect(files).toEqual({ 'SKILL.md': { sha256, target } });
  });
});

describe('manifest skill origins', () => {
  it('keeps a known origin and drops any other value', async () => {
    const root = await mkdtemp(join(tmpdir(), 'promptscript-origin-'));
    const files = {
      'a/SKILL.md': { sha256: 'a', origin: 'inline' },
      'b/SKILL.md': { sha256: 'b', origin: 'file' },
      'd/SKILL.md': { sha256: 'd', origin: 'copy' },
      'c/SKILL.md': { sha256: 'c', origin: 'other' },
    };
    await writeFile(join(root, GENERATED_MANIFEST_FILE), JSON.stringify({ version: 1, files }));

    const manifest = await readGeneratedManifest(root);

    expect(renderGeneratedManifest(manifest!.files)).toBe(
      renderGeneratedManifest({
        'a/SKILL.md': { sha256: 'a', origin: 'inline' },
        'b/SKILL.md': { sha256: 'b', origin: 'file' },
        'd/SKILL.md': { sha256: 'd', origin: 'copy' },
        'c/SKILL.md': { sha256: 'c' },
      })
    );
    await rm(root, { recursive: true });
  });
});

describe('manifest copies of a skill file', () => {
  const path = '.agents/skills/a/SKILL.md';

  async function build(
    last: { source?: string } & { origin?: 'copy' },
    from: Array<[string, string]>,
    extra = false
  ): Promise<unknown> {
    // Discovery reports real paths, and macOS links the temp folder.
    const root = await realpath(await mkdtemp(join(tmpdir(), 'promptscript-copy-')));
    await mkdir(join(root, '.agents/skills/a'), { recursive: true });
    await writeFile(join(root, path), 'text');
    if (extra) await writeFile(join(root, '.agents/skills/a/mine.md'), 'mine');
    await writeFile(join(root, 'kept.md'), 'source');
    const files = await buildGeneratedManifest(
      { version: 1, files: { [path]: { sha256: hashContent('text'), ...last } } },
      [{ path, content: 'text' }],
      root,
      {},
      [],
      {
        sources: {
          directories: ['.agents/skills/'],
          read: [],
          inline: new Set(),
          from: new Map(from.map(([name, file]) => [name, join(root, file)])),
          written: new Set(),
        },
        written: new Set(),
      }
    );
    await rm(root, { recursive: true });
    return files[path];
  }

  it('records the source inside the output directory only', async () => {
    const copy = { sha256: hashContent('text'), origin: 'copy' };

    expect(await build({ origin: 'copy' }, [['a', 'src/SKILL.md']])).toEqual({
      ...copy,
      source: 'src/SKILL.md',
    });
    expect(await build({ origin: 'copy' }, [['a', '../SKILL.md']])).toEqual(copy);
    expect(await build({ origin: 'copy', source: 'kept.md' }, [])).toEqual({
      ...copy,
      source: 'kept.md',
    });
    expect(await build({ origin: 'copy', source: 'gone.md' }, [])).toEqual({
      sha256: copy.sha256,
      origin: 'file',
    });
  });

  it('keeps a copy next to an unlisted file a copy', async () => {
    expect(await build({ origin: 'copy' }, [], true)).toEqual({
      sha256: hashContent('text'),
      origin: 'copy',
    });
  });
});
