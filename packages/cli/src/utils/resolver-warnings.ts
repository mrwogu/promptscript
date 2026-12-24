import { createLogger, type Logger } from '@promptscript/core';
import { ConsoleOutput, isQuiet } from '../output/console.js';

export interface ResolverWarnings {
  /** Logger for a `Compiler` or `Resolver`, which keeps only the warnings. */
  logger: Logger;
  /** The warnings so far, each one once. */
  list(): string[];
}

/** Collect the warnings of the resolver, to print them after the other results. */
export function collectResolverWarnings(): ResolverWarnings {
  // A set, as entries that share a file repeat its warnings
  const warnings = new Set<string>();
  return {
    logger: createLogger({ warn: (message) => warnings.add(message) }),
    list: () => [...warnings],
  };
}

/**
 * Print the warnings of the resolver. They have no rule, and they never fail a
 * command.
 * @param options.blankBefore - For output which does not end with an empty line.
 * @param options.stderr - For commands whose stdout is data.
 */
export function printResolverWarnings(
  warnings: readonly string[],
  options: { blankBefore?: boolean; stderr?: boolean } = {}
): void {
  // --quiet hides the warnings, so it hides their heading too
  if (warnings.length === 0 || isQuiet()) return;

  if (options.stderr) {
    console.error(`Resolver warnings (${warnings.length}):`);
    for (const warning of warnings) {
      console.error(`  ⚠ ${warning}`);
    }
    return;
  }
  if (options.blankBefore) ConsoleOutput.newline();
  console.log(`Resolver warnings (${warnings.length}):`);
  for (const warning of warnings) {
    ConsoleOutput.warning(warning);
  }
  ConsoleOutput.newline();
}
