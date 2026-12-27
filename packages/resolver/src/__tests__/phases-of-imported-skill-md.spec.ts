import { extname, relative } from 'node:path';
import { skillReferenceSources } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import { blockEntry, useSkillProject } from './skill-project.js';

const skillMd = (definition = ''): string =>
  `---\nname: review\ndescription: Review\nparams:\n  language:\n    type: string\n${definition}---\n\nBODY {{language}} end.\n`;
const GO = '@extend skills.review {\n  language: "go"\n}\n';
const PHASE = '@extend skills {\n  @use ./ph\n}\n';
const NAMED = '@skills {\n  review: { language: "go" }\n  @use ./ph\n}\n';
const IMPORT = '@use ./lib/review\n';
const DEFAULT = '    default: rust\n';

describe.each(['1.2.0', '1.7.0'])(
  'phases of an imported SKILL.md with a parameter: %s',
  (syntax) => {
    const project = useSkillProject();

    const resolve = (
      files: Record<string, string>,
      definition?: string
    ): ReturnType<typeof project.resolve> => {
      const meta = `@meta { id: "t" syntax: "${syntax}" }\n`;
      const sources = {
        'ph.prs': '@knowledge { """PH""" }\n',
        'other.prs': '@knowledge { """OTHER""" }\n',
        ...files,
      };
      return project.resolve({
        'lib/review/SKILL.md': skillMd(definition),
        ...Object.fromEntries(Object.entries(sources).map(([name, text]) => [name, meta + text])),
      });
    };

    const cases: [string, Record<string, string>, string[]][] = [
      ['the value after the phase', { 'project.prs': IMPORT + PHASE + GO }, ['PH']],
      ['the value before the phase', { 'project.prs': IMPORT + GO + PHASE }, ['PH']],
      [
        'phases in two steps',
        { 'project.prs': `${IMPORT}${PHASE}@extend skills {\n  @use ./other\n}\n${GO}` },
        ['PH', 'OTHER'],
      ],
      [
        'an inherited import',
        { 'base.prs': IMPORT, 'project.prs': `@inherit ./base\n${PHASE}${GO}` },
        ['PH'],
      ],
      [
        'an inherited import with the phase',
        { 'base.prs': IMPORT + PHASE, 'project.prs': `@inherit ./base\n${GO}` },
        ['PH'],
      ],
      [
        'a phase in both files',
        {
          'base.prs': IMPORT + PHASE,
          'project.prs': `@inherit ./base\n@extend skills {\n  @use ./other\n}\n${GO}`,
        },
        ['PH', 'OTHER'],
      ],
      [
        'the named form over a base',
        { 'base.prs': IMPORT, 'project.prs': `@inherit ./base\n${NAMED}` },
        ['PH'],
      ],
      [
        'the named form with the phase in a base',
        {
          'base.prs': IMPORT,
          'middle.prs': '@inherit ./base\n@skills {\n  review: {}\n  @use ./ph\n}\n',
          'project.prs': `@inherit ./middle\n${GO}`,
        },
        ['PH'],
      ],
      ...(syntax === '1.2.0'
        ? []
        : ([
            ['the named form below the import', { 'project.prs': IMPORT + NAMED }, ['PH']],
            [
              'the named form above the @inherit',
              { 'base.prs': IMPORT, 'project.prs': `${NAMED}@inherit ./base\n` },
              ['PH'],
            ],
          ] as [string, Record<string, string>, string[]][])),
    ];

    describe.each([
      ['without a default', ''],
      ['with a default', DEFAULT],
    ])('%s', (_name, definition) => {
      it.each(cases)('should follow the filled body: %s', async (_case, files, phases) => {
        const { ast, errors } = await resolve(files, definition);

        expect(errors).toEqual([]);
        const { content } = blockEntry(ast, 'skills', 'review');
        const text = (content as { value: string }).value;
        expect(text.startsWith('BODY go end.\n\n## Phase 1')).toBe(true);
        expect(text.match(/BODY|\bPH\b|OTHER/g)).toEqual(['BODY', ...phases]);
      });
    });

    it.each([
      ['in the project', { 'project.prs': IMPORT + PHASE }],
      ['in a base', { 'base.prs': IMPORT + PHASE, 'project.prs': '@inherit ./base\n' }],
    ])('should be an error when nothing gives the value: %s', async (_name, files) => {
      await expect(resolve(files)).rejects.toThrow(
        "Missing required skill parameter: language of skill 'review'"
      );
    });

    it('should keep a text which an @extend puts in the place of the body', async () => {
      const { ast, errors } = await resolve({
        'project.prs': `${IMPORT}${PHASE}@extend skills {\n  review: { content: "NEW" }\n}\n${GO}`,
      });

      expect(errors).toEqual([]);
      expect(JSON.stringify(blockEntry(ast, 'skills', 'review')['content'])).toContain('"NEW"');
    });
  }
);

describe.each(['1.2.0', '1.7.0'])('references of phases of an imported SKILL.md: %s', (syntax) => {
  const project = useSkillProject();
  const PH = '@skills { ph: { description: "x" content: "PH" references: ["p.md"] } }\n';
  const Q = '@extend skills.review {\n  references: ["q.md"]\n}\n';
  const own = (references: string): string =>
    `---\nname: review\ndescription: Review\n${references}---\n\nBODY\n`;
  const OWN = own('references:\n  - a.md\n');

  async function referencesOf(files: Record<string, string>): Promise<Record<string, string[]>> {
    const meta = `@meta { id: "t" syntax: "${syntax}" }\n`;
    const references = { 'lib/review/a.md': 'a', 'p.md': 'p', 'q.md': 'q', 'own.md': 'o' };
    const sources = Object.entries({ 'ph.prs': PH, ...references, ...files }).map(
      ([name, text]) => [name, name.endsWith('.prs') ? meta + text : text]
    );
    const { ast, errors } = await project.resolve(Object.fromEntries(sources));
    expect(errors).toEqual([]);
    const skill = blockEntry(ast, 'skills', 'review');
    expect(Object.keys(skill)).not.toContain('__addedReferences');
    expect(Object.keys(skill)).not.toContain('__listsFile');
    const paths = skill['references'] as string[];
    return Object.fromEntries(
      paths.map((path) => [
        path,
        skillReferenceSources(skill, '', path)
          .map((file) => relative(project.path(''), file))
          .filter((file) => extname(file) !== ''),
      ])
    );
  }

  const FROM = {
    'a.md': ['lib/review/SKILL.md'],
    'p.md': ['ph.prs'],
    'q.md': ['project.prs'],
  };
  const pick = (names: string[]): Record<string, string[]> =>
    Object.fromEntries(names.map((name) => [name, FROM[name as keyof typeof FROM]]));

  it.each<[string, Record<string, string>, string[]]>([
    ['a phase', { 'project.prs': IMPORT + PHASE }, ['a.md', 'p.md']],
    ['a path after the phase', { 'project.prs': IMPORT + PHASE + Q }, ['a.md', 'p.md', 'q.md']],
    ['a path before the phase', { 'project.prs': IMPORT + Q + PHASE }, ['a.md', 'q.md', 'p.md']],
    ['a path without a phase', { 'project.prs': IMPORT + Q }, ['a.md', 'q.md']],
    [
      'a phase in a base',
      { 'base.prs': IMPORT + PHASE, 'project.prs': `@inherit ./base\n${Q}` },
      ['a.md', 'p.md', 'q.md'],
    ],
    [
      'the named form',
      {
        'base.prs': IMPORT,
        'project.prs': '@inherit ./base\n@skills {\n  review: {}\n  @use ./ph\n}\n',
      },
      ['a.md', 'p.md'],
    ],
    [
      'a removed path',
      { 'project.prs': `${IMPORT}${PHASE}@extend skills.review { references: ["!a.md"] }\n` },
      ['p.md'],
    ],
  ])('should keep the paths of both: %s', async (_name, files, expected) => {
    const found = await referencesOf({ 'lib/review/SKILL.md': OWN, ...files });

    expect(Object.entries(found)).toEqual(Object.entries(pick(expected)));
  });

  it.each([
    ['a phase', PHASE, 'p.md', 'ph.prs'],
    ['an @extend', Q, 'q.md', 'project.prs'],
  ])(
    'should keep the paths next to a SKILL.md of the project: %s',
    async (_name, body, path, file) => {
      const skillFile = '.promptscript/skills/review/SKILL.md';
      const found = await referencesOf({
        [skillFile]: OWN,
        '.promptscript/skills/review/a.md': 'a',
        'project.prs': `@skills { review: { references: ["own.md"] } }\n${body}`,
      });

      expect(found).toEqual({
        'a.md': [skillFile],
        'own.md': ['project.prs'],
        [path]: [file],
      });
    }
  );

  it.each([
    ['a removed path', '["!a.md"]', []],
    ['an added path, after the ones of the SKILL.md', '["own.md"]', ['a.md', 'own.md']],
  ])(
    'should keep the changes of an @extend which also replaces the content: %s',
    async (_name, references, expected) => {
      const files = { '@skills/review/SKILL.md': OWN, '@skills/review/a.md': 'a' };
      const fields = `{ content: "NEW" references: ${references} }`;

      for (const extend of [
        `@extend skills { review: ${fields} }\n`,
        `@extend skills.review ${fields}\n`,
      ]) {
        const found = await referencesOf({
          ...files,
          'project.prs': `@use @skills/review\n${extend}`,
        });

        expect(Object.keys(found)).toEqual(expected);
      }
    }
  );

  it('should look for a path of both next to the SKILL.md first', async () => {
    const skillFile = '.promptscript/skills/review/SKILL.md';
    const found = await referencesOf({
      [skillFile]: own('references:\n  - p.md\n'),
      '.promptscript/skills/review/p.md': 'p',
      'project.prs': `@skills { review: {} }\n${PHASE}`,
    });

    expect(found).toEqual({ 'p.md': [skillFile, 'ph.prs'] });
  });
});
