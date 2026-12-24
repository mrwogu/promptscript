import type { ValidationRule } from '../types.js';
import { findClosestMatch, guardEntries } from '@promptscript/core';
import { blockEntries } from './skill-fields.js';

/**
 * PS024: Valid guard requires references.
 *
 * Validates that guard `requires` references point to guards of the same
 * @guards block, by name. Skips registry-style refs
 * starting with `@`. Provides fuzzy match suggestions for typos.
 */
export const validGuardRequires: ValidationRule = {
  id: 'PS024',
  name: 'valid-guard-requires',
  description: 'Validate that guard requires references point to existing guards',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    const guardsBlock = ctx.ast.blocks.find((b) => b.name === 'guards');
    if (!guardsBlock) return;
    const guards = blockEntries(guardsBlock);

    const guardsMap = guardEntries(guards);
    const allGuardNames = [...guardsMap.keys()];

    for (const [guardName, guardObj] of guardsMap) {
      const requiresVal = guardObj['requires'];
      if (!requiresVal || !Array.isArray(requiresVal)) continue;

      const requires = requiresVal.filter((r): r is string => typeof r === 'string');

      for (const reqName of requires) {
        // Skip registry-style references starting with @
        if (reqName.startsWith('@')) continue;

        if (guardsMap.has(reqName)) continue;

        if (Object.hasOwn(guards, reqName)) {
          ctx.report({
            message: `Guard "${guardName}" requires "${reqName}" which is not a guard in @guards.`,
            location: guardsBlock.loc,
            suggestion: `Write "${reqName}" as an object, for example with a "content" field.`,
          });
        } else {
          const closest = findClosestMatch(reqName, allGuardNames, 2);
          const suggestion = closest
            ? `Did you mean "${closest.match}"?`
            : `Available guards: ${allGuardNames.join(', ')}`;

          ctx.report({
            message: `Guard "${guardName}" requires "${reqName}" which does not exist in @guards.`,
            location: guardsBlock.loc,
            suggestion,
          });
        }
      }
    }
  },
};
