import type { ValidationRule } from '../types.js';
import { blockEntries, skillEntry, skillFields, textOf } from './skill-fields.js';

const VALID_PARAM_TYPES = new Set(['string', 'number', 'boolean', 'enum']);

/**
 * PS015: Valid skill parameter definitions
 *
 * Validates parameters defined in @skills block entries:
 * - Param type is a known type (string, number, boolean, enum)
 * - No duplicate param names within a skill
 * - Enum params should have options defined
 */
export const skillParams: ValidationRule = {
  id: 'PS015',
  name: 'skill-params',
  description: 'Validate parameter definitions in @skills block',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    const skillsBlock = ctx.ast.blocks.find((b) => b.name === 'skills');
    const skills = blockEntries(skillsBlock);
    if (!skillsBlock) {
      return;
    }

    for (const [skillName, skillValue] of Object.entries(skills)) {
      const paramsObj = skillFields(skillEntry(skillValue)?.['params']);
      if (!paramsObj) continue;

      const seenNames = new Set<string>();

      for (const [paramName, paramDef] of Object.entries(paramsObj)) {
        // Check for duplicate param names
        if (seenNames.has(paramName)) {
          ctx.report({
            message: `Skill "${skillName}": duplicate parameter "${paramName}"`,
            location: skillsBlock.loc,
            suggestion: 'Remove the duplicate parameter definition',
          });
        }
        seenNames.add(paramName);

        // If param definition is an object with type, validate it
        const defObj = skillFields(paramDef);
        if (defObj) {
          const typeVal = textOf(defObj['type']);

          if (typeof typeVal === 'string' && !VALID_PARAM_TYPES.has(typeVal)) {
            ctx.report({
              message: `Skill "${skillName}": parameter "${paramName}" has unknown type "${typeVal}"`,
              location: skillsBlock.loc,
              suggestion: `Use one of: ${[...VALID_PARAM_TYPES].join(', ')}`,
            });
          }

          // Check enum has options
          if (typeVal === 'enum') {
            const options = defObj['options'];
            if (options !== undefined && !Array.isArray(options)) {
              ctx.report({
                message: `Skill "${skillName}": options of parameter "${paramName}" must be a list`,
                location: skillsBlock.loc,
              });
            } else if (options === undefined || options.length === 0) {
              ctx.report({
                message: `Skill "${skillName}": enum parameter "${paramName}" has no options defined`,
                location: skillsBlock.loc,
                suggestion: 'Add options array for enum parameter',
              });
            }
          }
        }
      }
    }
  },
};
