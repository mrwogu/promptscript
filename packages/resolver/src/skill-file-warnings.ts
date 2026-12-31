import { AsyncLocalStorage } from 'node:async_hooks';
import type { Logger } from '@promptscript/core';

/** The warnings which one step of a resolve has met. */
interface Step {
  readonly warnings: Set<string>;
  readonly parent: Step | undefined;
}

// Belongs to one resolve, so resolves at the same time do not take warnings from each other
const steps = new AsyncLocalStorage<Step>();

/** What each kept result repeats, because nobody reads its files again */
const kept = new WeakMap<object, readonly string[]>();

/** Run a whole resolve, which gives each warning about a skill file once. */
export function withSkillFileWarnings<T>(resolve: () => Promise<T>): Promise<T> {
  return steps.run({ warnings: new Set(), parent: undefined }, resolve);
}

/** Run a step whose result is kept, so its warnings are known apart from those of others. */
export function asWarningStep<T>(step: () => Promise<T>): Promise<T> {
  return steps.run({ warnings: new Set(), parent: steps.getStore() }, step);
}

/** Remember the warnings of the current step, or those of a kept result, with a result. */
export function keepSkillFileWarnings<T extends object>(result: T, source?: object): T {
  const warnings = source ? kept.get(source) : steps.getStore()?.warnings;
  kept.set(result, [...(warnings ?? [])]);
  return result;
}

/** Give the warnings of a kept result again, unless this resolve has given them. */
export function repeatSkillFileWarnings<T extends object>(result: T, logger: Logger): T {
  kept.get(result)?.forEach(skillFileWarnings(logger));
  return result;
}

/** Takes the warnings of `parseSkillMd`. A resolve can read a skill file more than once. */
export function skillFileWarnings(logger: Logger): (warning: string) => void {
  return (warning) => {
    let isGiven = false;
    for (let step = steps.getStore(); step; step = step.parent) {
      isGiven = step.warnings.has(warning);
      step.warnings.add(warning);
    }
    // The last step is the whole resolve
    if (!isGiven) logger.warn(warning);
  };
}
