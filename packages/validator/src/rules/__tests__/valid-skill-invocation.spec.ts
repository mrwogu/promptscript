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

  it('should take a skill without the fields', () => {
    expect(validate({ description: 'Deploy.' })).toEqual([]);
  });
});
