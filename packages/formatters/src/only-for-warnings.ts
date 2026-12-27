import {
  limitedEntries,
  normalizeOutputCollisionKey,
  withTargetList,
  type LimitedEntry,
  type OutputArtifact,
  type OutputPlan,
  type ProgramInput,
} from '@promptscript/core';
import { formatProgram } from './formatter-adapter.js';
import type { Formatter, FormatOptions, FormatterWarning } from './types.js';

/** A target of the compile, with the options which it is formatted with. */
export interface FormattedTarget {
  formatter: Formatter;
  options?: FormatOptions;
}

function filesOf(output: OutputArtifact): [string, string][] {
  if (output.omit === true) return [];
  return [
    [normalizeOutputCollisionKey(output.path), output.content],
    ...(output.additionalFiles ?? []).flatMap(filesOf),
  ];
}

/** The files of a target which hold something of the entry when the target gets it. */
function filesWithEntry(
  program: ProgramInput,
  entry: LimitedEntry,
  { formatter, options }: FormattedTarget
): Set<string> {
  const format = (targets: string[]): Map<string, string> => {
    try {
      const output = formatProgram(formatter, withTargetList(program, entry, targets), options);
      return new Map(filesOf(output));
    } catch {
      // A target which can not write the entry has no file with it. The list may be there for this.
      return new Map();
    }
  };
  const without = format([]);
  const files = [...format([formatter.name])];
  return new Set(
    files.filter(([path, content]) => without.get(path) !== content).map(([path]) => path)
  );
}

function lostWarning(
  entry: LimitedEntry,
  path: string,
  target: string,
  owner: string
): FormatterWarning {
  return {
    code: 'PS4001',
    ruleName: 'only-for-shared-file',
    message:
      `@${entry.block} "${entry.name}" is for '${target}', but '${owner}' writes '${path}' ` +
      `and its onlyFor leaves '${owner}' out. So '${target}' does not get it.`,
    suggestion: `Add '${owner}' to onlyFor. Then both targets get the entry.`,
    location: entry.location,
  };
}

function readWarning(
  entry: LimitedEntry,
  path: string,
  target: string,
  owner: string
): FormatterWarning {
  return {
    code: 'PS4001',
    ruleName: 'only-for-shared-file',
    message:
      `@${entry.block} "${entry.name}" is not for '${target}', but '${target}' reads '${path}' too, ` +
      `which '${owner}' writes with the entry.`,
    suggestion: `Add '${target}' to onlyFor when it may read the entry, or remove '${owner}' from it.`,
    location: entry.location,
  };
}

/**
 * Warn when a file which several targets use does not agree with an `onlyFor` list: a named
 * target loses the entry, or a target which is left out reads it. One target writes such a file.
 *
 * @param program - The resolved program, before any target filter
 * @param targets - All targets of the compile
 * @param plan - The files which are written
 */
export function getOnlyForFileWarnings(
  program: ProgramInput,
  targets: readonly FormattedTarget[],
  plan: OutputPlan
): FormatterWarning[] {
  const entries = limitedEntries(program);
  if (entries.length === 0 || targets.length < 2) return [];
  const written = new Map(plan.files.map((file) => [normalizeOutputCollisionKey(file.path), file]));

  return entries.flatMap((entry) => {
    const holders = new Map(
      targets.map((target) => [target.formatter.name, filesWithEntry(program, entry, target)])
    );
    const gets = (target: string): boolean => entry.targets.includes(target);
    return [...holders].flatMap(([target, paths]) =>
      [...paths].flatMap((key) => {
        const file = written.get(key);
        if (!file || file.owner === target) return [];
        const isInFile = gets(file.owner) && holders.get(file.owner)?.has(key) === true;
        if (gets(target) === isInFile) return [];
        return isInFile
          ? [readWarning(entry, file.path, target, file.owner)]
          : [lostWarning(entry, file.path, target, file.owner)];
      })
    );
  });
}
