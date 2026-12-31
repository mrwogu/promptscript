import { describe, expect, it } from 'vitest';
import { detectFormat } from '../detector.js';
import { rulesyncParser } from '../parsers/rulesync.js';

const FILE = '/p/.rulesync/rules/api/style.md';

function rule(header: string, body = 'Use strict mode.\n'): string {
  return `---\n${header}\n---\n\n${body}`;
}

function warningsOf(header: string): unknown {
  return rulesyncParser.parse(rule(header), FILE)[0]!.metadata?.['warnings'];
}

describe('rulesync rules', () => {
  it.each([
    ['for every file', 'targets: [claudecode]', ['**/*']],
    ['for some files', 'targets: [claudecode]\nglobs: ["src/**"]', ['src/**']],
  ])('makes an entry of a rule with a list of targets, %s', (_name, header, applyTo) => {
    const body = '# Style\n\nUse strict mode.\n\n## More\n\n- One\n';
    const sections = rulesyncParser.parse(rule(header, body), FILE, ['claude']);

    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({
      metadata: { applyTo, onlyFor: ['claude'], warnings: [] },
    });
    expect(sections[0]!.content).toMatch(/# Style\n\nUse strict mode\.\n\n## More\n\n- One/);
  });

  it('knows a rule by its folder, also one with the name of another format', () => {
    expect(detectFormat('/p/.rulesync/rules/CLAUDE.md')).toBe('rulesync');
    expect(detectFormat(String.raw`C:\p\.rulesync\rules\a.md`)).toBe('rulesync');
    expect(detectFormat('.rulesync/rules/a.md')).toBe('rulesync');
    expect(detectFormat('/p/.rulesync/commands/a.md')).toBe('generic');
  });

  it('does not take a folder whose name only ends the same', () => {
    expect(detectFormat('/p/old.rulesync/rules/CLAUDE.md')).toBe('claude');
  });

  it.each([
    ['/work/team/style.md', 'style'],
    [String.raw`C:\work\style.md`, 'style'],
    ['style.md', 'style'],
    ['/a/.rulesync/rules/b/.rulesync/rules/c/d.md', 'c-d'],
  ])('names the guard of %s', (file, name) => {
    const [section] = rulesyncParser.parse(rule('globs: ["src/**"]'), file);

    expect(section!.heading).toBe(name);
  });

  it.each([
    [
      'its globs',
      'description: Style\nglobs: ["src/**/*.ts", "test/**"]',
      ['src/**/*.ts', 'test/**'],
    ],
    [
      'its globs with an auto folder',
      'globs: ["packages/api/**"]\nagentsmd:\n  subprojectPath: auto',
      ['packages/api/**'],
    ],
    [
      'a folder with a comma in its name',
      'globs: ["docs/Smith, John/**", "", " src/** "]',
      ['docs/Smith, John/**', 'src/**'],
    ],
    ['globs in one text', 'globs: "a/**, b/**"', ['a/**', 'b/**']],
  ])('makes a guard for %s', (_name, header, applyTo) => {
    const sections = rulesyncParser.parse(rule(header), FILE);

    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({
      heading: 'api-style',
      content: 'Use strict mode.',
      metadata: { type: 'instruction', applyTo, warnings: [] },
    });
  });

  it.each([
    [
      'a folder without globs',
      'globs: ["**/*"]\nagentsmd:\n  subprojectPath: ./packages/api/',
      ['packages/api/**'],
      'the rule is now only for packages/api/** in every target (agentsmd.subprojectPath)',
    ],
    [
      'a folder next to globs',
      'globs: ["**/*.ts"]\nagentsmd:\n  subprojectPath: packages/api',
      ['**/*.ts'],
      'agentsmd.subprojectPath "packages/api" was not used, the rule keeps its globs **/*.ts',
    ],
    ...['../../outside', String.raw`..\outside`, 'a/../../b', '/etc', 'C:/x'].map(
      (path): [string, string, string[], string] => [
        `the folder ${path}`,
        `globs: ["**/*.ts"]\nagentsmd:\n  subprojectPath: '${path}'`,
        ['**/*.ts'],
        `agentsmd.subprojectPath "${path.replaceAll('\\', '/')}" is outside of the project and was not used`,
      ]
    ),
  ])('says what it did with %s', (_name, header, applyTo, warning) => {
    const [section] = rulesyncParser.parse(rule(header), FILE);

    expect(section!.metadata).toMatchObject({ applyTo, warnings: [warning] });
  });

  it.each([
    ['globs: ["src/**", 42]', ['src/**'], 'the rule keeps src/**'],
    ['globs: [42]', undefined, 'it has no other glob'],
    ['globs: { a: 1 }', undefined, 'it has no other glob'],
  ])('names a value of globs which is no text in %s', (header, applyTo, text) => {
    const [section] = rulesyncParser.parse(rule(header), FILE);

    expect(section!.metadata?.['applyTo']).toEqual(applyTo);
    expect(section!.metadata?.warnings).toEqual([
      `a value of "globs" is no text and was not used, ${text}`,
    ]);
  });

  it('names the limits which a root rule loses', () => {
    expect(warningsOf('root: true\ndescription: All')).toEqual([
      'frontmatter key "description" was not imported',
    ]);
    expect(warningsOf('root: true\nglobs: ["src/**"]\nagentsmd:\n  subprojectPath: a')).toEqual([
      'a root rule is for the whole project, without its globs src/**',
      'a root rule is for the whole project, without its agentsmd.subprojectPath "a"',
    ]);
    expect(warningsOf('agentsmd:\n  subprojectPath: ../b')).toEqual([
      'agentsmd.subprojectPath "../b" is outside of the project and was not used',
    ]);
  });

  it.each([
    ['a root rule', 'root: true\nglobs: ["**/*"]'],
    ['a personal root rule', 'localRoot: true'],
    ['a rule for every file', 'globs: ["**/*", "src/**"]'],
    ['a rule without globs', 'targets: ["*"]'],
    ['a rule for the folder .', 'agentsmd:\n  subprojectPath: "."'],
    ['a rule for the folder ./.', 'agentsmd:\n  subprojectPath: ./.'],
  ])('keeps the text of %s for the whole project', (_name, header) => {
    const sections = rulesyncParser.parse(
      rule(header, '# One\n\nText one.\n\n# Two\n\nText two.\n'),
      FILE
    );

    expect(sections.map((section) => section.content.trim())).toEqual(['Text one.', 'Text two.']);
    expect(sections[0]!.metadata).toEqual({ warnings: [] });
  });

  it('takes the title for a guard without a description', () => {
    const [section] = rulesyncParser.parse(rule('globs: ["a/**"]', '# Title\n\nText.\n'), FILE);

    expect(section!.metadata?.['description']).toBe('Title');
  });

  it.each([
    ['the only target', ['claude'], ['lib/**'], []],
    [
      'one of two',
      ['claude', 'cursor'],
      ['src/**'],
      ['frontmatter key "claudecode.paths" was not imported'],
    ],
  ])('takes the paths of Claude Code when it is %s', (_name, onlyFor, applyTo, warnings) => {
    const header =
      'globs: ["src/**"]\nclaudecode:\n  enabled: true\n  paths: ["lib/**"]\ncursor:\n  enabled: false';
    const [section] = rulesyncParser.parse(rule(header), FILE, onlyFor);

    expect(section!.metadata).toMatchObject({ applyTo, warnings });
  });

  it.each(['description: ""', 'description:', 'description: [a]'])(
    'takes the title for a guard with an empty %s',
    (header) => {
      const text = rule(`globs: ["a/**"]\n${header}`, '# Title\n\nText.\n');

      expect(rulesyncParser.parse(text, FILE)[0]!.metadata?.['description']).toBe('Title');
    }
  );

  it('names what it does not take', () => {
    expect(warningsOf('targets: [claudecode, cursor]')).toEqual([
      'the rule was only for claudecode, cursor, now it is for every target',
    ]);
    expect(
      warningsOf('description: d\ncursor:\n  alwaysApply: true\nagentsmd:\n  other: 1')
    ).toEqual([
      'frontmatter key "description" was not imported',
      'frontmatter key "cursor.alwaysApply" was not imported',
      'frontmatter key "agentsmd.other" was not imported',
    ]);
    expect(warningsOf('globs: [')).toEqual([
      'frontmatter is not valid YAML, so its keys were not imported',
    ]);
  });

  it('reads a file without a header', () => {
    const sections = rulesyncParser.parse('Only text.\n');

    expect(sections[0]!.content.trim()).toBe('Only text.');
  });
});
