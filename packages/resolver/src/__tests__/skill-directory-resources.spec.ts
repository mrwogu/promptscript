import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import type { ObjectContent, Program, Value } from '@promptscript/core';
import { Resolver } from '../resolver.js';
import { discoverNativeContent } from '../auto-discovery.js';
import { collectSkillResources, toSkillResourceValues } from '../skill-resources.js';
import { MAX_RESOURCE_COUNT, MAX_RESOURCE_SIZE } from '../skill-resource-limits.js';
import { parseSkillMd } from '../skills.js';

const temporaryDirectories: string[] = [];

async function createTempDir(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  temporaryDirectories.push(directory);
  return directory;
}

function skillResources(ast: Program | null, skillName: string): Array<Record<string, Value>> {
  const skillsBlock = ast?.blocks.find((block) => block.name === 'skills');
  const properties = (skillsBlock?.content as ObjectContent | undefined)?.properties ?? {};
  const skill = properties[skillName] as Record<string, Value> | undefined;
  const resources = skill?.['resources'];
  return Array.isArray(resources) ? (resources as Array<Record<string, Value>>) : [];
}

function relativePaths(resources: Array<Record<string, Value>>): string[] {
  return resources.map((resource) => resource['relativePath'] as string).sort();
}

/**
 * Write a skill directory shaped like a published Claude skill: SKILL.md plus
 * reference documents, scripts and data files that the instructions point at.
 */
async function writeSkillDirectory(skillDir: string, name: string): Promise<void> {
  await mkdir(join(skillDir, 'references'), { recursive: true });
  await mkdir(join(skillDir, 'data'), { recursive: true });
  await mkdir(join(skillDir, 'scripts'), { recursive: true });
  await writeFile(
    join(skillDir, 'SKILL.md'),
    [
      '---',
      `name: ${name}`,
      'description: Design guidance',
      '---',
      '',
      'Read references/rules.md.',
    ].join('\n')
  );
  await writeFile(join(skillDir, 'references', 'rules.md'), '# Rules');
  await writeFile(join(skillDir, 'data', 'colors.csv'), 'name,hex\nred,#f00');
  await writeFile(join(skillDir, 'scripts', 'search.py'), 'print("search")');
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

describe('directory imports carry skill resources', () => {
  it('keeps resources when the imported directory contains skill subdirectories', async () => {
    const projectDir = await createTempDir('prs-dir-import-');
    await writeSkillDirectory(join(projectDir, 'bundle', 'ui-ux'), 'ui-ux');
    await writeFile(
      join(projectDir, 'main.prs'),
      [
        '@meta { id: "dir-import" syntax: "1.0.0" }',
        '',
        '@use ./bundle',
        '',
        '@identity { """test""" }',
      ].join('\n')
    );

    const resolver = new Resolver({
      registryPath: projectDir,
      projectRoot: projectDir,
      cache: false,
    });
    const result = await resolver.resolve(join(projectDir, 'main.prs'));

    expect(result.errors).toEqual([]);
    expect(relativePaths(skillResources(result.ast, 'ui-ux'))).toEqual([
      'data/colors.csv',
      'references/rules.md',
      'scripts/search.py',
    ]);
  });

  it('resolves a local import of a directory that is itself the skill', async () => {
    const projectDir = await createTempDir('prs-local-root-skill-');
    await writeSkillDirectory(join(projectDir, 'skills', 'ui-ux'), 'ui-ux');
    await writeFile(
      join(projectDir, 'main.prs'),
      [
        '@meta { id: "local-root-skill" syntax: "1.0.0" }',
        '',
        '@use ./skills/ui-ux',
        '',
        '@identity { """test""" }',
      ].join('\n')
    );

    const resolver = new Resolver({
      registryPath: projectDir,
      projectRoot: projectDir,
      cache: false,
    });
    const result = await resolver.resolve(join(projectDir, 'main.prs'));

    expect(result.errors).toEqual([]);
    expect(relativePaths(skillResources(result.ast, 'ui-ux'))).toEqual([
      'data/colors.csv',
      'references/rules.md',
      'scripts/search.py',
    ]);
  });

  it('keeps both the root skill and nested skills when a directory holds both', async () => {
    const projectDir = await createTempDir('prs-root-and-nested-');
    const bundleDir = join(projectDir, 'bundle');
    await writeSkillDirectory(bundleDir, 'bundle-root');
    await writeSkillDirectory(join(bundleDir, 'nested', 'extra'), 'extra');
    await writeFile(
      join(projectDir, 'main.prs'),
      [
        '@meta { id: "root-and-nested" syntax: "1.0.0" }',
        '',
        '@use ./bundle',
        '',
        '@identity { """test""" }',
      ].join('\n')
    );

    const resolver = new Resolver({
      registryPath: projectDir,
      projectRoot: projectDir,
      cache: false,
    });
    const result = await resolver.resolve(join(projectDir, 'main.prs'));

    expect(result.errors).toEqual([]);
    const skillsBlock = result.ast?.blocks.find((block) => block.name === 'skills');
    const properties = (skillsBlock?.content as ObjectContent | undefined)?.properties ?? {};
    expect(Object.keys(properties).sort()).toEqual(['bundle-root', 'extra']);
    expect(relativePaths(skillResources(result.ast, 'extra'))).toEqual([
      'data/colors.csv',
      'references/rules.md',
      'scripts/search.py',
    ]);
  });

  it('keeps a prototype-named SKILL.md skill', async () => {
    const projectDir = await createTempDir('prs-prototype-skill-');
    await writeSkillDirectory(join(projectDir, 'bundle', 'constructor'), 'constructor');
    await writeFile(
      join(projectDir, 'main.prs'),
      [
        '@meta { id: "prototype-skill" syntax: "1.0.0" }',
        '',
        '@use ./bundle',
        '',
        '@identity { """test""" }',
      ].join('\n')
    );

    const resolver = new Resolver({
      registryPath: projectDir,
      projectRoot: projectDir,
      cache: false,
    });
    const result = await resolver.resolve(join(projectDir, 'main.prs'));

    expect(result.errors).toEqual([]);
    const skillsBlock = result.ast?.blocks.find((block) => block.name === 'skills');
    const properties = (skillsBlock?.content as ObjectContent | undefined)?.properties ?? {};
    expect(Object.hasOwn(properties, 'constructor')).toBe(true);
  });

  it('keeps a prototype-named dirname markdown skill', async () => {
    const projectDir = await createTempDir('prs-prototype-fallback-');
    const skillDir = join(projectDir, 'bundle', 'constructor');
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, 'constructor.md'),
      ['---', 'name: constructor', 'description: d', '---', '', 'Body'].join('\n')
    );
    await writeFile(
      join(projectDir, 'main.prs'),
      [
        '@meta { id: "prototype-fallback" syntax: "1.0.0" }',
        '',
        '@use ./bundle',
        '',
        '@identity { """test""" }',
      ].join('\n')
    );

    const resolver = new Resolver({
      registryPath: projectDir,
      projectRoot: projectDir,
      cache: false,
    });
    const result = await resolver.resolve(join(projectDir, 'main.prs'));

    expect(result.errors).toEqual([]);
    const skillsBlock = result.ast?.blocks.find((block) => block.name === 'skills');
    const properties = (skillsBlock?.content as ObjectContent | undefined)?.properties ?? {};
    expect(Object.hasOwn(properties, 'constructor')).toBe(true);
  });

  it('ignores resource errors from a shadowed nested skill', async () => {
    const projectDir = await createTempDir('prs-shadowed-skill-');
    const bundleDir = join(projectDir, 'bundle');
    const nestedDir = join(bundleDir, 'nested');
    await mkdir(nestedDir, { recursive: true });
    await writeFile(
      join(bundleDir, 'SKILL.md'),
      ['---', 'name: winner', 'description: root', '---', '', 'Root'].join('\n')
    );
    await writeFile(
      join(nestedDir, 'SKILL.md'),
      [
        '---',
        'name: winner',
        'description: nested',
        'references: [missing.md]',
        '---',
        '',
        'Nested',
      ].join('\n')
    );
    await writeFile(
      join(projectDir, 'main.prs'),
      [
        '@meta { id: "shadowed-skill" syntax: "1.0.0" }',
        '',
        '@use ./bundle',
        '',
        '@identity { """test""" }',
      ].join('\n')
    );

    const resolver = new Resolver({
      registryPath: projectDir,
      projectRoot: projectDir,
      cache: false,
    });
    const result = await resolver.resolve(join(projectDir, 'main.prs'));

    expect(result.errors).toEqual([]);
    const skillsBlock = result.ast?.blocks.find((block) => block.name === 'skills');
    const properties = (skillsBlock?.content as ObjectContent | undefined)?.properties ?? {};
    expect(Object.keys(properties)).toEqual(['winner']);
  });

  it('keeps resources when the imported directory is itself the skill', async () => {
    const skillDir = await createTempDir('prs-root-skill-');
    await writeSkillDirectory(skillDir, 'ui-ux');

    const ast = await discoverNativeContent(skillDir);

    expect(relativePaths(skillResources(ast, 'ui-ux'))).toEqual([
      'data/colors.csv',
      'references/rules.md',
      'scripts/search.py',
    ]);
  });

  it('keeps resources for skills discovered under a skills/ wrapper directory', async () => {
    const repoDir = await createTempDir('prs-wrapper-skill-');
    await writeSkillDirectory(join(repoDir, 'skills', 'ui-ux'), 'ui-ux');

    const ast = await discoverNativeContent(repoDir);

    expect(relativePaths(skillResources(ast, 'ui-ux'))).toEqual([
      'data/colors.csv',
      'references/rules.md',
      'scripts/search.py',
    ]);
  });

  it('keeps a prototype-named skill under a skills/ wrapper directory', async () => {
    const repoDir = await createTempDir('prs-wrapper-prototype-skill-');
    await writeSkillDirectory(join(repoDir, 'skills', 'constructor'), 'constructor');

    const ast = await discoverNativeContent(repoDir);

    const skillsBlock = ast?.blocks.find((block) => block.name === 'skills');
    const properties = (skillsBlock?.content as ObjectContent | undefined)?.properties ?? {};
    expect(Object.hasOwn(properties, 'constructor')).toBe(true);
  });

  it('reports a missing frontmatter reference from a discovered skill directory', async () => {
    const skillDir = await createTempDir('prs-root-skill-missing-ref-');
    await writeFile(
      join(skillDir, 'SKILL.md'),
      ['---', 'name: broken', 'description: d', 'references: [missing.md]', '---', '', 'Body'].join(
        '\n'
      )
    );

    await expect(discoverNativeContent(skillDir)).rejects.toThrow(/Reference file not found/);
  });
});

describe('collectSkillResources', () => {
  it('merges discovered files with frontmatter references and scripts', async () => {
    const skillDir = await createTempDir('prs-collect-');
    await mkdir(join(skillDir, 'references'), { recursive: true });
    await writeFile(join(skillDir, 'references', 'rules.md'), '# Rules');
    await writeFile(join(skillDir, 'run.sh'), 'echo hi');
    const skillMdPath = join(skillDir, 'SKILL.md');
    const source = [
      '---',
      'name: collected',
      'description: d',
      'references: [references/rules.md]',
      'scripts: [run.sh]',
      '---',
      '',
      'Body',
    ].join('\n');
    await writeFile(skillMdPath, source);

    const collected = await collectSkillResources(skillMdPath, parseSkillMd(source, skillMdPath));

    expect(collected.errors).toEqual([]);
    // references/rules.md appears once: the explicit entry replaces the discovered copy
    expect(
      relativePaths(toSkillResourceValues(collected.resources) as Array<Record<string, Value>>)
    ).toEqual(['references/rules.md', 'run.sh', 'scripts/run.sh']);
  });

  it('returns errors for unresolvable frontmatter entries instead of throwing', async () => {
    const skillDir = await createTempDir('prs-collect-errors-');
    const skillMdPath = join(skillDir, 'SKILL.md');
    const source = [
      '---',
      'name: collected',
      'description: d',
      'references: [missing.md]',
      'scripts: [missing.sh]',
      '---',
      '',
      'Body',
    ].join('\n');
    await writeFile(skillMdPath, source);

    const collected = await collectSkillResources(skillMdPath, parseSkillMd(source, skillMdPath));

    expect(collected.resources).toEqual([]);
    expect(collected.errors.map((error) => error.message)).toEqual([
      'Reference file not found: missing.md',
      'Script file not found: missing.sh',
    ]);
  });

  it('excludes a dirname markdown skill source from its resources', async () => {
    const skillDir = await createTempDir('prs-collect-fallback-');
    const skillMdPath = join(skillDir, 'fallback.md');
    const source = ['---', 'name: fallback', 'description: d', '---', '', 'Body'].join('\n');
    await writeFile(skillMdPath, source);
    await writeFile(join(skillDir, 'data.txt'), 'data');

    const collected = await collectSkillResources(skillMdPath, parseSkillMd(source, skillMdPath));

    expect(collected.errors).toEqual([]);
    expect(collected.resources.map((resource) => resource.relativePath)).toEqual(['data.txt']);
  });

  it('excludes a dirname markdown source before applying the count limit', async () => {
    const skillDir = await createTempDir('prs-collect-source-limit-');
    const skillMdPath = join(skillDir, `${basename(skillDir)}.md`);
    const source = ['---', 'name: fallback', 'description: d', '---', '', 'Body'].join('\n');
    await writeFile(skillMdPath, source);
    await Promise.all(
      Array.from({ length: MAX_RESOURCE_COUNT }, (_, index) =>
        writeFile(join(skillDir, `resource-${String(index).padStart(3, '0')}.txt`), 'x')
      )
    );

    const collected = await collectSkillResources(skillMdPath, parseSkillMd(source, skillMdPath));

    expect(collected.errors).toEqual([]);
    expect(collected.resources).toHaveLength(MAX_RESOURCE_COUNT);
    expect(collected.resources.some((resource) => resource.origin === skillMdPath)).toBe(false);
  });

  it('enforces the resource count limit after merging explicit entries', async () => {
    const skillDir = await createTempDir('prs-collect-count-limit-');
    await mkdir(join(skillDir, 'data'));
    await mkdir(join(skillDir, 'tests'));
    await Promise.all(
      Array.from({ length: MAX_RESOURCE_COUNT }, (_, index) =>
        writeFile(join(skillDir, 'data', `${String(index).padStart(3, '0')}.txt`), 'x')
      )
    );
    await writeFile(join(skillDir, 'tests', 'explicit.md'), 'explicit');
    const skillMdPath = join(skillDir, 'SKILL.md');
    const source = [
      '---',
      'name: limited',
      'description: d',
      'references: [tests/explicit.md]',
      '---',
      '',
      'Body',
    ].join('\n');
    await writeFile(skillMdPath, source);

    const collected = await collectSkillResources(skillMdPath, parseSkillMd(source, skillMdPath));

    expect(collected.resources).toHaveLength(MAX_RESOURCE_COUNT);
    expect(collected.errors.map((error) => error.message)).toEqual([
      `Too many skill resource files (${MAX_RESOURCE_COUNT + 1}, max ${MAX_RESOURCE_COUNT})`,
    ]);
  });

  it('enforces the total size limit after merging explicit entries', async () => {
    const skillDir = await createTempDir('prs-collect-size-limit-');
    await mkdir(join(skillDir, 'data'));
    await mkdir(join(skillDir, 'tests'));
    const chunk = 'x'.repeat(MAX_RESOURCE_SIZE);
    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        writeFile(join(skillDir, 'data', `${index}.txt`), chunk)
      )
    );
    await writeFile(join(skillDir, 'tests', 'explicit.md'), 'x');
    const skillMdPath = join(skillDir, 'SKILL.md');
    const source = [
      '---',
      'name: limited',
      'description: d',
      'references: [tests/explicit.md]',
      '---',
      '',
      'Body',
    ].join('\n');
    await writeFile(skillMdPath, source);

    const collected = await collectSkillResources(skillMdPath, parseSkillMd(source, skillMdPath));

    expect(collected.resources).toHaveLength(10);
    expect(collected.errors.map((error) => error.message)).toEqual([
      'Total skill resource size exceeds 10MB limit',
    ]);
  });

  it('logs and skips discovery failures for a missing skill directory', async () => {
    const messages: string[] = [];
    const logger = {
      verbose: (message: string) => messages.push(message),
      debug: () => {},
      warn: () => {},
    };
    const skillMdPath = join(await createTempDir('prs-collect-missing-'), 'gone', 'SKILL.md');

    const collected = await collectSkillResources(
      skillMdPath,
      parseSkillMd('---\nname: gone\n---\nBody', skillMdPath),
      logger
    );

    expect(collected.resources).toEqual([]);
    expect(collected.errors).toEqual([]);
    expect(messages.some((message) => message.includes('Failed to discover skill resources'))).toBe(
      true
    );
  });
});

describe('the report of the files of a skill', () => {
  it('should name the source of each file, and the shared one for a copy in the folder', async () => {
    const root = await createTempDir('skill-report-');
    const skillDir = join(root, '.agents', 'skills', 'design');
    const shared = join(root, '.promptscript', 'shared', 'note.txt');
    await writeSkillDirectory(skillDir, 'design');
    for (const path of [shared, join(skillDir, '@shared', 'note.txt')]) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, basename(dirname(path)));
    }
    const entry = join(root, '.promptscript', 'project.prs');
    await writeFile(entry, '@meta { id: "t" syntax: "1.4.0" }\n');
    const reported = new Map<string, Record<string, string | undefined>>();

    const { errors } = await new Resolver({
      registryPath: join(root, 'registry'),
      localPath: join(root, '.promptscript'),
      skills: {
        universalDir: '.agents',
        onSkillResources: (name, files) => {
          const origins = files.map(({ relativePath, origin }) => [relativePath, origin]);
          reported.set(name, Object.fromEntries(origins) as Record<string, string | undefined>);
        },
      },
    }).resolve(entry);

    expect(errors).toEqual([]);
    const files = reported.get('design')!;
    expect(Object.keys(files).sort()).toEqual([
      '@shared/note.txt',
      'data/colors.csv',
      'references/rules.md',
      'scripts/search.py',
    ]);
    expect(await realpath(files['@shared/note.txt']!)).toBe(await realpath(shared));
    expect(await realpath(files['references/rules.md']!)).toBe(
      await realpath(join(skillDir, 'references', 'rules.md'))
    );
  });
});
