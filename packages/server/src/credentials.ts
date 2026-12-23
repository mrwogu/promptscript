import { parse as parseYaml } from 'yaml';

/** `${VAR}` and `${VAR:-default}`, as the CLI expands them in the config. */
const PLACEHOLDER = /\$\{[A-Za-z_]\w*(?::-([^}\n]*))?\}/g;
/** Stands for a value of the environment, which is not in the file. */
const FROM_ENV = '\uE000';
const URL_USERINFO = /([a-z][a-z\d+.-]*):\/\/([^/?#\s]*)@/gi;
/** A URL without a scheme: `user:password@host/` or `token@host/org/repo`. */
const BARE_USERINFO = /(?:^|\s)([^\s/?#]*)@([^\s/?#@]+)\/(\S*)/g;
const TOKEN_KEY = /(?<![\w-])token["']?\s*:/;

export const CREDENTIAL_ERROR =
  'This config file holds, or may hold, a token or a password as plain text, so prs serve ' +
  'does not read or change it. Name the token variable in tokenEnvVar and remove the user ' +
  'name and password from URLs.';

function expandPlaceholders(text: string): string {
  return text.replace(PLACEHOLDER, (_match, fallback?: string) => fallback ?? FROM_ENV);
}

function isLiteral(secret: string): boolean {
  return secret.replaceAll(FROM_ENV, '') !== '';
}

function textHoldsUrlCredential(text: string): boolean {
  const expanded = expandPlaceholders(text);
  for (const [, scheme = '', userinfo = ''] of expanded.matchAll(URL_USERINFO)) {
    const [user = '', ...rest] = userinfo.split(':');
    const password = rest.join(':');
    // An SSH user name is no secret. Elsewhere a user name alone can be a token.
    if (isLiteral(/ssh$/i.test(scheme) ? password : password || user)) return true;
  }
  for (const [, userinfo = '', host = '', path = ''] of expanded.matchAll(BARE_USERINFO)) {
    const colon = userinfo.indexOf(':');
    if (colon >= 0) {
      if (isLiteral(userinfo.slice(colon + 1))) return true;
      // `git@host:org/repo` is an SSH address, not a token.
    } else if (userinfo !== 'git' && !/:\D/.test(host) && path.includes('/')) {
      if (isLiteral(userinfo)) return true;
    }
  }
  return false;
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

/**
 * Whether the text of a config file holds a credential. Text that is not valid
 * YAML counts when it has a `token` key or a URL with a credential.
 */
export function configTextHoldsCredential(text: string): boolean {
  try {
    return holdsCredential(parseYaml(expandPlaceholders(text), { logLevel: 'error' }));
  } catch {
    return TOKEN_KEY.test(text) || textHoldsUrlCredential(text.replace(/["']/g, ' '));
  }
}
