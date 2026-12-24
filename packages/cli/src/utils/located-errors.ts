import type { SourceLocation } from '@promptscript/core';
import { ConsoleOutput } from '../output/console.js';
import { printableWarning } from './resolver-warnings.js';

interface PrintErrorOptions {
  /** Text before the message. */
  readonly prefix?: string;
  /** Change the message, for example to hide a secret. */
  readonly cleanText?: (text: string) => string;
  /** Change the path of the file. The default is `cleanText`. */
  readonly cleanPath?: (path: string) => string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isLocation(value: unknown): value is SourceLocation {
  return (
    isRecord(value) &&
    typeof value['file'] === 'string' &&
    typeof value['line'] === 'number' &&
    typeof value['column'] === 'number'
  );
}

/** The place of an error, when it is known. */
export function locationOf(error: unknown): SourceLocation | undefined {
  const location = isRecord(error) ? error['location'] : undefined;
  return isLocation(location) ? location : undefined;
}

/**
 * Print an error on stderr, and its place below it when the error has one. An
 * error which holds several errors is printed as these. A message and a path
 * come from project files, so the characters that could rewrite terminal output
 * are removed from them.
 */
export function printError(error: unknown, options: PrintErrorOptions = {}): void {
  if (error instanceof AggregateError && error.errors.length > 0) {
    printErrors(error.errors, options);
    return;
  }
  const { prefix = '', cleanText = String, cleanPath = cleanText } = options;
  const message =
    isRecord(error) && typeof error['message'] === 'string' ? error['message'] : String(error);
  ConsoleOutput.error(printableWarning(`${prefix}${cleanText(message)}`));

  const location = locationOf(error);
  if (!location) return;
  const file = printableWarning(cleanPath(location.file)).replaceAll('\n', '');
  console.error(`    at ${file}:${location.line}:${location.column}`);
}

/** Print each error with its place, see `printError`. */
export function printErrors(errors: readonly unknown[], options: PrintErrorOptions = {}): void {
  for (const error of errors) printError(error, options);
}
