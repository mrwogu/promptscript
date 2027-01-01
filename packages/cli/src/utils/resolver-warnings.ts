import { createLogger, type Logger } from '@promptscript/core';
import { stripControlCharacters } from '../commands/release/git.js';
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

/** A warning without the characters that could rewrite terminal output, line by line. */
export function printableWarning(warning: string): string {
  return warning.split('\n').map(stripControlCharacters).join('\n');
}

/** What a security rule found in a file of a skill and does not count starts with its id */
const RULE_ID = /^PS\d{3}: /;

/**
 * Print the warnings of the resolver, and what a security rule only wants to show. They never
 * fail a command. A warning quotes names of the project files, so the characters that
 * could rewrite terminal output are removed from it.
 * @param options.blankBefore - For output which does not end with an empty line.
 * @param options.stderr - For commands whose stdout is data.
 */
export function printResolverWarnings(
  warnings: readonly string[],
  options: { blankBefore?: boolean; stderr?: boolean } = {}
): void {
  // --quiet hides the warnings, so it hides their heading too
  if (warnings.length === 0 || isQuiet()) return;

  if (options.blankBefore && !options.stderr) ConsoleOutput.newline();
  const lines = warnings.map(printableWarning);
  printGroup(
    'Resolver warnings',
    lines.filter((line) => !RULE_ID.test(line)),
    options.stderr
  );
  printGroup(
    'Security notes on skill files',
    lines.filter((line) => RULE_ID.test(line)),
    options.stderr
  );
}

function printGroup(heading: string, lines: readonly string[], stderr = false): void {
  if (lines.length === 0) return;
  const title = `${heading} (${lines.length}):`;
  if (stderr) {
    console.error(title);
    for (const line of lines) {
      console.error(`  ⚠ ${line}`);
    }
    return;
  }
  console.log(title);
  for (const line of lines) {
    ConsoleOutput.warning(line);
  }
  ConsoleOutput.newline();
}
