import { isTable, type Table } from './foreign-project.js';

const SCOPE_KEYS = ['applyTo', 'paths', 'globs', 'glob'];
const EVERY_FILE = new Set(['**', '**/*']);
/** The scope of a text for the whole project */
const WHOLE = '';

/** Commas separate globs, except inside braces. */
function splitGlobs(text: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const char of text) {
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (char === ',' && depth <= 0) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts;
}

/** The globs in one form, so that two lists can be compared. */
function scopeOf(value: unknown): string {
  if (value === undefined || value === null) return WHOLE;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const globs = Array.isArray(value) ? value.map(String) : splitGlobs(text);
  const texts = globs.map((glob) => glob.trim()).filter((glob) => glob !== '');
  if (texts.some((glob) => EVERY_FILE.has(glob))) return WHOLE;
  return [...new Set(texts)].sort((a, b) => a.localeCompare(b)).join('\n');
}

function scopesIn(fields: Table): string[] {
  return SCOPE_KEYS.filter((key) => fields[key] !== undefined).map((key) => scopeOf(fields[key]));
}

/** The files which a file with this header is for. */
export function scopeOfFile(fields: Table): string {
  return scopesIn(fields)[0] ?? WHOLE;
}

/** All scopes with which rulesync can write a rule. The section of a tool can have its own one. */
export function scopesOfRule(fields: Table): Set<string> {
  if (fields['root'] === true) return new Set([WHOLE]);
  const sections = Object.values(fields).filter(isTable);
  const isAlways = sections.some(({ alwaysApply }) => alwaysApply === true);
  return new Set([
    scopeOf(fields['globs']),
    ...sections.flatMap(scopesIn),
    ...(isAlways ? [WHOLE] : []),
  ]);
}
