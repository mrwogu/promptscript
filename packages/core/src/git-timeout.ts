import { PSError } from './errors/base.js';

/**
 * Classify an error as a Git operation timeout.
 *
 * simple-git surfaces its block timeout as a plain message rather than a typed
 * error, so the message is inspected as well as `code`. URLs, hosts, ref names,
 * and branch names are left out: a repository or ref literally called
 * "timeout" must not be mistaken for a timed-out operation, because callers use
 * this classification to stop retrying with other credentials.
 *
 * @internal Used by the CLI and resolver for git handling.
 */
export function isGitTimeoutError(error: Error): boolean {
  const cause = error.cause instanceof Error ? error.cause : undefined;
  if (hasTimeoutCode(error) || (cause && hasTimeoutCode(cause))) return true;
  if (hasTimeoutMessage(error)) return true;
  // The cause of a typed error was read when the error got its type
  return !(error instanceof PSError) && cause !== undefined && hasTimeoutMessage(cause);
}

function hasTimeoutCode(error: Error & { code?: unknown }): boolean {
  return typeof error.code === 'string' && error.code.toLowerCase() === 'etimedout';
}

function hasTimeoutMessage(error: Error): boolean {
  // A typed error can name a ref such as "timeout", so only the text of the time limit counts
  if (error instanceof PSError) return error.message.includes('Git operation timed out after ');

  const withoutAddressesAndRefs = error.message
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => !word.includes('/') && !word.includes('@'))
    .join(' ')
    .replace(/\b(?:remote\s+)?ref(?:erence)?\s+["']?[^\s"']+/g, '')
    .replace(/\bremote\s+branch\s+["']?[^\s"']+/g, '');
  // A dot inside of a word belongs to a host
  return /(?:^|[\s:()[\],!?])(?:timeout|timed out|etimedout)(?=$|[\s:()[\],!?]|\.(?:\s|$))/.test(
    withoutAddressesAndRefs
  );
}
