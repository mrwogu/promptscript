/**
 * What `prs compile` says about a `.codex/config.toml` which it does not overwrite.
 */

import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { parse, TomlError } from 'smol-toml';

const LISTED = 5;
/** A key which can be named. Any other can be a URL or a header with a token in it. */
const NAMEABLE_KEY = /^[A-Za-z0-9_-]{1,40}$/;

type TomlTable = Record<string, unknown>;

function isTable(value: unknown): value is TomlTable {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? !(value instanceof Date)
    : false;
}

/**
 * Key paths of the file that compile would not write now. No value is ever named.
 * A new table stands for its keys.
 */
function ownKeys(existing: TomlTable, planned: TomlTable, prefix = ''): string[] {
  return Object.entries(existing).flatMap(([key, value]) => {
    const path = `${prefix}${NAMEABLE_KEY.test(key) ? key : '"..."'}`;
    const generated = Object.hasOwn(planned, key) ? planned[key] : undefined;
    if (isTable(value) && isTable(generated)) return ownKeys(value, generated, `${path}.`);
    return JSON.stringify(value) === JSON.stringify(generated) ? [] : [path];
  });
}

/** What is wrong with the file. The text of a parse error quotes the file, so it is left out. */
function describeFile(existing: string, planned: string): string {
  const edited = '.codex/config.toml was written or edited by hand.';
  let own: string[];
  try {
    // A table such as [mcp_servers] is new only as a whole, name what is in it
    own = ownKeys(parse(existing.replace(/^\uFEFF/, '')), { mcp_servers: {}, ...parse(planned) });
  } catch (error) {
    // A file can also be too deep to compare
    if (!(error instanceof TomlError)) return edited;
    return `.codex/config.toml is not valid TOML, see line ${error.line}, column ${error.column}.`;
  }
  if (own.length === 0) return edited;
  const more = own.length > LISTED ? ` and ${own.length - LISTED} more` : '';
  const list = own.slice(0, LISTED).join(', ');
  return `${edited} It has what PromptScript would not write now: ${list}${more}.`;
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
  return (
    `${describeFile(existing, planned)} Move your settings to ` +
    '~/.codex/config.toml, delete the file and compile again, or run prs compile in a ' +
    'terminal and answer No to keep it. --force replaces it and they are lost.'
  );
}
