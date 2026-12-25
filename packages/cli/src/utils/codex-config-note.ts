/**
 * What `prs compile` says about a `.codex/config.toml` which it does not overwrite.
 */

import { homedir } from 'node:os';
import { resolve } from 'node:path';

const LISTED = 5;

/** Tables and keys of a TOML text, each key with the line which sets it. */
function tomlEntries(content: string): Map<string, string> {
  const entries = new Map<string, string>();
  let table = '';
  for (const line of content.split('\n').map((raw) => raw.trim())) {
    if (line.startsWith('[')) {
      table = line.slice(0, line.lastIndexOf(']') + 1);
      entries.set(table, table);
    } else if (line.includes('=') && !line.startsWith('#')) {
      const key = line.slice(0, line.indexOf('=')).trim();
      entries.set(table ? `${table} ${key}` : key, line);
    }
  }
  return entries;
}

/** What the file holds that compile would not write now. A new table stands for its keys. */
function ownEntries(existing: string, planned: string): string[] {
  const generated = tomlEntries(planned);
  const own = [...tomlEntries(existing)].filter(([name, line]) => generated.get(name) !== line);
  const tables = own.map(([name]) => name).filter((name) => name.endsWith(']'));
  return own
    .map(([name]) => name)
    .filter((name) => !tables.some((table) => name.startsWith(`${table} `)));
}

/**
 * Explain the refusal and say what to do.
 *
 * @param outputPath - Absolute path of the file
 * @param existing - Content on disk
 * @param planned - Content which compile would write
 */
export function codexConfigNote(outputPath: string, existing: string, planned: string): string {
  if (resolve(outputPath) === resolve(homedir(), '.codex', 'config.toml')) {
    return (
      'This is your personal Codex config, and PromptScript does not merge into it. Compile ' +
      'into a project directory instead. --force replaces the file and your settings are lost.'
    );
  }
  const own = ownEntries(existing, planned);
  const more = own.length > LISTED ? ` and ${own.length - LISTED} more` : '';
  const list =
    own.length > 0
      ? ` It has what PromptScript would not write now: ${own.slice(0, LISTED).join(', ')}${more}.`
      : '';
  return (
    `.codex/config.toml was written or edited by hand.${list} Move your settings to ` +
    '~/.codex/config.toml, delete the file and compile again, or run prs compile in a ' +
    'terminal and answer No to keep it. --force replaces it and they are lost.'
  );
}
