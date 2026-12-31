import { AsyncLocalStorage } from 'node:async_hooks';
import type { Logger } from '@promptscript/core';

/** The warnings which one step of a resolve has met. */
interface Step {
  readonly warnings: Set<string>;
  readonly parent: Step | undefined;
}

// Belongs to one resolve, so resolves at the same time do not take warnings from each other
const steps = new AsyncLocalStorage<Step>();

/** The warnings of each result which is kept, because nobody reads its files again */
const kept = new WeakMap<object, readonly string[]>();

/** Run a whole resolve, which gives each warning about a skill file once. */
export function withSkillFileWarnings<T>(resolve: () => Promise<T>): Promise<T> {
  return steps.run({ warnings: new Set(), parent: undefined }, resolve);
}

/**
 * Run a step whose result can be kept. A new result gets the warnings of the step, and one from
 * an earlier step gives its warnings again, unless this resolve has given them.
 *
 * @param keyOf - The object which the result and all copies of it share
 */
export function keepingSkillFileWarnings<T>(
  logger: Logger,
  step: () => Promise<T>,
  keyOf: (result: T) => object | undefined
): Promise<T> {
  const own: Step = { warnings: new Set(), parent: steps.getStore() };
  return steps.run(own, async () => {
    const result = await step();
    const key = keyOf(result);
    if (key === undefined) return result;
    const warnings = kept.get(key);
    if (warnings === undefined) kept.set(key, [...own.warnings]);
    else warnings.forEach(skillFileWarnings(logger));
    return result;
  });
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
