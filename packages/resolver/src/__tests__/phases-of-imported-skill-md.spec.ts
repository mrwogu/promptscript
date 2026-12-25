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
