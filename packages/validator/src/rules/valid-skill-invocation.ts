import type { Value } from '@promptscript/core';
import type { ValidationRule } from '../types.js';
import { skillObjects, textOf } from './skill-fields.js';

const FIELDS = ['userInvocable', 'disableModelInvocation'] as const;

/** A parameter without a value can still get a boolean from the file which uses the skill. */
const HAS_PLACEHOLDER = /\{\{/;

function describeValue(value: Value | undefined): string {
  if (Array.isArray(value)) return 'a list';
  if (typeof value === 'object' && value !== null) return 'an object';
  return JSON.stringify(value);
}

/**
 * PS050: the settings of a skill which say who can start it must be booleans.
 *
 * Targets write only a boolean, so another value would be dropped.
 */
export const validSkillInvocation: ValidationRule = {
  id: 'PS050',
  name: 'valid-skill-invocation',
  description: 'userInvocable and disableModelInvocation of a skill must be true or false',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    for (const { skillName, skill, loc } of skillObjects(ctx.ast)) {
      for (const field of FIELDS) {
        const value = textOf(skill[field] as Value | undefined);
        if (value === undefined || value === null || typeof value === 'boolean') continue;
        if (typeof value === 'string' && HAS_PLACEHOLDER.test(value)) continue;

        ctx.report({
          message: `Skill "${skillName}" has ${describeValue(value)} for "${field}", which is not true or false, so the setting is ignored.`,
          location: loc,
          suggestion: `Write "${field}: true" or "${field}: false" without quotes.`,
        });
      }
    }
  },
};
