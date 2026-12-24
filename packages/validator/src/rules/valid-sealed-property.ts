import type { ValidationRule } from '../types.js';
import { SKILL_REPLACE_PROPERTY_NAMES } from '@promptscript/core';
import { skillObjects } from './skill-fields.js';

/** Replace-strategy properties that can be sealed. */
const REPLACE_PROPERTIES = new Set<string>(SKILL_REPLACE_PROPERTY_NAMES);

/**
 * PS029: Valid sealed property.
 *
 * Warns when the `sealed` list in a skill definition contains property names
 * that are not replace-strategy properties (and therefore have no effect).
 * Also warns on empty sealed arrays.
 */
export const validSealedProperty: ValidationRule = {
  id: 'PS029',
  name: 'valid-sealed-property',
  description: 'Sealed property names must be replace-strategy properties',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    for (const { skillName, skill, loc } of skillObjects(ctx.ast)) {
      const sealed = skill['sealed'];
      if (sealed === undefined || sealed === true) continue;

      if (Array.isArray(sealed)) {
        if (sealed.length === 0) {
          ctx.report({
            message: `Empty sealed list in skill '${skillName}' has no effect`,
            location: loc,
            severity: 'warning',
          });
          continue;
        }

        for (const entry of sealed) {
          if (typeof entry !== 'string') continue;
          if (!REPLACE_PROPERTIES.has(entry)) {
            ctx.report({
              message: `Sealed property '${entry}' in skill '${skillName}' is not a replace-strategy property and has no effect`,
              location: loc,
              severity: 'warning',
            });
          }
        }
      }
    }
  },
};
