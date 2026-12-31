import {
  isKnownTarget,
  limitedEntries,
  normalizeOutputCollisionKey,
  TARGET_DEFINITIONS,
  withTargetList,
  type LimitedEntry,
  type OutputArtifact,
  type OutputPlan,
  type ProgramInput,
} from '@promptscript/core';
import { formatProgram } from './formatter-adapter.js';
import type { Formatter, FormatOptions, FormatterOutput, FormatterWarning } from './types.js';

/** A target of the project, with the options which it is formatted with. */
export interface FormattedTarget {
  formatter: Formatter;
  options?: FormatOptions;
  /** What the target writes. Not set for a target which is not part of this compile. */
  output?: FormatterOutput;
  /**
   * Makes another formatter like `formatter`. The check formats the program again with it, also
   * with entries which are not for the target. `formatter` may keep what it reads, so it never
   * gets such an entry.
   */
  create?: () => Formatter;
}

/** A shared path is all what is known about a target without a formatter for the check. */
type Files = ReadonlyMap<string, string>;

function filesOf(output: OutputArtifact | undefined): [string, string][] {
  if (!output || output.omit === true) return [];
  return [
    [normalizeOutputCollisionKey(output.path), output.content],
    ...(output.additionalFiles ?? []).flatMap(filesOf),
  ];
}

/** The files of a target when these targets get the entry. Undefined without a new formatter. */
function filesFor(
  program: ProgramInput,
  entry: LimitedEntry,
  targets: readonly string[],
  { formatter, create }: FormattedTarget,
  options: FormatOptions | undefined
): Files | undefined {
  const other = create?.();
  if (!other || other === formatter) return undefined;
  try {
    return new Map(filesOf(formatProgram(other, withTargetList(program, entry, targets), options)));
  } catch {
    // A target which can not write the entry has no file with it. The list may be there for this.
    return new Map();
  }
}

/** The files of a target which hold something of the entry when the target gets it. */
function filesWithEntry(
  program: ProgramInput,
  entry: LimitedEntry,
  target: FormattedTarget
): ReadonlySet<string> {
  const files = filesFor(program, entry, [target.formatter.name], target, target.options);
  // Nothing tells which file has the entry, so each one can have it
  if (!files) return new Set(filesOf(target.output).map(([path]) => path));
  const without = filesFor(program, entry, [], target, target.options);
  return new Set(
    [...files].filter(([path, content]) => without?.get(path) !== content).map(([path]) => path)
  );
}

/** Whether the target catalog says that the tool of a target reads a file. */
function isReadByTarget(target: string, path: string): boolean {
  if (!isKnownTarget(target)) return false;
  return TARGET_DEFINITIONS[target].readPaths.some((pattern) => {
    const parts = normalizeOutputCollisionKey(pattern).split('<name>');
    if (parts.length === 1) return path === parts[0];
    const [start, end] = parts as [string, string];
    const name = path.slice(start.length, path.length - end.length);
    return path.startsWith(start) && path.endsWith(end) && name !== '' && !name.includes('/');
  });
}

/**
 * Whether the tool of a target reads a file. It reads the files in the target catalog, and the ones
 * which PromptScript can write for it, also when an own path or a filter leaves them out.
 */
function readerOf(
  program: ProgramInput,
  entry: LimitedEntry,
  target: FormattedTarget
): (path: string) => boolean {
  const { formatter, options } = target;
  const targetConfig = { ...options?.targetConfig };
  for (const filter of ['includeSkills', 'includeAgents', 'excludeAgents'] as const) {
    delete targetConfig[filter];
  }
  const paths = new Set(filesOf(target.output).map(([path]) => path));
  for (const allFiles of [{ ...options, targetConfig }, { version: 'full' }]) {
    const files = filesFor(program, entry, [formatter.name], target, allFiles);
    for (const path of files?.keys() ?? []) paths.add(path);
  }
  const skills = entry.block === 'skills' ? formatter.getSkillBasePath() : null;
  const skillFolder = skills === null ? undefined : `${normalizeOutputCollisionKey(skills)}/`;
  return (path) =>
    paths.has(path) ||
    isReadByTarget(formatter.name, path) ||
    (skillFolder !== undefined && path.startsWith(skillFolder));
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
 * @param targets - All targets of the project, also the ones which this compile leaves out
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
    const [named, leftOut] = [true, false].map((isNamed) =>
      targets.filter(({ formatter }) => entry.targets.includes(formatter.name) === isNamed)
    ) as [FormattedTarget[], FormattedTarget[]];
    // A target can be there several times, each time with another config
    const holders = new Map<string, Set<string>>();
    for (const target of named.filter(({ output }) => output !== undefined)) {
      const { name } = target.formatter;
      const paths = filesWithEntry(program, entry, target);
      holders.set(name, new Set([...(holders.get(name) ?? []), ...paths]));
    }
    const filesInUse = [...written].filter(([key, { owner }]) => holders.get(owner)?.has(key));

    const lost = [...holders].flatMap(([target, paths]) =>
      [...paths].flatMap((key) => {
        const file = written.get(key);
        if (!file || holders.get(file.owner)?.has(key)) return [];
        return [lostWarning(entry, file.path, target, file.owner)];
      })
    );
    const read =
      filesInUse.length === 0
        ? []
        : leftOut.flatMap((target) => {
            const reads = readerOf(program, entry, target);
            return filesInUse
              .filter(([key]) => reads(key))
              .map(([, file]) => readWarning(entry, file.path, target.formatter.name, file.owner));
          });
    return [...lost, ...read];
  });
}
