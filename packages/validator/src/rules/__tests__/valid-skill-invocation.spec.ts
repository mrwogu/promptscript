import { describe, expect, it } from 'vitest';
import type { SourceLocation, Value } from '@promptscript/core';
import type { ValidationMessage } from '../../types.js';
import { validSkillInvocation } from '../valid-skill-invocation.js';

type ReportedMessage = Omit<ValidationMessage, 'ruleId' | 'ruleName' | 'severity'>;

const loc: SourceLocation = { file: 'project.prs', line: 3, column: 1 };

function validate(skill: Value): ReportedMessage[] {
  const messages: ReportedMessage[] = [];
  validSkillInvocation.validate({
    ast: {
      type: 'Program',
      loc,
      uses: [],
      extends: [],
      blocks: [
        {
          type: 'Block',
          name: 'skills',
          content: { type: 'ObjectContent', properties: { deploy: skill }, loc },
          loc,
        },
      ],
    },
    report: (message) => messages.push(message),
    config: {},
  });
  return messages;
}

describe('PS050: valid-skill-invocation', () => {
  it('should name the skill, the field and the value', () => {
    expect(validate({ userInvocable: 'false' })).toEqual([
      {
        message:
          'Skill "deploy" has "false" for "userInvocable", which is not true or false, so the setting is ignored.',
        location: loc,
        suggestion: 'Write "userInvocable: true" or "userInvocable: false" without quotes.',
      },
    ]);
  });

  describe.each(['userInvocable', 'disableModelInvocation'])('%s', (field) => {
    it.each<[string, Value, string]>([
      ['a text', 'no', 'has "no" for'],
      ['a text block', { type: 'TextContent', value: ' true ', loc }, 'has "true" for'],
      ['a number', 0, 'has 0 for'],
      ['a list', [true], 'has a list for'],
      ['an object', { value: true }, 'has an object for'],
    ])('should warn about %s', (_name, value, expected) => {
      const messages = validate({ [field]: value });

      expect(messages).toHaveLength(1);
      expect(messages[0]?.message).toContain(expected);
    });

    it.each<[string, Value]>([
      ['true', true],
      ['false', false],
      ['null', null],
      ['a parameter without a value', '{{flag}}'],
    ])('should take %s', (_name, value) => {
      expect(validate({ [field]: value })).toEqual([]);
    });
  });

  describe('in the frontmatter of a SKILL.md', () => {
    const raw = (line: string): Value => ({ __rawFrontmatter: `name: deploy\n${line}\n` });

    it.each([
      ['user-invocable: "false"', 'has "false" for "user-invocable" in its SKILL.md'],
      ['disable-model-invocation: yes # why', 'has yes for "disable-model-invocation" in its'],
    ])('should warn about %s', (line, expected) => {
      const messages = validate(raw(line));

      expect(messages).toHaveLength(1);
      expect(messages[0]?.message).toContain(expected);
      expect(messages[0]?.location).toEqual(loc);
    });

    it.each([
      'user-invocable: false',
      'user-invocable: True # shown',
      'disable-model-invocation:',
      'disable-model-invocation: null',
      'disable-model-invocation: "{{flag}}"',
      'metadata:\n  user-invocable: "no"',
    ])('should take %s', (line) => {
      expect(validate(raw(line))).toEqual([]);
    });

    it.each([
      `"user-invocable": 'no'`,
      `'user-invocable' : 'no'`,
      `{ name: deploy, user-invocable: 'no', license: MIT }`,
      `{\n  "user-invocable": 'no'\n}`,
    ])('should read each form of a key: %s', (raw) => {
      expect(validate({ __rawFrontmatter: raw }).map(({ message }) => message)).toEqual([
        expect.stringContaining(`has 'no' for "user-invocable"`),
      ]);
      expect(validate({ __rawFrontmatter: raw.replace("'no'", 'false') })).toEqual([]);
    });

    it.each([
      ['enabled: "false"', 'has "false" for "enabled" in its SKILL.md'],
      ['enabled: yes', 'has yes for "enabled" in its SKILL.md'],
      ['enabled:', 'has no value for "enabled" in its SKILL.md'],
      ['enabled: ~ # later', 'has no value for "enabled" in its SKILL.md'],
    ])('should warn about %s', (line, expected) => {
      expect(validate(raw(line)).map(({ message }) => message)).toEqual([
        expect.stringContaining(expected),
      ]);
    });

    it('should take enabled with a boolean, and only in the frontmatter', () => {
      expect(validate(raw('enabled: false'))).toEqual([]);
      expect(validate({ enabled: 'no', __rawFrontmatter: 'name: deploy' })).toEqual([]);
    });

    it.each([
      ['{ name: deploy, metadata: { enabled: "no" }, description: "a, enabled: no" }', []],
      ['{ name: deploy, enabled: "no" }', ['has "no" for "enabled" in its SKILL.md']],
      ['{ name: deploy, enabled }', ['has no value for "enabled" in its SKILL.md']],
    ])('should read enabled in %s', (frontmatter, expected) => {
      expect(validate({ __rawFrontmatter: frontmatter }).map(({ message }) => message)).toEqual(
        expected.map((text) => expect.stringContaining(text) as unknown)
      );
    });

    it.each([
      `{ name: deploy, metadata: { user-invocable: "no" } }`,
      `{ name: deploy, description: "Ask, disable-model-invocation: maybe, user-invocable: no" }`,
      `{ name: deploy, description: 'Use {user-invocable: no}', user-invocable: false }`,
      `{ name: deploy, user-invocable: {{flag}} }`,
      `{ name: deploy, user-invocable, disable-model-invocation: ~ }`,
    ])('should read only the fields of the frontmatter: %s', (frontmatter) => {
      expect(validate({ __rawFrontmatter: frontmatter })).toEqual([]);
    });

    it.each([
      `{ name: deploy, metadata: { user-invocable: true }, user-invocable: [a, b] }`,
      `# Skill\n{ name: deploy, user-invocable: [a, b] } # end`,
    ])('should report the whole value of a field: %s', (frontmatter) => {
      expect(validate({ __rawFrontmatter: frontmatter }).map(({ message }) => message)).toEqual([
        expect.stringContaining('has [a, b] for "user-invocable"'),
      ]);
    });

    it('should report the value of a .prs file once', () => {
      const skill = { userInvocable: 'no', __rawFrontmatter: 'user-invocable: "no"' };

      expect(validate(skill).map(({ message }) => message)).toEqual([
        expect.stringContaining('for "userInvocable"'),
      ]);
    });
  });

  it('should take a skill without the fields', () => {
    expect(validate({ description: 'Deploy.' })).toEqual([]);
  });
});
