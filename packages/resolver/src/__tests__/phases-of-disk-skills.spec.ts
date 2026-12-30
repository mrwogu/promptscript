import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { blockBodyToContent, noopLogger } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const SKILL = '---\nname: disk\ndescription: d\n---\n\nBODY\n';
const phase = (name: string): string =>
  `@skills { ${name}: { description: "${name}" content: "PHASE-${name}" } }\n`;
const block = (skill: string, name = 'one'): string =>
  `@skills {\n  disk: { ${skill} }\n  @use ./${name}\n}\n`;

describe('phases of a skill with a SKILL.md', () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-disk-phases-')));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  const contentOf = async (
    syntax: string,
    skillFile: string,
    files: Record<string, string>
  ): Promise<string[]> => {
    const sources = { 'one.prs': phase('one'), 'two.prs': phase('two'), ...files };
    const all = Object.entries(sources).map(([name, text]) => [
      name,
      `@meta { id: "t" syntax: "${syntax}" }\n${text}`,
    ]);
    for (const [name, text] of [...all, [skillFile, files[skillFile] ?? SKILL]] as [
      string,
      string,
    ][]) {
      const path = join(root, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text);
    }
    const resolver = new Resolver({
      registryPath: join(root, 'registry'),
      projectRoot: root,
      localPath: root,
      logger: noopLogger,
    });

    const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));

    if (errors.length > 0) throw errors[0]!;
    const block = canonicalAst?.blocks.find(({ name }) => name === 'skills');
    const content = block && blockBodyToContent(block.body);
    const skills = content?.type === 'ObjectContent' ? content.properties : {};
    const text = (skills['disk'] as { content: { value: string } }).content.value;
    return text.match(/BODY|PHASE-\w+|MORE|OWN|NEW/g) ?? [];
  };

  const LOCAL = 'skills/disk/SKILL.md';
  const REGISTRY = 'registry/@skills/disk/SKILL.md';

  it.each([
    ['1.2.0', LOCAL],
    ['1.7.0', LOCAL],
    ['1.2.0', REGISTRY],
    ['1.7.0', REGISTRY],
  ])('should follow the body of the file: %s %s', async (syntax, file) => {
    const found = await contentOf(syntax, file, { 'project.prs': block('') });

    expect(found).toEqual(['BODY', 'PHASE-one']);
  });

  it.each(['1.2.0', '1.7.0'])('should be there once for each layer: %s', async (syntax) => {
    const found = await contentOf(syntax, LOCAL, {
      'base.prs': block(''),
      'project.prs': `@inherit ./base\n${block('', 'two')}`,
    });

    expect(found).toEqual(['BODY', 'PHASE-one', 'PHASE-two']);
  });

  it('should be there when the parent comes after the block', async () => {
    const found = await contentOf('1.7.0', LOCAL, {
      'base.prs': block(''),
      'project.prs': `${block('', 'two')}@inherit ./base\n`,
    });

    expect(found).toEqual(['BODY', 'PHASE-one', 'PHASE-two']);
  });

  it('should keep the order with a text which an extend appends', async () => {
    const found = await contentOf('1.7.0', LOCAL, {
      'project.prs': `${block('')}@extend skills.disk.content { """MORE""" }\n@extend skills {\n  @use ./two\n}\n`,
    });

    expect(found).toEqual(['BODY', 'PHASE-one', 'MORE', 'PHASE-two']);
  });

  it.each(['1.2.0', '1.7.0'])('should come from an @extend skills too: %s', async (syntax) => {
    const found = await contentOf(syntax, LOCAL, {
      'project.prs': '@skills { disk: {} }\n@extend skills {\n  @use ./one\n}\n',
    });

    expect(found).toEqual(['BODY', 'PHASE-one']);
  });

  it.each(['1.2.0', '1.7.0'])('should come from the @extend of the skill: %s', async (syntax) => {
    const found = await contentOf(syntax, LOCAL, {
      'project.prs': '@extend skills.disk {\n  @use ./one\n}\n',
    });

    expect(found).toEqual(['BODY', 'PHASE-one']);
  });

  it('should follow the content of an extend', async () => {
    const found = await contentOf('1.7.0', LOCAL, {
      'project.prs':
        '@skills { disk: {} }\n@extend skills {\n  disk: { content: "NEW" }\n  @use ./one\n}\n',
    });

    expect(found).toEqual(['NEW', 'PHASE-one']);
  });

  describe('the size limit', () => {
    const large = `${SKILL}${'x'.repeat(250 * 1024)}\n`;
    const phaseOf = (size: number): string =>
      `@skills { one: { description: "d" content: "${'y'.repeat(size * 1024)}" } }\n`;

    it('should count the body of the file and the phases', async () => {
      const files = { 'project.prs': block(''), 'one.prs': phaseOf(20), [LOCAL]: large };

      await expect(contentOf('1.7.0', LOCAL, files)).rejects.toThrow(
        /^Composed skill content exceeds size limit \(\d+ bytes > 262144 bytes\) for skill 'disk' in .*project\.prs$/
      );
    });

    it.each([
      ['which has it from a file', { 'base.prs': block(''), [LOCAL]: large }, 'project.prs'],
      [
        'which imports it',
        { 'base.prs': `@use ./ext/disk\n${block('')}`, 'ext/disk/SKILL.md': large },
        'base.prs',
      ],
    ])('should count a skill of a parent %s', async (_name, base, file) => {
      const files = { 'one.prs': phaseOf(20), 'project.prs': '@inherit ./base\n', ...base };
      const skillFile = LOCAL in base ? LOCAL : 'skills/other/SKILL.md';

      const message = `for skill 'disk' in ${root}/${file}`;
      await expect(contentOf('1.7.0', skillFile, files)).rejects.toThrow(message);
    });

    it('should count a phase which has a file and phases', async () => {
      const files = {
        'project.prs': block(''),
        'one.prs': '@skills {\n  one: {}\n  @use ./two\n}\n',
        'two.prs': phaseOf(20).replace('one:', 'two:'),
        'skills/one/SKILL.md': large.replace('name: disk', 'name: one'),
      };

      await expect(contentOf('1.7.0', LOCAL, files)).rejects.toThrow('exceeds size limit');
    });

    it('should not count a text of a parent which the project replaces', async () => {
      const files = {
        'base.prs': block(''),
        'project.prs': '@inherit ./base\n@extend skills.disk { content: """NEW""" }\n',
        'one.prs': phaseOf(20),
        [LOCAL]: large,
      };

      expect(await contentOf('1.7.0', LOCAL, files)).toEqual(['NEW']);
    });

    it('should not count a file without phases', async () => {
      const files = {
        'project.prs': `@skills { disk: {} }\n@extend skills.disk.content { """MORE""" }\n`,
        [LOCAL]: `${large}${large}`,
      };

      await expect(contentOf('1.7.0', LOCAL, files)).resolves.toBeDefined();
    });
  });
});
