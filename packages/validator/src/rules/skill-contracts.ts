import type { ValidationRule } from '../types.js';
import { blockEntries, skillEntry, skillFields, textOf } from './skill-fields.js';

const VALID_CONTRACT_TYPES = new Set(['string', 'number', 'boolean', 'enum']);

function validateContractFields(
  fields: Record<string, unknown>,
  fieldKind: 'input' | 'output',
  skillName: string,
  report: (msg: { message: string; suggestion?: string }) => void
): void {
  for (const [fieldName, fieldDef] of Object.entries(fields)) {
    const defObj = skillFields(fieldDef);
    if (!defObj) continue;

    const typeVal = textOf(defObj['type']);

    if (typeof typeVal === 'string' && !VALID_CONTRACT_TYPES.has(typeVal)) {
      report({
        message: `Skill "${skillName}": ${fieldKind} "${fieldName}" has unknown type "${typeVal}"`,
        suggestion: `Use one of: ${[...VALID_CONTRACT_TYPES].join(', ')}`,
      });
    }

    if (typeVal === 'enum') {
      const options = defObj['options'];
      if (options !== undefined && !Array.isArray(options)) {
        report({
          message: `Skill "${skillName}": options of ${fieldKind} "${fieldName}" must be a list`,
        });
      } else if (options === undefined || options.length === 0) {
        report({
          message: `Skill "${skillName}": enum ${fieldKind} "${fieldName}" has no options defined`,
          suggestion: 'Add options array for enum field',
        });
      }
    }
  }
}

/**
 * PS017: Skill contract validation
 *
 * Validates inputs and outputs definitions in @skills block:
 * - Field types are valid (string, number, boolean, enum)
 * - Enum fields have options defined
 * - No name collisions between params and inputs
 */
export const skillContracts: ValidationRule = {
  id: 'PS017',
  name: 'skill-contracts',
  description: 'Validate skill contract definitions (inputs/outputs)',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    const skillsBlock = ctx.ast.blocks.find((b) => b.name === 'skills');
    const skills = blockEntries(skillsBlock);
    if (!skillsBlock) {
      return;
    }
    const report = (msg: { message: string; suggestion?: string }): void =>
      ctx.report({ ...msg, location: skillsBlock.loc });

    for (const [skillName, skillValue] of Object.entries(skills)) {
      const skillObj = skillEntry(skillValue) ?? {};

      // Validate inputs
      const inputs = skillFields(skillObj['inputs']);
      if (inputs) {
        validateContractFields(inputs, 'input', skillName, report);

        // Check name collision between params and inputs
        const paramNames = new Set(Object.keys(skillFields(skillObj['params']) ?? {}));
        for (const inputName of Object.keys(inputs)) {
          if (paramNames.has(inputName)) {
            report({
              message: `Skill "${skillName}": "${inputName}" defined in both params and inputs`,
              suggestion: 'Use either params or inputs for each field, not both',
            });
          }
        }
      }

      // Validate outputs
      const outputs = skillFields(skillObj['outputs']);
      if (outputs) {
        validateContractFields(outputs, 'output', skillName, report);
      }
    }
  },
};
