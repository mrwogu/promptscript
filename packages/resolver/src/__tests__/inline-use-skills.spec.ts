import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blockBodyToContent, noopLogger } from '@promptscript/core';
import { Resolver } from '../resolver.js';

describe('the skills which get the phases of an inline @use', () => {
  const OWN = '@skills {\n  own: { description: "o" content: "o" }\n  @use ./phase\n}\n';
  const NAMED = '@skills {\n  base: {}\n  @use ./phase\n}\n';
  const ONLY = '@skills {\n  @use ./phase\n}\n';
  const EXTEND = '@extend skills {\n  @use ./phase\n}\n';
  const WITH_TEXT = OWN.replace('{\n', '{\n  """Intro"""\n');
  const cases: [string, string, string[], number?][] = [
    ['1.2.0', `@inherit ./base\n${OWN}`, ['own']],
    ['1.2.0', `${OWN}@inherit ./base\n`, ['own']],
    ['1.2.0', `@use ./base\n${OWN}`, ['own']],
    ['1.2.0', `@inherit ./base\n${NAMED}`, ['base']],
    ['1.2.0', `@use ./base\n${ONLY}`, []],
    ['1.7.0', `@inherit ./base\n${OWN}`, ['own']],
    ['1.7.0', `${OWN}@inherit ./base\n`, ['own']],
    ['1.7.0', `@use ./base\n${OWN}`, ['own']],
    ['1.7.0', `${OWN}@use ./base\n`, ['own']],
    ['1.7.0', `@use ./base\n${NAMED}`, ['base']],
    ['1.7.0', `${NAMED}@inherit ./base\n`, ['base']],
    ['1.7.0', `${NAMED}@inherit ./composed\n`, ['base']],
    [
      '1.7.0',
      '@skills { base: {} }\n@extend skills {\n  @use ./phase\n}\n@inherit ./base\n',
      ['base'],
    ],
    ['1.7.0', `@skills { own: "o" base: {} @use ./phase }\n@inherit ./base\n`, ['base'], 1],
    ['1.7.0', `@inherit ./base\n${ONLY}`, []],
    ['1.7.0', OWN.replace('./phase', './noted'), ['own']],
    ['1.2.0', WITH_TEXT, ['own']],
    ['1.7.0', WITH_TEXT, ['own']],
    ['1.7.0', `${WITH_TEXT}@inherit ./base\n`, ['own']],
    ['1.2.0', `${WITH_TEXT.replace('  @use ./phase\n', '')}${EXTEND}`, ['own']],
    ['1.7.0', `${WITH_TEXT.replace('  @use ./phase\n', '')}${EXTEND}`, ['own']],
    ['1.2.0', `@use ./base\n${EXTEND}`, ['base']],
    ['1.2.0', `@inherit ./base\n${OWN}${EXTEND}`, ['base', 'own']],
    ['1.2.0', '@inherit ./lib/extended\n', ['base']],
    ['1.2.0', `@inherit ./lib/extended\n${OWN}`, ['base', 'own']],
    ['1.7.0', `@use ./base\n${EXTEND}`, ['base']],
    ['1.7.0', '@inherit ./lib/extended\n', ['base']],
    ['1.2.0', `@inherit ./lib/old\n${OWN}`, ['own']],
    ['1.2.0', `@use ./lib/old\n${OWN}`, ['own']],
    ['1.7.0', `@inherit ./lib/old\n${OWN}`, ['own']],
    ['1.7.0', `${OWN}@use ./lib/old\n`, ['own']],
  ];
  const files = (syntax: string, project: string): Record<string, string> => {
    const meta = `@meta { id: "t" syntax: "${syntax}" }\n`;
    return {
      'phase.prs': `${meta}@skills { phase: { description: "p" content: "PHASE" } }\n`,
      'noted.prs': `${meta}@skills {\n  """Notes"""\n  noted: { description: "n" content: "PHASE" }\n}\n`,
      'shadow.prs': `${meta}@skills {\n  """Notes"""\n  a: { description: "s" content: "s" }\n}\n`,
      'strict.prs': `${meta}@skills {\n  """Notes"""\n  a: { description: "s" content: "s" sealed: ["content"] }\n}\n`,
      'base.prs': `${meta}@skills { base: { description: "b" content: "b" } }\n`,
      'lib/extended.prs': `${meta}@inherit ../base\n@extend skills {\n  @use ./inner\n}\n`,
      'lib/old.prs': `@meta { id: "o" syntax: "1.2.0" }\n@skills { old: { description: "o" content: "o" } }\n@extend skills {\n  @use ../other\n}\n`,
      'lib/inner.prs': `${meta}@skills { inner: { description: "i" content: "PHASE" } }\n`,
      'composed.prs': `${meta}@skills {\n  base: { description: "b" content: "b" }\n  @use ./other\n}\n`,
      'other.prs': `${meta}@skills { other: { description: "o" content: "OTHER" } }\n`,
      'project.prs': meta + project,
    };
  };
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-inline-use-')));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  async function resolveProject(syntax: string, project: string) {
    const warn = vi.fn();
    await mkdir(join(root, 'lib'));
    for (const [name, text] of Object.entries(files(syntax, project))) {
      await writeFile(join(root, name), text);
    }
    const resolver = new Resolver({
      registryPath: root,
      projectRoot: root,
      localPath: root,
      logger: { ...noopLogger, warn },
    });
    return { ...(await resolver.resolve(join(root, 'project.prs'))), warn };
  }

  it.each(cases)(
    'should be the ones of its block: %s %s',
    async (syntax, project, expected, warnings = expected.length === 0 ? 1 : 0) => {
      const { canonicalAst, errors, warn } = await resolveProject(syntax, project);

      expect(errors).toEqual([]);
      const block = canonicalAst?.blocks.find(({ name }) => name === 'skills');
      const content = block && blockBodyToContent(block.body);
      const skills = content && 'properties' in content ? content.properties : {};
      const text = content && 'text' in content ? content.text?.value : undefined;
      expect(text).toBe(project.includes('Intro') ? 'Intro' : undefined);
      const composed = Object.keys(skills).filter((name) =>
        JSON.stringify(skills[name]).includes('PHASE')
      );
      expect(composed).toEqual(expected);
      expect(JSON.stringify(skills['old'] ?? 'OTHER')).toContain('OTHER');
      expect(JSON.stringify(skills['own'] ?? '')).not.toContain('OTHER');
      expect(JSON.stringify(skills['base'] ?? '').split('PHASE').length).toBeLessThanOrEqual(2);
      expect(warn).toHaveBeenCalledTimes(warnings);
    }
  );

  it('should be in the history of a skill of a second block', async () => {
    const project = [
      '@skills { a: { description: "a" content: "a" } }',
      '@skills { c: { description: "c" content: "c" } @use ./phase }',
    ].join('\n');

    const { provenance } = await resolveProject('1.7.0', project);

    const content = provenance.entries.find(({ path }) => path === 'skills.c.content');
    expect(content?.history.map(({ operation }) => operation)).toEqual(['declaration', 'compose']);
  });

  it.each(['shadow', 'strict'])(
    'should report a skill name which %s.prs has in a block with a text',
    async (file) => {
      const project = `@skills { a: { description: "o" content: "OWN" } @use ./phase }\n@use ./${file}\n`;

      const { errors } = await resolveProject('1.7.0', project);

      expect(errors.map(({ message }) => message)).toEqual([
        expect.stringContaining('Duplicate skill name(s) detected'),
      ]);
    }
  );
});
