import type { SourceLocation } from '@promptscript/core';
import type { FormattedTarget } from './only-for-warnings.js';
import { FormatterRegistry } from './registry.js';
import type { Formatter, FormatOptions, FormatterWarning } from './types.js';

/**
 * A formatter of a compile with the config of its target.
 *
 * @internal
 */
export interface LoadedFormatter<C> {
  formatter: Formatter;
  config?: C;
  /** Makes another formatter like this one. Not set for an instance of the caller. */
  create?: () => Formatter;
}

function loadedFrom(create: () => Formatter): { formatter: Formatter; create: () => Formatter } {
  return { formatter: create(), create };
}

function formatterByName(name: string): Formatter {
  const formatter = FormatterRegistry.get(name);
  if (formatter) return formatter;
  throw new Error(
    `Unknown formatter: '${name}'. Available formatters: ${FormatterRegistry.list().join(', ')}`
  );
}

/**
 * Load the formatters of a compile: names, names with a config, classes or instances.
 *
 * @internal
 */
export function loadFormatters<C>(
  formatters: readonly (Formatter | string | { name: string; config?: C })[]
): LoadedFormatter<C>[] {
  return formatters.map((entry) => {
    if (typeof entry === 'string') return loadedFrom(() => formatterByName(entry));

    // The types do not name a class, but callers in JavaScript can give one
    if (typeof entry === 'function') {
      const FormatterCtor = entry as unknown as new () => Formatter;
      return loadedFrom(() => new FormatterCtor());
    }

    if ('format' in entry || 'formatCanonical' in entry || typeof entry.name !== 'string') {
      return { formatter: entry as Formatter };
    }

    const { name, config } = entry as { name: string; config?: C };
    return { ...loadedFrom(() => formatterByName(name)), config };
  });
}

/**
 * The targets of the project and the ones of this compile, which can be others.
 *
 * @internal
 */
export function getProjectTargets<T extends { name: string }, C extends object>(
  loaded: readonly LoadedFormatter<C>[],
  configured: readonly T[] = []
): (T | (Partial<C> & { name: string }))[] {
  const names = new Set(configured.map(({ name }) => name));
  const compiled = loaded.map(
    ({ formatter, config }) =>
      ({ ...config, name: formatter.name }) as unknown as Partial<C> & { name: string }
  );
  return [...configured, ...compiled.filter(({ name }) => !names.has(name))];
}

/**
 * The targets of the project which this compile leaves out. Their tools can read its files.
 *
 * @internal
 */
export function getOtherTargets<T extends { name: string }>(
  loaded: readonly LoadedFormatter<unknown>[],
  projectTargets: readonly T[],
  optionsFor: (name: string, config: Omit<T, 'name'>) => FormatOptions
): FormattedTarget[] {
  const names = new Set(loaded.map(({ formatter }) => formatter.name));
  return projectTargets
    .filter(({ name }) => !names.has(name) && FormatterRegistry.has(name))
    .map(({ name, ...config }) => ({
      ...loadedFrom(() => formatterByName(name)),
      options: optionsFor(name, config),
    }));
}

/**
 * A formatter warning as a validation message, whose type this package does not know.
 *
 * @internal
 */
export function toWarningMessage(warning: FormatterWarning): {
  ruleId: string;
  ruleName: string;
  severity: 'warning';
  message: string;
  suggestion?: string;
  location?: SourceLocation;
} {
  return {
    ruleId: warning.code,
    ruleName: warning.ruleName ?? 'target-hook-compatibility',
    severity: 'warning',
    message: warning.message,
    ...(warning.suggestion ? { suggestion: warning.suggestion } : {}),
    ...(warning.location ? { location: warning.location } : {}),
  };
}
