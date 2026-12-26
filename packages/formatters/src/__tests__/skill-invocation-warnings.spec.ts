import { describe, expect, it } from 'vitest';
import type { Program, SourceLocation, Value } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '../builtin-formatters.js';
import { formatProgram } from '../formatter-adapter.js';
import type { FormatOptions, FormatterWarning } from '../types.js';

const loc: SourceLocation = { file: 'skills.prs', line: 1, column: 1 };

function program(skills: Record<string, Value>): Program {
  return {
    type: 'Program',
    blocks: [
      {
        type: 'Block',
        name: 'skills',
        content: { type: 'ObjectContent', properties: skills, loc },
        loc,
      },
    ],
    uses: [],
    extends: [],
    loc,
  };
}

function invocationWarnings(
  target: keyof typeof BUILTIN_FORMATTERS,
  skill: Record<string, Value>,
  options: FormatOptions = {}
): FormatterWarning[] {
  const ast = program({ deploy: { description: 'Deploy.', content: 'Do it.', ...skill } });
  const formatter = new BUILTIN_FORMATTERS[target]();
  const { warnings = [] } = formatProgram(formatter, ast, { version: 'full', ...options });
  return warnings.filter(({ message }) => message.includes('"deploy"'));
}

describe('skill invocation warnings', () => {
  it('should say that Grok hides the skill from the model too', () => {
    expect(invocationWarnings('grok', { userInvocable: false })).toEqual([
      {
        code: 'PS4002',
        ruleName: 'target-compatibility',
        message:
          'Target "grok" hides a skill with "userInvocable: false" from the user and from the model, so nothing can use: "deploy".',
        suggestion:
          'Remove "userInvocable" to use the skill in Grok Build, or leave the skill out with "includeSkills" of the target.',
        location: loc,
      },
    ]);
  });

  it('should warn without a version, which writes the skill files', () => {
    expect(
      invocationWarnings('grok', { userInvocable: false }, { version: undefined })
    ).toHaveLength(1);
  });

  it('should not warn for version simple, which writes no skill files', () => {
    expect(invocationWarnings('grok', { userInvocable: false }, { version: 'simple' })).toEqual([]);
  });

  it('should read the frontmatter of a SKILL.md', () => {
    const warnings = invocationWarnings('grok', {
      __rawFrontmatter: 'name: deploy\ndescription: Deploy.\nuser-invocable: false',
    });

    expect(warnings).toHaveLength(1);
  });

  it.each<[string, Record<string, Value>, FormatOptions]>([
    ['a skill for the user', { userInvocable: true }, {}],
    ['a skill without the field', {}, {}],
    ['a file without the key', { __rawFrontmatter: 'name: deploy' }, {}],
    ['a file with broken YAML', { __rawFrontmatter: 'name: [' }, {}],
    ['a file with an unknown alias', { __rawFrontmatter: 'name: *none' }, {}],
    ['a file without keys', { __rawFrontmatter: 'deploy' }, {}],
    ['a version without skills', { userInvocable: false }, { version: 'multifile' }],
    ['no skills', { userInvocable: false }, { targetConfig: { includeSkills: false } }],
    ['other skills', { userInvocable: false }, { targetConfig: { includeSkills: ['other'] } }],
  ])('should not warn for %s', (_name, skill, options) => {
    expect(invocationWarnings('grok', skill, options)).toEqual([]);
  });

  it('should not warn for a block with only a text', () => {
    const ast = program({});
    ast.blocks[0]!.content = { type: 'TextContent', value: 'Use the skills.', loc };

    const { warnings } = formatProgram(new BUILTIN_FORMATTERS.grok(), ast, { version: 'full' });

    expect(warnings).toBeUndefined();
  });

  it.each(['claude', 'github', 'factory'] as const)('should not warn for %s', (target) => {
    expect(invocationWarnings(target, { userInvocable: false })).toEqual([]);
  });
});
