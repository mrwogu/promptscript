import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ObjectContent } from '@promptscript/core';
import { Resolver, type ResolvedAST } from '../resolver.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

interface Options {
  imported?: string;
  declaration?: string;
  registry?: boolean;
  project?: string;
  reverse?: boolean;
  files?: Record<string, string>;
}

async function resolve(options: Options = {}): Promise<{ result: ResolvedAST; root: string }> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-inherit-order-'));
  directories.push(root);
  const imported = options.imported ?? 'ext/review/SKILL.md';
  const use = '@use ./' + imported;
  const files: Record<string, string> = {
    [imported]: '---\nname: review\ndescription: Imported\n---\nIMPORTED body\n',
    'base.prs':
      '@meta { id: "base" syntax: "1.7.0" }\n' +
      '@skills { review: { ' +
      (options.declaration ?? 'description: "from parent"') +
      ' } }\n',
    'project.prs':
      [
        '@meta { id: "project" syntax: "1.7.0" }',
        ...(options.reverse ? ['@inherit ./base', use] : [use, '@inherit ./base']),
        options.project ?? '',
      ].join('\n') + '\n',
  };
  if (options.registry !== false) {
    files['registry/@skills/review/SKILL.md'] =
      '---\nname: review\ndescription: Registry\ninputs: { query: { type: string } }\n---\nREGISTRY body\n';
    files['registry/@skills/review/notes.md'] = 'REGISTRY resource\n';
  }
  Object.assign(files, options.files);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const resolver = new Resolver({
    registryPath: join(root, 'registry'),
    projectRoot: root,
    localPath: join(root, '.promptscript'),
  });
  return { result: await resolver.resolve(join(root, 'project.prs')), root };
}

function normalized(skills: unknown, root: string): unknown {
  const normalize = (value: string): string => value.split(root).join('<root>');
  return JSON.parse(
    JSON.stringify(skills, (_key, value: unknown) =>
      typeof value === 'string' ? normalize(value) : value
    ),
    (_key, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [normalize(key), entry]))
        : value
  );
}

async function reviewSkill(options: Options): Promise<{ text: string; value: unknown }> {
  const { result, root } = await resolve(options);
  expect(result.errors).toEqual([]);
  const blocks = result.canonicalAst!.blocks;
  const skill = blocks
    .filter((block) => block.name === 'skills')
    .map((block) => (block.content as ObjectContent).properties['review'])
    .find((value) => value !== undefined);
  const value = normalized(skill, root);
  return { text: JSON.stringify(value), value };
}

describe('a skill imported before inheriting a declaration of the same skill', () => {
  for (const imported of ['ext/review/SKILL.md', 'ext/review.md']) {
    it.each([
      ['a description', 'description: "from parent"', 'IMPORTED body'],
      ['no description', '', 'IMPORTED body'],
      ['its own content', 'description: "from parent" content: "PARENT body"', 'PARENT body'],
    ])(
      'should keep the result without the registry for ' + imported + ' with %s',
      async (_name, declaration, body) => {
        const without = await reviewSkill({ imported, declaration, registry: false });
        const withRegistry = await reviewSkill({ imported, declaration, registry: true });

        expect(without.text).toContain(body);
        expect(withRegistry.text).toContain(body);
        expect(withRegistry.text).not.toContain('REGISTRY');
        expect(withRegistry.value).toEqual(without.value);
      }
    );
  }

  it('should use the registry when the inherited skill is not imported', async () => {
    const skill = await reviewSkill({
      imported: 'ext/other/SKILL.md',
      files: {
        'ext/other/SKILL.md': '---\nname: other\ndescription: Other\n---\nOTHER body\n',
      },
    });
    expect(skill.text).toContain('REGISTRY body');
    expect(skill.text).toContain('REGISTRY resource');
  });

  it('should keep the inputs of the registry skill for an override', async () => {
    const skill = await reviewSkill({
      files: {
        'project.prs':
          '@meta { id: "project" syntax: "1.7.0" }\n@inherit ./base\n@override skills.review.inputs { query: { description: "Changed" type: string } }\n',
      },
    });
    expect(skill.value).toMatchObject({
      inputs: { query: { description: 'Changed', type: { kind: 'string' } } },
    });
  });

  it.each([false, true])(
    'should keep the imported skill through nested inheritance, extended: %s',
    async (extended) => {
      const files = {
        'middle.prs':
          '@meta { id: "middle" syntax: "1.7.0" }\n@inherit ./base\n' +
          (extended ? '@extend skills.review { license: "MIT" }\n' : ''),
        'project.prs':
          '@meta { id: "project" syntax: "1.7.0" }\n@use ./ext/review/SKILL.md\n@inherit ./middle\n',
      };
      const without = await reviewSkill({ files, registry: false });
      const withRegistry = await reviewSkill({ files, registry: true });

      expect(withRegistry.text).toContain('IMPORTED body');
      expect(withRegistry.text).not.toMatch(/REGISTRY|query/);
      expect(withRegistry.value).toEqual(without.value);
    }
  );

  it.each([
    [
      'a license equal to the registry license',
      {
        'middle.prs':
          '@meta { id: "middle" syntax: "1.7.0" }\n@inherit ./base\n@extend skills.review { license: "MIT" }\n',
        'project.prs':
          '@meta { id: "project" syntax: "1.7.0" }\n@use ./ext/review/SKILL.md\n@inherit ./middle\n',
      },
      '"license":"MIT"',
    ],
    [
      'nested metadata changed in the middle file',
      {
        'middle.prs':
          '@meta { id: "middle" syntax: "1.7.0" }\n@inherit ./base\n@extend skills.review.metadata { team: "local" }\n',
        'project.prs':
          '@meta { id: "project" syntax: "1.7.0" }\n@use ./ext/review/SKILL.md\n@inherit ./middle\n',
      },
      '"team":"local"',
    ],
    [
      'a parameterized middle file',
      {
        'middle.prs':
          '@meta { id: "middle" syntax: "1.7.0" params: { who: string } }\n@inherit ./base\n',
        'project.prs':
          '@meta { id: "project" syntax: "1.7.0" }\n@use ./ext/review/SKILL.md\n@inherit ./middle(who: "bob")\n',
      },
      'IMPORTED body',
    ],
    [
      'a base file which gets the skill from @use',
      {
        'base.prs': '@meta { id: "base" syntax: "1.7.0" }\n@use ./shared\n',
        'shared.prs':
          '@meta { id: "shared" syntax: "1.7.0" }\n@skills { review: { description: "from shared" } }\n',
      },
      'IMPORTED body',
    ],
  ] as const)('should keep the imported skill for %s', async (_name, extra, expected) => {
    const registry =
      '---\nname: review\ndescription: Registry\nlicense: MIT\nmetadata: { owner: registry-owner }\n---\nREGISTRY body\n';
    const without = await reviewSkill({ files: { ...extra }, registry: false });
    const withRegistry = await reviewSkill({
      files: { ...extra, 'registry/@skills/review/SKILL.md': registry },
      registry: true,
    });
    expect(withRegistry.text).toContain(expected);
    expect(withRegistry.text).not.toMatch(/REGISTRY|registry-owner/);
    expect(withRegistry.value).toEqual(without.value);
  });

  it.each([false, true])(
    'should cache inherited files separately with and without earlier imports, imported first: %s',
    async (importedFirst) => {
      const { root } = await resolve({
        files: {
          'plain.prs': '@meta { id: "plain" syntax: "1.7.0" }\n@inherit ./base\n',
        },
      });
      const resolver = new Resolver({
        registryPath: join(root, 'registry'),
        projectRoot: root,
        localPath: join(root, '.promptscript'),
      });
      const order = importedFirst ? ['project.prs', 'plain.prs'] : ['plain.prs', 'project.prs'];
      for (const file of order) {
        const result = await resolver.resolve(join(root, file));
        expect(result.errors).toEqual([]);
        const text = JSON.stringify(result.canonicalAst!.blocks);
        if (file === 'project.prs') {
          expect(text).toContain('IMPORTED body');
          expect(text).not.toContain('REGISTRY body');
        } else {
          expect(text).toContain('REGISTRY body');
        }
      }
    }
  );

  it.each([false, true])('should refuse the reverse order, registry: %s', async (registry) => {
    const { result } = await resolve({ registry, reverse: true });
    expect(result.errors.map((error) => error.message).join('\n')).toContain(
      'Duplicate skill name(s) detected'
    );
  });
  it.each([false, true])(
    'should resolve an independent composed phase with its registry skill, nested: %s',
    async (nested) => {
      const inherited = {
        'middle.prs': '@meta { id: "middle" syntax: "1.7.0" }\n@inherit ./base\n',
      };
      const { result } = await resolve({
        files: {
          ...inherited,
          'base.prs':
            '@meta { id: "base" syntax: "1.7.0" }\n@skills {\n workflow: { content: "Workflow header" }\n @use ./phase\n}\n',
          'phase.prs':
            '@meta { id: "phase" syntax: "1.7.0" }\n@skills { review: { description: "Phase description" } }\n',
          ...(nested
            ? {
                'project.prs':
                  '@meta { id: "project" syntax: "1.7.0" }\n@use ./ext/review/SKILL.md\n@inherit ./middle\n',
              }
            : {}),
        },
      });
      expect(result.errors).toEqual([]);
      const properties = (
        result.canonicalAst!.blocks.find((block) => block.name === 'skills')!
          .content as ObjectContent
      ).properties as Record<string, Record<string, unknown>>;
      expect(properties['workflow']!['content']).toMatchObject({
        value: expect.stringContaining('REGISTRY body'),
      });
      expect(JSON.stringify(properties['review'])).toContain('IMPORTED body');
      expect(JSON.stringify(properties['review'])).not.toContain('REGISTRY');
    }
  );

  it('should keep inputs available to an override in an intermediate inherited file', async () => {
    const imported =
      '---\nname: review\ndescription: Same\ninputs: { query: { type: string } }\n---\nIMPORTED body\n';
    const registry =
      '---\nname: review\ndescription: Same\ninputs: { query: { type: string } }\n---\nREGISTRY body\n';
    const { result } = await resolve({
      declaration: 'description: "Same"',
      files: {
        'ext/review/SKILL.md': imported,
        'registry/@skills/review/SKILL.md': registry,
        'middle.prs':
          '@meta { id: "middle" syntax: "1.7.0" }\n@inherit ./base\n@override skills.review.inputs.query { description: "Changed" type: "string" }\n',
        'project.prs':
          '@meta { id: "project" syntax: "1.7.0" }\n@use ./ext/review/SKILL.md\n@inherit ./middle\n',
      },
    });
    expect(result.errors).toEqual([]);
    const properties = (
      result.canonicalAst!.blocks.find((block) => block.name === 'skills')!.content as ObjectContent
    ).properties;
    const review = properties['review'] as Record<string, unknown>;
    expect(review['content']).toMatchObject({ value: 'IMPORTED body' });
    expect(review['inputs']).toEqual({ query: { description: 'Changed', type: 'string' } });
    expect(JSON.stringify(result.canonicalAst!.blocks)).not.toMatch(/REGISTRY/);
  });
});
