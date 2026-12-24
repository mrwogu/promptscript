import { parse as parseYaml } from 'yaml';

/** The start of `${VAR}` or `${VAR:-default}`. */
const PLACEHOLDER_START = /\$\{[A-Za-z_]\w*(\}|:-)/g;
/** Stands for a value of the environment, which is not in the file. */
const FROM_ENV = '\uE000';
/** Stands for a default which is in the file, however YAML would read its text. */
const SOME_DEFAULT = 'literal-default';
/** The userinfo of a URL and, read ahead, the first segment of its path. */
const URL_USERINFO = /:\/\/([^/?#\s]*)@(?=[^/?#\s]*(?:\/([^/?#\s"'`]*))?)/g;
/** A URL without a scheme: `user:password@host/` or `token@host/org/repo`. */
const BARE_USERINFO = /(?:^|\s)([^\s/?#]*)@([^\s/?#@]+)\/(\S*)/g;
/** `user:${VAR:-password}@`, where YAML or the URL rules can hide the default, as in `#secret`. */
const DEFAULT_PASSWORD = /:\/\/[^/?#\s:@]*:\$\{[A-Za-z_]\w*:-[^}/\s]+\}@/;
const TOKEN_KEY = /(?<![\w-])token["']?\s*:/;
const COMMENT = /(?:^|\s)#(.*)$/gm;
const COMMENTED_TOKEN = /(?<![\w-])token["']?[ \t]*:[ \t]*["']?([^\s"',{}[\]<>|#]+)/g;

export const CREDENTIAL_ERROR =
  'This config file holds, or may hold, a token or a password as plain text, so prs serve ' +
  'does not read or change it. Name the token variable in tokenEnvVar and remove the user ' +
  'name and password from URLs.';

// The CLI expands an expression within one line. The closing brace is searched once, as a
// regular expression for the whole expression takes quadratic time on `${A:-${A:-`.
function expandLine(line: string, fallback?: string): string {
  const start = new RegExp(PLACEHOLDER_START);
  let result = '';
  let cursor = 0;
  for (let match = start.exec(line); match; match = start.exec(line)) {
    const hasDefault = match[1] === ':-';
    const end = hasDefault ? line.indexOf('}', start.lastIndex) + 1 : start.lastIndex;
    if (end === 0) break;
    const written = hasDefault ? line.slice(start.lastIndex, end - 1) : '';
    const value = written ? (fallback ?? written) : FROM_ENV;
    result += line.slice(cursor, match.index) + value;
    cursor = end;
    start.lastIndex = end;
  }
  return result + line.slice(cursor);
}

/** Puts `fallback`, or else the default itself, in place of an expression with a default. */
function expandPlaceholders(text: string, fallback?: string): string {
  return text
    .split('\n')
    .map((line) => expandLine(line, fallback))
    .join('\n');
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
    const isInPath = user === firstSegment;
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
  if (Array.isArray(token)) {
    return token.some((item) => typeof item === 'string' && isLiteral(expandPlaceholders(item)));
  }
  // `!!binary`
  if (token instanceof Uint8Array) return true;
  return typeof token === 'number' || typeof token === 'boolean';
}

/**
 * Whether a parsed config value holds a literal under a `token` key or, by
 * default, a credential in a URL. Every key is walked, so a new config key is
 * covered too.
 */
export function holdsCredential(
  value: unknown,
  isSecretText: (text: string) => boolean = textHoldsUrlCredential,
  seen = new Set<object>()
): boolean {
  if (typeof value === 'string') return isSecretText(value);
  // A YAML alias can make a value hold itself.
  if (typeof value !== 'object' || value === null || seen.has(value)) return false;
  seen.add(value);
  return Object.entries(value).some(
    ([key, entry]) =>
      (key === 'token' && isLiteralToken(entry)) ||
      isSecretText(key) ||
      holdsCredential(entry, isSecretText, seen)
  );
}

// YAML can read a default as a comment, a tag or null, so the text is parsed once more with a
// word in place of each default. The word changes URLs and keys, so only tokens count here.
function defaultHoldsToken(text: string): boolean {
  if (!text.includes(':-')) return false;
  try {
    const options = { logLevel: 'error', uniqueKeys: false } as const;
    const value: unknown = parseYaml(expandPlaceholders(text, SOME_DEFAULT), options);
    return holdsCredential(value, () => false);
  } catch {
    return false;
  }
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
  return (
    commentHoldsToken(expandPlaceholders(comment)) ||
    commentHoldsToken(expandPlaceholders(comment, SOME_DEFAULT)) ||
    textHoldsUrlCredential(comment.replaceAll(/["'`]/g, ' '))
  );
}

/**
 * Whether the text of a config file holds a credential, comments included. Text that is not valid
 * YAML counts when it has a `token` key or a URL with a credential.
 */
export function configTextHoldsCredential(text: string): boolean {
  const comments = Array.from(text.matchAll(COMMENT), ([, comment = '']) => comment);
  if (comments.some(commentHoldsCredential)) return true;
  if (DEFAULT_PASSWORD.test(text)) return true;
  try {
    const value: unknown = parseYaml(expandPlaceholders(text), { logLevel: 'error' });
    return holdsCredential(value) || defaultHoldsToken(text);
  } catch {
    return TOKEN_KEY.test(text) || textHoldsUrlCredential(text.replaceAll(/["']/g, ' '));
  }
}
