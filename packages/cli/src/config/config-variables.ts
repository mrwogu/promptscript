import { isPlainObject } from '@promptscript/core';

/** Stands for a config value that holds values of the environment. */
export class VariableUse {
  constructor(
    /** The variables whose values it holds */
    readonly names: string[],
    /** The text of the config file, with its `${VAR}` expressions */
    readonly source: string
  ) {}
}

/** The sections whose values are sent to a registry. */
const SENT_SECTIONS = ['registry', 'registries', 'inherit'];

/** What is known about the values of a config and its `extends` chain, keyed by their path. */
export type ConfigVariables = Map<string, VariableUse | undefined>;

const keyOf = (path: string[]): string => JSON.stringify(path);

function collectLeaves(value: unknown, path: string[], leaves: Map<string, unknown>): void {
  if (Array.isArray(value) || isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) collectLeaves(item, [...path, key], leaves);
  } else if (value !== null && value !== undefined) {
    leaves.set(keyOf(path), value);
  }
}

function sentLeaves(config: unknown): Map<string, unknown> {
  const leaves = new Map<string, unknown>();
  if (!isPlainObject(config)) return leaves;
  for (const section of SENT_SECTIONS) collectLeaves(config[section], [section], leaves);
  return leaves;
}

/**
 * Record which values of one config file hold variables. The files of a chain are
 * recorded from the extending one to its base, so the first record of a path stays,
 * as its value does in the merged config.
 *
 * @param config - The parsed file
 * @param marked - The same file with a {@link VariableUse} in place of each such value
 * @param all - Every variable the file uses, for a value without the same one in `marked`
 */
export function recordVariables(
  variables: ConfigVariables,
  config: unknown,
  marked: unknown,
  all: VariableUse
): void {
  const markedLeaves = sentLeaves(marked);
  for (const [key, value] of sentLeaves(config)) {
    if (variables.has(key)) continue;
    const mark = markedLeaves.get(key);
    if (mark instanceof VariableUse) variables.set(key, mark);
    else variables.set(key, mark === value || all.names.length === 0 ? undefined : all);
  }
}

export function variableAt(variables: ConfigVariables, path: string[]): VariableUse | undefined {
  return variables.get(keyOf(path));
}
