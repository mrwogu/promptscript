import { parse as parseYaml } from 'yaml';

/** The start of `${VAR}` or `${VAR:-default}`. */
const PLACEHOLDER_START = /\$\{[A-Za-z_]\w*(\}|:-)/g;
/** Stands for a value of the environment, which is not in the file. */
const FROM_ENV = '\uE000';
/** The userinfo of a URL and, read ahead, the first segment of its path. */
const URL_USERINFO = /:\/\/([^/?#\s]*)@(?=[^/?#\s]*(?:\/([^/?#\s"'`]*))?)/g;
/** A URL without a scheme: `user:password@host/` or `token@host/org/repo`. */
const BARE_USERINFO = /(?:^|\s)([^\s/?#]*)@([^\s/?#@]+)\/(\S*)/g;
const TOKEN_KEY = /(?<![\w-])token["']?\s*:/;
const COMMENT = /(?:^|\s)#(.*)$/gm;
const COMMENTED_TOKEN = /(?<![\w-])token["']?[ \t]*:[ \t]*["']?([^\s"',{}[\]<>|#]+)/g;

export const CREDENTIAL_ERROR =
  'This config file holds, or may hold, a token or a password as plain text, so prs serve ' +
  'does not read or change it. Name the token variable in tokenEnvVar and remove the user ' +
  'name and password from URLs.';

// The CLI expands an expression within one line. The closing brace is searched once, as a
// regular expression for the whole expression takes quadratic time on `${A:-${A:-`.
function expandLine(line: string): string {
  const start = new RegExp(PLACEHOLDER_START);
  let result = '';
  let cursor = 0;
  for (let match = start.exec(line); match; match = start.exec(line)) {
    const hasDefault = match[1] === ':-';
    const end = hasDefault ? line.indexOf('}', start.lastIndex) + 1 : start.lastIndex;
    if (end === 0) break;
    const value = hasDefault ? line.slice(start.lastIndex, end - 1) : FROM_ENV;
    result += line.slice(cursor, match.index) + value;
    cursor = end;
    start.lastIndex = end;
  }
  return result + line.slice(cursor);
}

function expandPlaceholders(text: string): string {
  return text.split('\n').map(expandLine).join('\n');
}

function isLiteral(secret: string): boolean {
  return secret.replaceAll(FROM_ENV, '') !== '';
}

function schemeUrlHoldsCredential(text: string): boolean {
  return Array.from(text.matchAll(URL_USERINFO)).some((match) => {
    const [, userinfo = '', firstSegment] = match;
    const [user = '', ...rest] = userinfo.split(':');
    const password = rest.join(':');
    if (password) return isLiteral(password);
    // An SSH user name is no secret. Elsewhere a user name alone can be a token.
    const isSsh = text.slice(Math.max(match.index - 3, 0), match.index).toLowerCase() === 'ssh';
    // Azure DevOps puts the organization in front of the host: `https://org@dev.azure.com/org/`.
    // Such a user name is in the path too, so it is no secret.
    const isInPath = rest.length === 0 && user === firstSegment;
    return !isSsh && !isInPath && isLiteral(user);
  });
}

function bareUrlHoldsCredential(text: string): boolean {
  return Array.from(text.matchAll(BARE_USERINFO)).some(
    ([, userinfo = '', host = '', path = '']) => {
      const colon = userinfo.indexOf(':');
      if (colon >= 0) return isLiteral(userinfo.slice(colon + 1));
      // `git@host:org/repo` is an SSH address, not a token.
      if (userinfo === 'git' || /:\D/.test(host)) return false;
      const [first, ...others] = path.split('/');
      return others.length > 0 && userinfo !== first && isLiteral(userinfo);
    }
  );
}

function textHoldsUrlCredential(text: string): boolean {
  const expanded = expandPlaceholders(text);
  return schemeUrlHoldsCredential(expanded) || bareUrlHoldsCredential(expanded);
}

function isLiteralToken(token: unknown): boolean {
  if (typeof token === 'string') return isLiteral(expandPlaceholders(token));
  return typeof token === 'number' || typeof token === 'boolean';
}

/**
 * Whether a parsed config value holds a literal under a `token` key or a credential
 * in a URL. Every key is walked, so a new config key is covered too.
 */
export function holdsCredential(value: unknown, seen = new Set<object>()): boolean {
  if (typeof value === 'string') return textHoldsUrlCredential(value);
  // A YAML alias can make a value hold itself.
  if (typeof value !== 'object' || value === null || seen.has(value)) return false;
  seen.add(value);
  return Object.entries(value).some(
    ([key, entry]) =>
      (key === 'token' && isLiteralToken(entry)) ||
      textHoldsUrlCredential(key) ||
      holdsCredential(entry, seen)
  );
}

// The value ends the comment or an item of a flow map, so that "Token: see the docs" does not count.
function endsValue(rest: string): boolean {
  const next = (rest.startsWith('"') || rest.startsWith("'") ? rest.slice(1) : rest).trimStart();
  return next === '' || ',}#'.includes(next.charAt(0));
}

function commentHoldsToken(comment: string): boolean {
  return Array.from(comment.matchAll(COMMENTED_TOKEN)).some((match) => {
    const [found, token = ''] = match;
    // `null`, `~`, `...` and `***` are no tokens.
    if (token === 'null' || !/[a-z\d]/i.test(token) || !isLiteral(token)) return false;
    return endsValue(comment.slice(match.index + found.length));
  });
}

function commentHoldsCredential(comment: string): boolean {
  const expanded = expandPlaceholders(comment);
  return commentHoldsToken(expanded) || textHoldsUrlCredential(expanded.replaceAll(/["'`]/g, ' '));
}

/**
 * Whether the text of a config file holds a credential, comments included. Text that is not valid
 * YAML counts when it has a `token` key or a URL with a credential.
 */
export function configTextHoldsCredential(text: string): boolean {
  const comments = Array.from(text.matchAll(COMMENT), ([, comment = '']) => comment);
  if (comments.some(commentHoldsCredential)) return true;
  try {
    return holdsCredential(parseYaml(expandPlaceholders(text), { logLevel: 'error' }));
  } catch {
    return TOKEN_KEY.test(text) || textHoldsUrlCredential(text.replaceAll(/["']/g, ' '));
  }
}
