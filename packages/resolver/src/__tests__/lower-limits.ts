import { onTestFinished } from 'vitest';
import { EDITOR_LIMITS } from '../editor-limits.js';

/** Lower the limits of an editor for one spec, so it needs only a few small files to reach them. */
export function lowerLimits(limits: Partial<Record<keyof typeof EDITOR_LIMITS, number>>): void {
  const before = { ...EDITOR_LIMITS };
  onTestFinished(() => {
    Object.assign(EDITOR_LIMITS, before);
  });
  Object.assign(EDITOR_LIMITS, limits);
}
