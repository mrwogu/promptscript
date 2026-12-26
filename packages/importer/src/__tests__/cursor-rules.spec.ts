import { describe, expect, it } from 'vitest';
import { detectFormat } from '../detector.js';
import { importContent } from '../importer.js';

const RULE = '# React\n\n- Use function components.\n';

function rule(frontmatter: string): string {
  return `---\n${frontmatter}\n---\n\n${RULE}`;
}

function importRule(content: string): ReturnType<typeof importContent> {
  return importContent(content, '/repo/.cursor/rules/react.mdc');
}

describe('Cursor rule files', () => {
  it('are parsed by the cursor parser', () => {
    expect(detectFormat('.cursor/rules/react.mdc')).toBe('cursor');
  });

  it('becomes a guard with the globs and the description', () => {
    const result = importRule(
      rule('description: React component rules\nglobs: src/**/*.tsx, *.jsx\nalwaysApply: false')
    );

    expect(result.sections).toHaveLength(1);
    expect(result.sections[0]).toMatchObject({
      targetBlock: 'guards',
      metadata: {
        applyTo: ['src/**/*.tsx', '*.jsx'],
        description: 'React component rules',
        warnings: [],
      },
    });
    expect(result.prsContent).not.toContain('alwaysApply');
    expect(result.prsContent).not.toContain('@identity');
  });

  it('reads a glob that starts with a star and a list of globs', () => {
    expect(importRule(rule('globs: **/*.ts')).sections[0]!.metadata?.['applyTo']).toEqual([
      '**/*.ts',
    ]);
    expect(importRule(rule('globs:\n  - a/**\n  - b/**')).sections[0]!.metadata).toMatchObject({
      applyTo: ['a/**', 'b/**'],
      description: 'React',
    });
  });

  it('keeps a rule that always applies global, without its frontmatter', () => {
    const result = importRule(
      rule('description: Base rules\nglobs: src/**\nalwaysApply: true\nowner: web')
    );

    expect(result.sections.map((section) => section.targetBlock)).toEqual(['context']);
    expect(result.prsContent).not.toContain('alwaysApply');
    expect(result.warnings.filter((warning) => warning.includes('frontmatter'))).toEqual(
      ['description', 'globs', 'owner'].map(
        (key) => `/repo/.cursor/rules/react.mdc: frontmatter key "${key}" was not imported`
      )
    );
  });

  it('warns once for a rule with several sections', () => {
    const content =
      '---\nalwaysApply: true\nowner: web\n---\n\n# One\n\nText.\n\n## Two\n\nMore.\n';

    const result = importRule(content);

    expect(result.sections).toHaveLength(2);
    expect(result.warnings.filter((warning) => warning.includes('"owner"'))).toHaveLength(1);
  });

  it('does not warn about an empty glob or description of a rule that always applies', () => {
    const result = importRule(rule('description:\nglobs:\nalwaysApply: true'));

    expect(result.warnings.filter((warning) => warning.includes('frontmatter'))).toEqual([]);
  });

  it.each([
    ['only a description', rule('description: When to write React\nalwaysApply: false')],
    ['no glob', rule('alwaysApply: false')],
    ['no frontmatter', RULE],
  ])('imports a rule with %s for every file, with a warning', (_name, content) => {
    const result = importRule(content);

    expect(result.sections[0]).toMatchObject({
      targetBlock: 'guards',
      metadata: { applyTo: ['**'], assumedApplyTo: true },
    });
    expect(result.warnings.join('\n')).toContain('so the rule applies to every file');
  });

  it.each(['false', 'true'])('says what the YAML parser said, alwaysApply %s', (always) => {
    const result = importRule(rule(`globs: ! a/**\nalwaysApply: ${always}`));

    expect(result.warnings.join('\n')).toContain('was read without the "!"');
  });

  it('warns about unknown keys and broken YAML', () => {
    expect(importRule(rule('globs: a/**\nowner: web')).warnings).toContain(
      '/repo/.cursor/rules/react.mdc: frontmatter key "owner" was not imported'
    );

    const broken = importRule(rule('globs: [a'));
    expect(broken.warnings.join('\n')).toContain('frontmatter is not valid YAML');
    expect(broken.prsContent).not.toContain('globs: [a');
  });

  it('reads globs and alwaysApply when the description holds a colon', () => {
    const result = importRule(rule('description: React: components\nglobs: src/**'));

    expect(result.sections[0]!.metadata).toMatchObject({
      applyTo: ['src/**'],
      description: 'React: components',
      warnings: [],
    });
  });

  it('warns about a space inside a glob', () => {
    const result = importRule(rule('globs: a/** b/**'));

    expect(result.warnings).toContain(
      '/repo/.cursor/rules/react.mdc: a "globs" value has a space in it, check that it is one glob'
    );
  });
});
