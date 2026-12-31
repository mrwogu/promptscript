import {
  hasTargetLists,
  isPromptTarget,
  limitedEntryFields,
  onlyForTargets,
  type Value,
} from '@promptscript/core';
import type { RuleContext, ValidationRule } from '../types.js';
import { blockEntries, textsOf } from './skill-fields.js';

/**
 * PS004: Required guards must be present
 */
export const requiredGuards: ValidationRule = {
  id: 'PS004',
  name: 'required-guards',
  description: 'Required guards must be present',
  defaultSeverity: 'error',
  validate: (ctx) => {
    const requiredGuardsList = ctx.config.requiredGuards;
    if (!requiredGuardsList || requiredGuardsList.length === 0) {
      // No required guards configured
      return;
    }

    // Find the guards block
    const guardsBlock = ctx.ast.blocks.find((block) => block.name === 'guards');
    if (!guardsBlock) {
      ctx.report({
        message: `Missing @guards block. Required guards: ${requiredGuardsList.join(', ')}`,
        location: ctx.ast.loc,
        suggestion: 'Add a @guards block with these names, or import a file which has them',
      });
      return;
    }

    // Extract guard references from the guards block
    const presentGuards = extractGuardReferences(guardsBlock.content);

    // Check each required guard
    for (const required of requiredGuardsList) {
      if (!presentGuards.includes(required)) {
        ctx.report({
          message: `Missing required guard: "${required}"`,
          location: guardsBlock.loc ?? ctx.ast.loc,
          suggestion: `Add a guard named "${required}" to @guards, or import a file which has it`,
        });
      }
    }
    if (hasTargetLists(ctx.ast)) reportLeftOutTargets(ctx, requiredGuardsList);
  },
};

/** The required guards and all guards which they name in `requires`. */
function withNeededGuards(
  names: readonly string[],
  guards: Readonly<Record<string, Value>>
): Set<string> {
  const needed = new Set<string>();
  const open = [...names];
  for (let name = open.pop(); name !== undefined; name = open.pop()) {
    const guard = Object.hasOwn(guards, name) ? limitedEntryFields(guards[name]) : undefined;
    if (!guard || needed.has(name)) continue;
    needed.add(name);
    const requires = guard['requires'];
    open.push(...textsOf(Array.isArray(requires) ? requires : []));
  }
  return needed;
}

/** A required guard whose `onlyFor` leaves a target out is missing for this target. */
function reportLeftOutTargets(ctx: RuleContext, required: readonly string[]): void {
  const block = ctx.ast.blocks.find(({ name }) => name === 'guards');
  const guards = blockEntries(block);
  const configured = ctx.config.targets ?? [];
  for (const name of withNeededGuards(required, guards)) {
    const targets = onlyForTargets(guards[name]);
    if (!targets) continue;
    // Two builds can have the same target with another config
    const leftOut = [...new Set(configured.map((target) => target.name))].filter(
      // A prompt target writes no guards
      (target) => !targets.includes(target) && !isPromptTarget(target)
    );
    if (configured.length > 0 && leftOut.length === 0) continue;
    const missing = leftOut.length > 0 ? leftOut.join(', ') : 'every target outside its list';
    ctx.report({
      message: `Required guard "${name}" is not written for: ${missing}`,
      location: block!.loc,
      suggestion: 'Remove onlyFor from this guard, or add these targets to the list.',
    });
  }
}

/**
 * Extract guard references from block content.
 */
function extractGuardReferences(content: {
  type: string;
  elements?: unknown[];
  properties?: Record<string, unknown>;
}): string[] {
  const guards: string[] = [];

  if (content.type === 'ArrayContent' && Array.isArray(content.elements)) {
    for (const element of content.elements) {
      if (typeof element === 'string') {
        guards.push(element);
      }
    }
  } else if (
    (content.type === 'ObjectContent' || content.type === 'MixedContent') &&
    content.properties
  ) {
    // Guards might be specified as keys in an object
    for (const key of Object.keys(content.properties)) {
      guards.push(key);
    }
  }

  return guards;
}
