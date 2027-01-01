import { parseFrontmatter, readMarkdownSource } from './frontmatter.js';
import { isTable, tableOf } from './foreign-project.js';
import { canCommandHaveSecret, entryValue } from './mcp-secrets.js';

function hasSecret(name: string, value: unknown): boolean {
  if (typeof value === 'string') return entryValue(name, value) !== 'plain';
  if (Array.isArray(value)) {
    const texts = value.filter((item) => typeof item === 'string');
    return canCommandHaveSecret(texts) || value.some((item) => hasSecret('', item));
  }
  if (!isTable(value)) return false;
  return Object.entries(value).some(([key, item]) => {
    // What an argument means depends on the command
    const isLine = key === 'args' && Array.isArray(item);
    return hasSecret(key, isLine ? [value['command'], ...item] : item);
  });
}

/** The servers of a header by name. Claude Code also takes a list with a map for each server. */
function serversOf(value: unknown): [string, unknown][] {
  return (Array.isArray(value) ? value : [value]).flatMap((item) => Object.entries(tableOf(item)));
}

const FIELDS = [
  { field: 'hooks', label: 'hook' },
  { field: 'mcpServers', label: 'MCP server' },
] as const;

/**
 * Say which hooks and servers in the header of a skill or an agent can have a literal secret. The
 * file is copied as it is, so the notes name the place and never the value.
 */
export function frontmatterSecretNotes(file: string, text: string, copy: string): string[] {
  const fields = parseFrontmatter(text)?.fields;
  if (!fields) {
    if (readMarkdownSource(text)) return [];
    return [
      `${file}: the header is too long or not valid, so it was not checked for secrets, and it ` +
        `was copied as it is. Look for them in ${copy} before you compile or commit.`,
    ];
  }
  return FIELDS.flatMap(({ field, label }) => {
    const names = serversOf(fields[field])
      .filter(([, value]) => hasSecret('', value))
      .map(([name]) => name);
    if (names.length === 0) return [];
    return [
      `${file}: ${label} ${names.join(', ')} can have a literal secret, and it was copied as it ` +
        `is. Read it from a variable in ${copy} before you compile or commit.`,
    ];
  });
}
