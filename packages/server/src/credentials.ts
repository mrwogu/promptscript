import { parse as parseYaml } from 'yaml';

/** `${VAR}` and `${VAR:-default}`, as the CLI expands them in the config. */
const PLACEHOLDER = /\$\{[A-Za-z_]\w*(?::-([^}\n]*))?\}/g;
/** Stands for a value of the environment, which is not in the file. */
const FROM_ENV = '\uE000';
const URL_USERINFO = /(ssh)?:\/\/([^/?#\s]*)@/gi;
/** A URL without a scheme: `user:password@host/` or `token@host/org/repo`. */
const BARE_USERINFO = /(?:^|\s)([^\s/?#]*)@([^\s/?#@]+)\/(\S*)/g;
const TOKEN_KEY = /(?<![\w-])token["']?\s*:/;
const COMMENT = /(?:^|\s)#(.*)$/gm;
/** `token:` followed by one word, so that a sentence such as "Token: see the docs" does not count. */
const COMMENTED_TOKEN =
  /(?<![\w-])token["']?[ \t]*:[ \t]*["']?([^\s"',{}[\]<>|#]+)["']?[ \t]*(?:[,}#].*)?$/;

export const CREDENTIAL_ERROR =
  'This config file holds, or may hold, a token or a password as plain text, so prs serve ' +
  'does not read or change it. Name the token variable in tokenEnvVar and remove the user ' +
  'name and password from URLs.';

function expandPlaceholders(text: string): string {
  return text.replaceAll(PLACEHOLDER, (_match, fallback?: string) => fallback ?? FROM_ENV);
}

function isLiteral(secret: string): boolean {
  return secret.replaceAll(FROM_ENV, '') !== '';
}

function schemeUrlHoldsCredential(text: string): boolean {
  return Array.from(text.matchAll(URL_USERINFO)).some(([, ssh, userinfo = '']) => {
    const [user = '', ...rest] = userinfo.split(':');
    const password = rest.join(':');
    // An SSH user name is no secret. Elsewhere a user name alone can be a token.
    return isLiteral(ssh ? password : password || user);
  });
}

function bareUrlHoldsCredential(text: string): boolean {
  return Array.from(text.matchAll(BARE_USERINFO)).some(
    ([, userinfo = '', host = '', path = '']) => {
      const colon = userinfo.indexOf(':');
      if (colon >= 0) return isLiteral(userinfo.slice(colon + 1));
      // `git@host:org/repo` is an SSH address, not a token.
      return userinfo !== 'git' && !/:\D/.test(host) && path.includes('/') && isLiteral(userinfo);
    }
  );
}

function textHoldsUrlCredential(text: string): boolean {
  const expanded = expandPlaceholders(text);
  return schemeUrlHoldsCredential(expanded) || bareUrlHoldsCredential(expanded);
}

function isLiteralToken(auth: unknown): boolean {
  if (typeof auth !== 'object' || auth === null || !('token' in auth)) return false;
  const { token } = auth;
  if (typeof token === 'string') return isLiteral(expandPlaceholders(token));
  return token !== null && token !== undefined;
}

/**
 * Whether a parsed config value holds a token in an `auth` map or a credential
 * in a URL. Every key is walked, so a new config key is covered too.
 */
export function holdsCredential(value: unknown, seen = new Set<object>()): boolean {
  if (typeof value === 'string') return textHoldsUrlCredential(value);
  // A YAML alias can make a value hold itself.
  if (typeof value !== 'object' || value === null || seen.has(value)) return false;
  seen.add(value);
  return Object.entries(value).some(
    ([key, entry]) =>
      (key === 'auth' && isLiteralToken(entry)) ||
      textHoldsUrlCredential(key) ||
      holdsCredential(entry, seen)
  );
}

function commentHoldsCredential(comment: string): boolean {
  const expanded = expandPlaceholders(comment);
  const token = COMMENTED_TOKEN.exec(expanded)?.[1] ?? '';
  // `null`, `~`, `...` and `***` are no tokens.
  if (token !== 'null' && /[a-z\d]/i.test(token) && isLiteral(token)) return true;
  return textHoldsUrlCredential(expanded.replaceAll(/["'`]/g, ' '));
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
