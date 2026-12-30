import type { SourceLocation } from '@promptscript/core';
import { ConsoleOutput } from '../output/console.js';
import { printableWarning } from './resolver-warnings.js';

const PS_CODE = /^PS\d{3,4}$/;

/** The compiler sets this code on an error which has none. */
const NO_CODE = 'PS0000';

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

/** The message of an error, with its code in front when it has one, as for a warning. */
export function messageWithCode(error: unknown): string {
  if (!isRecord(error) || typeof error['message'] !== 'string') return String(error);
  const { code, message } = error;
  const hasCode = typeof code === 'string' && PS_CODE.test(code) && code !== NO_CODE;
  return hasCode ? `${code}: ${message}` : message;
}

/**
 * Print an error on stderr, and below it its place and its suggestion when the
 * error has them. An error which holds several errors is printed as these. The
 * texts come from project files, so the characters that could rewrite terminal
 * output are removed from them.
 */
export function printError(error: unknown, options: PrintErrorOptions = {}): void {
  if (error instanceof AggregateError && error.errors.length > 0) {
    printErrors(error.errors, options);
    return;
  }
  const { prefix = '', cleanText = String, cleanPath = cleanText } = options;
  ConsoleOutput.error(printableWarning(`${prefix}${cleanText(messageWithCode(error))}`));

  const location = locationOf(error);
  if (location) {
    const file = printableWarning(cleanPath(location.file)).replaceAll('\n', '');
    console.error(`    at ${file}:${location.line}:${location.column}`);
  }
  const suggestion = isRecord(error) ? error['suggestion'] : undefined;
  if (typeof suggestion === 'string' && suggestion !== '') {
    console.error(`    suggestion: ${printableWarning(cleanText(suggestion))}`);
  }
}

/** Print each error with its place, see `printError`. */
export function printErrors(errors: readonly unknown[], options: PrintErrorOptions = {}): void {
  for (const error of errors) printError(error, options);
}
