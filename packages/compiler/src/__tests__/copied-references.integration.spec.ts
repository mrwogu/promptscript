import { symlinkSync } from 'node:fs';
import { join, relative } from 'node:path';
import { TARGET_CAPABILITIES } from '@promptscript/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const TARGETS = Object.keys(TARGET_CAPABILITIES);
const meta = (syntax: string): string => `@meta { id: "t" syntax: "${syntax}" }\n`;
const skill = (name: string, path?: string): string => {
  const references = path ? `references: ["${path}"] ` : '';
  return (
    `@skills { ${name}: { description: "d" content: "See [n](./references/n.md)" ` +
    `${references}} }\n`
  );
};
const skillMd = (name: string, path: string): string =>
  `---\nname: ${name}\ndescription: d\nreferences:\n  - ${path}\n---\n\nSee [n](./references/n.md)\n`;

type Files = Record<string, string>;

describe('the files in references of a skill in the output', () => {
  afterEach(removeTempProjects);

  function project(files: Files, syntax = '1.7.0'): string {
    return createTempProject(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => [
          name,
          name.endsWith('.prs') ? meta(syntax) + text : text,
        ])
      )
    );
  }

  async function compileAt(root: string, targets: string[] = ['claude']) {
    const compiler = createProjectCompiler(root, targets, {
      resolver: { registryPath: root, skills: { universalDir: '.agents' } },
    });
    const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));
    const all = [...outputs.values()].flatMap((output) => [
      output,
      ...(output.additionalFiles ?? []),
    ]);
    const start = '.claude/skills/s/';
    return {
      all: new Map(all.map(({ path, content }) => [path, content])),
      copied: Object.fromEntries(
        all
          .filter(({ path }) => path.startsWith(start) && !path.endsWith('SKILL.md'))
          .map(({ path, content }) => [path.slice(start.length), content])
      ),
      errors: errors.map(({ message }) => message),
      places: errors.map(({ location }) =>
        location ? `${relative(root, location.file ?? '')}:${location.line}` : 'no place'
      ),
    };
  }

  const compileFiles = (files: Files, syntax?: string) => compileAt(project(files, syntax));

  it.each(TARGETS)('should be the ones which a SKILL.md gives: %s', async (target) => {
    const files = { 'references/n.md': 'Note text' };
    const inPrs = project({ ...files, 'project.prs': skill('s', './references/n.md') });
    const folder = 'lib/s';
    const inSkillMd = project({
      [`${folder}/SKILL.md`]: skillMd('s', './references/n.md'),
      [`${folder}/references/n.md`]: 'Note text',
      'project.prs': `@use ./${folder}\n`,
    });

    const [prs, native] = [await compileAt(inPrs, [target]), await compileAt(inSkillMd, [target])];

    const withNote = ({ all }: typeof prs): string[] =>
      [...all].filter(([, content]) => content.includes('Note text')).map(([path]) => path);
    expect([...prs.errors, ...native.errors]).toEqual([]);
    expect(withNote(prs)).toEqual(withNote(native));
  });

  const PHASE = { 'lib/ph.prs': skill('ph', './n.md'), 'lib/n.md': 'n' };
  const PHASE_MD = { 'lib/ph/SKILL.md': skillMd('ph', './n.md'), 'lib/ph/n.md': 'n' };
  const inline = (path: string): string =>
    `@skills {\n  s: { description: "d" content: "c" }\n  @use ${path}\n}\n`;
  const extended = (path: string): string => `${skill('s')}@extend skills {\n  @use ${path}\n}\n`;
  const PLACES: [string, Files][] = [
    ['the entry', { 'n.md': 'n', 'project.prs': skill('s', './n.md') }],
    [
      'an import',
      { 'lib/s.prs': skill('s', 'n.md'), 'lib/n.md': 'n', 'project.prs': '@use ./lib/s\n' },
    ],
    [
      'a base',
      { 'lib/s.prs': skill('s', 'n.md'), 'lib/n.md': 'n', 'project.prs': '@inherit ./lib/s\n' },
    ],
    [
      'an @extend',
      {
        'lib/n.md': 'n',
        'lib/x.prs': `${skill('s')}@extend skills.s { references: ["n.md"] }\n`,
        'project.prs': '@inherit ./lib/x\n',
      },
    ],
    ['an inline phase', { ...PHASE, 'project.prs': inline('./lib/ph') }],
    ['an inline phase of a SKILL.md', { ...PHASE_MD, 'project.prs': inline('./lib/ph') }],
    ['a phase of an @extend', { ...PHASE, 'project.prs': extended('./lib/ph') }],
    ['a SKILL.md phase of an @extend', { ...PHASE_MD, 'project.prs': extended('./lib/ph') }],
  ];

  it.each(PLACES.flatMap(([name, files]) => ['1.2.0', '1.7.0'].map((v) => [name, v, files])))(
    'should have the file of %s at syntax %s',
    async (_name, syntax, files) => {
      const { copied, errors } = await compileFiles(files as Files, syntax as string);

      expect(errors).toEqual([]);
      expect(copied).toEqual({ 'n.md': 'n' });
    }
  );

  it('should have the files of a phase of a phase', async () => {
    const { copied, errors } = await compileFiles({
      'a/n.md': 'n',
      'a/deep.prs': skill('deep', 'n.md'),
      'b/m.md': 'm',
      'b/ph.prs': `@skills {\n  ph: { description: "d" content: "c" references: ["m.md"] }\n  @use ../a/deep\n}\n`,
      'project.prs': inline('./b/ph'),
    });

    expect(errors).toEqual([]);
    expect(copied).toEqual({ 'n.md': 'n', 'm.md': 'm' });
  });

  it.each([
    ['!n.md', {}],
    ['!./n.md', {}],
  ])('should not have a removed file: %s', async (removed, copied) => {
    const result = await compileFiles({
      'lib/s.prs': skill('s', './n.md'),
      'lib/n.md': 'n',
      'project.prs': `@use ./lib/s\n@extend skills.s { references: ["${removed}"] }\n`,
    });

    expect(result).toMatchObject({ copied, errors: [] });
  });

  it('should have the file of the @extend which replaces one of the base', async () => {
    const result = await compileFiles({
      'lib/s.prs': skill('s', './n.md'),
      'lib/n.md': 'base',
      'n.md': 'own',
      'project.prs': '@use ./lib/s\n@extend skills.s { references: ["!n.md", "./n.md"] }\n',
    });

    expect(result).toMatchObject({ copied: { 'n.md': 'own' }, errors: [] });
  });

  it('should have the file next to an @override which lists a new path', async () => {
    const result = await compileFiles({
      'lib/s.prs': skill('s', './n.md'),
      'lib/n.md': 'n',
      'lib/new.md': 'base',
      'new.md': 'own',
      'project.prs': '@use ./lib/s\n@override skills.s.references { ["new.md"] }\n',
    });

    expect(result).toMatchObject({ copied: { 'new.md': 'own' }, errors: [] });
  });

  describe('with two files for one output path', () => {
    const base = { 'lib/s.prs': skill('s', './n.md'), 'lib/n.md': 'base', 'n.md': 'own' };
    const phases = '  @use ./a/ph\n  @use ./b/ph as other\n';
    const twoPhases = {
      'a/ph.prs': skill('ph', 'n.md'),
      'a/n.md': 'a',
      'b/ph.prs': skill('ph', './n.md'),
      'b/n.md': 'b',
      'project.prs': `@skills {\n  s: { description: "d" content: "c" }\n${phases}}\n`,
    };
    const skillFolder = { 'lib/s/SKILL.md': skillMd('s', 'n.md'), 'lib/s/n.md': 'base' };
    const CASES: [string, Files, string, string][] = [
      ['two phases', twoPhases, 'a/n.md', 'b/n.md'],
      [
        'the skill and a phase',
        {
          'n.md': 'own',
          'a/ph.prs': skill('ph', './n.md'),
          'a/n.md': 'a',
          'project.prs': `@skills {\n  s: { description: "d" content: "c" references: ["./n.md"] }\n  @use ./a/ph\n}\n`,
        },
        'n.md',
        'a/n.md',
      ],
      [
        'a SKILL.md and a phase',
        {
          ...skillFolder,
          'a/ph.prs': skill('ph', './n.md'),
          'a/n.md': 'a',
          'project.prs': '@use ./lib/s\n@extend skills {\n  @use ./a/ph\n}\n',
        },
        'lib/s/n.md',
        'a/n.md',
      ],
      [
        'a base and an @extend',
        {
          ...base,
          'project.prs': '@use ./lib/s\n@extend skills.s { references: ["./n.md"] }\n',
        },
        'lib/n.md',
        'n.md',
      ],
      [
        'an inherited skill and a local one',
        { ...base, 'project.prs': `@inherit ./lib/s\n${skill('s', './n.md')}` },
        'lib/n.md',
        'n.md',
      ],
      [
        'names which differ in case',
        {
          'N.md': 'upper',
          'lib/n.md': 'lower',
          'lib/s.prs': skill('s', 'n.md'),
          'project.prs': '@use ./lib/s\n@extend skills.s { references: ["N.md"] }\n',
        },
        'lib/n.md',
        'N.md',
      ],
    ];

    it.each(CASES)('should be an error: %s', async (_name, files, first, second) => {
      const { errors } = await compileFiles(files);

      expect(errors).toEqual([
        expect.stringMatching(
          /Skill "s" has two different files for the output path "\.?\/?n\.md"/i
        ),
      ]);
      expect(errors[0]).toContain(`${first} and ${second}. Rename one of them`);
    });

    it('should be no error when the files are the same', async () => {
      const result = await compileFiles({ ...twoPhases, 'b/n.md': 'a' });

      expect(result).toMatchObject({ copied: { 'n.md': 'a' }, errors: [] });
    });

    it('should be no error for a file next to the importing file which does not list it', async () => {
      const result = await compileFiles({ ...base, 'project.prs': '@use ./lib/s\n' });

      expect(result).toMatchObject({ copied: { 'n.md': 'base' }, errors: [] });
    });
  });

  it.each([
    ['a missing file', './gone.md', 'Reference file not found: gone.md'],
    ['a file of the .git folder', '.git/config', 'Unsafe path in references: .git/config'],
    ['its short name', 'GIT~1/config', 'Unsafe path in references: GIT~1/config'],
    ['its name with a dot', '.git./config', 'Unsafe path in references: .git./config'],
    ['its name with a space', 'a/.Git /x', 'Unsafe path in references: a/.Git /x'],
    ['the generated file', './SKILL.md', 'has the path of the generated SKILL.md'],
    ['a parent folder', '../x.md', 'Unsafe reference in skill "s": "../x.md"'],
  ])('should be an error for %s', async (_name, path, message) => {
    const root = project({
      'lib/s.prs': skill('s', path),
      'lib/.git/config': 'c',
      'lib/SKILL.md': 'c',
      'gone.md': 'a file of the project, not of the import',
      'x.md': 'x',
      'project.prs': '@use ./lib/s\n',
    });

    const { errors, copied } = await compileAt(root);

    expect(errors).toContainEqual(expect.stringContaining(message));
    expect(copied).toEqual({});
  });

  it.each([
    ['a link', 'lib/n.md', 'n.md', 'Unsafe symbolic link in references: n.md'],
    ['a linked folder', 'lib/refs', 'refs/n.md', 'Reference path escapes skill directory'],
  ])('should be an error for %s to another folder', async (_name, link, path, message) => {
    const root = project({
      'lib/s.prs': skill('s', path),
      'secret/n.md': 'secret',
      'project.prs': '@use ./lib/s\n',
    });
    symlinkSync(join(root, link.endsWith('.md') ? 'secret/n.md' : 'secret'), join(root, link));

    const { errors, copied } = await compileAt(root);

    expect(errors).toEqual([expect.stringContaining(message)]);
    expect(copied).toEqual({});
  });

  describe('the place of an error', () => {
    // The meta line is the first line, so the path of a skill is on line 7
    const long = (name: string, path: string): string =>
      `@skills {\n  ${name}: {\n    description: "d"\n    content: "c"\n    references: [\n      "${path}"\n    ]\n  }\n}\n`;
    const LAST = `@use ./lib/s\n@extend skills.s {\n  description: "e"\n  references: ["gone.md"]\n}\n`;
    const phaseOf = (path: string): string => `${skill('s')}@extend skills {\n  @use ${path}\n}\n`;
    const md = (name: string): string => skillMd(name, 'n.md');
    const CASES: [string, Files, string][] = [
      ['the entry', { 'project.prs': long('s', 'gone.md') }, 'project.prs:7'],
      [
        'an import',
        { 'lib/s.prs': long('s', 'gone.md'), 'project.prs': '@use ./lib/s\n' },
        'lib/s.prs:7',
      ],
      ['an @extend', { 'lib/s.prs': skill('s'), 'project.prs': LAST }, 'project.prs:5'],
      [
        'an import and an @extend with the same missing file',
        { 'lib/s.prs': long('s', 'gone.md'), 'project.prs': LAST },
        'project.prs:5',
      ],
      [
        'an @extend of a SKILL.md',
        { 'lib/s/SKILL.md': md('s'), 'lib/s/n.md': 'n', 'project.prs': LAST },
        'project.prs:5',
      ],
      [
        'an @override',
        {
          'lib/s.prs': skill('s', 'n.md'),
          'lib/n.md': 'n',
          'project.prs': '@use ./lib/s\n@override skills.s.references {\n  ["gone.md"]\n}\n',
        },
        'project.prs:4',
      ],
      [
        'a phase',
        { 'lib/ph.prs': long('ph', 'gone.md'), 'project.prs': phaseOf('./lib/ph') },
        'lib/ph.prs:7',
      ],
      [
        'a phase in a SKILL.md',
        {
          'lib/s/SKILL.md': md('s'),
          'lib/s/n.md': 'n',
          'lib/ph.prs': long('ph', 'gone.md'),
          'project.prs': '@use ./lib/s\n@extend skills {\n  @use ./lib/ph\n}\n',
        },
        'lib/ph.prs:7',
      ],
      [
        'a phase of a phase',
        {
          'lib/deep.prs': long('deep', 'gone.md'),
          'lib/ph.prs': '@skills {\n  ph: { description: "d" content: "c" }\n  @use ./deep\n}\n',
          'project.prs': phaseOf('./lib/ph'),
        },
        'lib/deep.prs:7',
      ],
      [
        'the second of two phases',
        {
          'a/ph.prs': long('ph', 'n.md'),
          'a/n.md': 'a',
          'b/ph.prs': long('ph', 'n.md'),
          'b/n.md': 'b',
          'project.prs': `${skill('s')}@extend skills {\n  @use ./a/ph\n  @use ./b/ph as b\n}\n`,
        },
        'b/ph.prs:3',
      ],
      [
        'an @extend with a file which the base has',
        {
          'lib/s.prs': long('s', 'gone.md'),
          'lib/gone.md': 'base',
          'gone.md': 'own',
          'project.prs': LAST,
        },
        'project.prs:5',
      ],
      ['the .git folder', { 'project.prs': long('s', '.git/config') }, 'project.prs:7'],
      ['the generated file', { 'project.prs': long('s', 'SKILL.md') }, 'project.prs:7'],
      ['a long s', { 'project.prs': long('s', '\u017fkill.md') }, 'project.prs:7'],
    ];

    it.each(
      CASES.flatMap(([name, files, place]) =>
        ['1.2.0', '1.7.0'].map((v) => [name, v, files, place])
      )
    )(
      'should be the line which lists the path: %s at syntax %s',
      async (_name, syntax, files, place) => {
        const { errors, places } = await compileFiles(files as Files, syntax as string);

        expect(errors).toEqual([
          expect.stringMatching(/not found: gone|different files|the \.git folder|generated SKILL/),
        ]);
        expect(places).toEqual([place]);
      }
    );
  });

  it.each([
    ['n', 'n/m.md'],
    ['n/m.md', 'n'],
  ])('should be an error when %s and %s need a file and a folder', async (first, second) => {
    const { errors } = await compileFiles({
      'lib/s.prs': skill('s', first),
      [`lib/${first}`]: 'base',
      [second]: 'own',
      'project.prs': `@use ./lib/s\n@extend skills.s { references: ["${second}"] }\n`,
    });

    expect(errors).toEqual([
      expect.stringContaining(
        `a file and a folder at the same output path: lib/${first} and ${second}`
      ),
    ]);
  });

  it('should be an error for one name in two forms of its letters', async () => {
    const [composed, decomposed] = ['\u00e9.md', 'e\u0301.md'];

    const { errors } = await compileFiles({
      'lib/s.prs': skill('s', composed),
      [`lib/${composed}`]: 'base',
      [decomposed]: 'own',
      'project.prs': `@use ./lib/s\n@extend skills.s { references: ["${decomposed}"] }\n`,
    });

    expect(errors).toEqual([expect.stringContaining('has two different files')]);
  });

  it('should stop at the limit for the size of all files', async () => {
    const names = Array.from({ length: 13 }, (_, index) => `n${index}.md`);
    const list = names.map((name) => `"${name}"`).join(', ');

    const { errors } = await compileFiles({
      ...Object.fromEntries(names.map((name) => [name, 'x'.repeat(1_000_000)])),
      'project.prs': `@skills { s: { description: "d" content: "c" references: [${list}] } }\n`,
    });

    expect(errors).toEqual(['Total skill resource size exceeds 10MB limit']);
  });

  it('should refuse a list with too many files, before it looks for them', async () => {
    const list = Array.from({ length: 4000 }, (_, index) => `"n${index}.md"`).join(', ');

    const { errors, places } = await compileFiles({
      'project.prs': `@skills { s: { description: "d" content: "c" references: [${list}] } }\n`,
    });

    expect(errors).toEqual(['Too many reference files (4000, max 100)']);
    expect(places).toEqual(['project.prs:2']);
  });

  it('should count the files beside a SKILL.md', async () => {
    const names = Array.from({ length: 100 }, (_, index) => `lib/s/n${index}.md`);

    const { errors } = await compileFiles({
      ...Object.fromEntries(names.map((name) => [name, name])),
      'lib/s/SKILL.md': '---\nname: s\ndescription: d\n---\n\ntext\n',
      'own.md': 'own',
      'project.prs': '@use ./lib/s\n@extend skills.s { references: ["own.md"] }\n',
    });

    expect(errors).toEqual(['Too many skill resource files (max 100)']);
  });

  describe('with a SKILL.md which is the one of the skill', () => {
    const folder = (path: string, note: string): Files => ({
      [`${path}/SKILL.md`]: skillMd('s', 'a.md'),
      [`${path}/a.md`]: note,
    });
    const OWN = folder('.promptscript/skills/s', 'own');
    const LIB = folder('lib/s', 'lib');
    const ENTRY = '@skills { s: { description: "d" } }\n';
    const NEAR = { 'a.md': 'near', 'references/n.md': 'near' };
    const MERGED = `@inherit ./b\n${ENTRY}`;

    it.each<[string, Files]>([
      ['over an import', { ...OWN, ...LIB, 'project.prs': '@use ./lib/s\n' }],
      [
        'over the import of a base',
        { ...OWN, ...LIB, 'b.prs': '@use ./lib/s\n', 'project.prs': '@inherit ./b\n' },
      ],
      [
        'over the import of a used file',
        { ...OWN, ...LIB, 'b.prs': '@use ./lib/s\n', 'project.prs': '@use ./b\n' },
      ],
      [
        'over the import of a base, with an entry',
        { ...OWN, ...LIB, 'b.prs': '@use ./lib/s\n', 'project.prs': MERGED },
      ],
      ['without an entry', { ...OWN, ...NEAR, 'project.prs': '' }],
      ['with an entry', { ...OWN, ...NEAR, 'project.prs': ENTRY }],
      ['in .agents', { ...folder('.agents/skills/s', 'own'), ...NEAR, 'project.prs': ENTRY }],
      [
        'of a base, with an entry',
        {
          ...folder('lib/skills/s', 'own'),
          ...NEAR,
          'lib/a.md': 'near',
          'b.prs': '@use ./lib/skills/s\n',
          'project.prs': MERGED,
        },
      ],
      [
        'with a phase',
        {
          ...OWN,
          ...NEAR,
          'ph.prs': skill('ph'),
          'project.prs': '@skills {\n  s: { description: "d" }\n  @use ./ph\n}\n',
        },
      ],
      [
        'with a path which an @extend adds',
        {
          ...OWN,
          ...NEAR,
          'b.md': 'b',
          'project.prs': `${ENTRY}@extend skills.s { references: ["b.md"] }\n`,
        },
      ],
      [
        'with other content',
        { ...OWN, ...NEAR, 'project.prs': `${ENTRY}@extend skills.s { content: "New" }\n` },
      ],
    ])('should have the file next to it: %s', async (_name, files) => {
      const { copied, errors } = await compileFiles(files);

      expect(errors).toEqual([]);
      expect(copied['a.md']).toBe('own');
    });

    it.each(['@inherit ./b\n', '@use ./b\n'])(
      'should have the files which a base with the skill lists too: %s',
      async (source) => {
        const { copied, errors } = await compileFiles({
          ...OWN,
          'n.md': 'n',
          'sub/m.md': 'm',
          'b.prs': '@skills { s: { description: "d" references: ["n.md", "sub/m.md"] } }\n',
          'project.prs': source,
        });

        expect(errors).toEqual([]);
        expect(copied).toEqual({ 'a.md': 'own', 'n.md': 'n', 'sub/m.md': 'm' });
      }
    );

    it('should be an error when a .prs file lists another file for the path', async () => {
      const { errors } = await compileFiles({
        ...OWN,
        ...NEAR,
        'project.prs': `${ENTRY}@extend skills.s { references: ["a.md"] }\n`,
      });

      expect(errors).toEqual([expect.stringContaining('has two different files')]);
    });
  });

  it('should warn about a directive in a copied file', async () => {
    const root = project({
      'references/n.md': '@skills { }',
      'project.prs': skill('s', './references/n.md'),
    });

    const { warnings } = await createProjectCompiler(root, ['claude']).compile(
      join(root, 'project.prs')
    );

    expect(warnings.map(({ ruleId }) => ruleId)).toContain('PS026');
  });
});
