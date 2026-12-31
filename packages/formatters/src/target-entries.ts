import { programForTarget, type ProgramInput } from '@promptscript/core';
import { withoutOnlyFor } from './raw-frontmatter.js';

/**
 * The program with the entries which are for this target. Every built-in formatter calls it first,
 * so a direct call of `format` gives the same as a compile. A second call changes nothing.
 */
export function entriesForTarget<T extends ProgramInput>(program: T, target: string): T {
  // The kind of the program stays the same
  return programForTarget(program, target, withoutOnlyFor) as T;
}
