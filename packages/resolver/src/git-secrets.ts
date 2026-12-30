/**
 * The secrets which Git sends for us, and their removal from what it says. A server can
 * repeat any of them in its answer, in a form which is in no URL.
 */

import { isHiddenUrl, redactAbout, redactRepoUrl } from './git-url-utils.js';

/** A shorter value stands in many words, so it would turn a message into stars. */
const MIN_SECRET_LENGTH = 3;

/**
 * A name without a password can be a token, which is long. A shorter one is a name, such
 * as an organization which also stands in the path.
 */
const MIN_TOKEN_NAME_LENGTH = 8;

const USER_INFO = /^([a-z][a-z\d+.-]*):\/\/([^/?#]*)@/i;

/** In a hidden address the user part can go on to the last `@`. */
const HIDDEN_USER_INFO = /^([a-z][a-z\d+.-]*):\/\/(.*)@/i;

/** Text with its percent-encoding resolved, or as it is when that is not valid. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

interface Secrets {
  /** Looked for in every spelling */
  values: string[];
  /** What a Basic header holds in base64 */
  pair?: string;
}

/** The password of a user part, or its name alone when that can be a token. */
function userSecrets(scheme: string, userInfo: string, hidden: boolean): Secrets {
  const colon = userInfo.indexOf(':');
  const name = colon < 0 ? userInfo : userInfo.slice(0, colon);
  const password = colon < 0 ? '' : userInfo.slice(colon + 1);
  const pair = `${decoded(name)}:${decoded(password)}`;
  if (password) return { values: [password, userInfo, pair], pair };
  // An SSH login name is no secret, but no login name holds a `/`
  if (!name || (scheme.toLowerCase() === 'ssh' && !userInfo.includes('/'))) return { values: [] };
  // What a hidden address holds is never taken for a name
  return { values: hidden || name.length >= MIN_TOKEN_NAME_LENGTH ? [name] : [], pair };
}

/**
 * The secrets of an address as Git reads it. A hidden address has a second reading, in
 * which its user part holds a `/`, `?`, `#` or `@` more.
 */
function addressSecrets(url: string): Secrets[] {
  const address = url.trim();
  const readings = [{ pattern: USER_INFO, hidden: false }];
  if (isHiddenUrl(address)) readings.push({ pattern: HIDDEN_USER_INFO, hidden: true });
  return readings.map(({ pattern, hidden }) => {
    const [, scheme = '', userInfo = ''] = pattern.exec(address) ?? [];
    return userSecrets(scheme, userInfo, hidden);
  });
}

/** A text as it is and percent-encoded, which some servers write in lower case. */
function spellings(text: string): string[] {
  const encoded = encodeURIComponent(text);
  const lower = encoded.replaceAll(/%[\dA-F]{2}/g, (escape) => escape.toLowerCase());
  return [text, encoded, lower];
}

/** The text with a change to all of it except the names which are kept. */
function outside(text: string, names: string[], change: (part: string) => string): string {
  const [name, ...rest] = names;
  if (!name) return change(text);
  return text
    .split(name)
    .map((part) => outside(part, rest, change))
    .join(name);
}

/**
 * Every spelling of the passwords and tokens of these addresses and of the config: as
 * written, decoded, percent-encoded and in the base64 of a Basic header. The longest is
 * first, as a short one can be a part of it.
 *
 * @internal
 */
export function secretForms(addresses: readonly string[], token?: string): string[] {
  const found = addresses.flatMap(addressSecrets);
  if (token) found.push({ values: [token], pair: `${token}:` });
  const texts = found
    .flatMap(({ values }) => [...values, ...values.map(decoded)])
    .flatMap(spellings);
  const headers = [...found.map(({ pair }) => pair), token]
    .filter((text): text is string => Boolean(text))
    // Without the padding, which a server may drop
    .map((text) =>
      Buffer.from(text)
        .toString('base64')
        .replace(/={1,2}$/, '')
    );
  return [...new Set([...texts, ...headers])]
    .filter((form) => form.length >= MIN_SECRET_LENGTH)
    .sort((left, right) => right.length - left.length);
}

/**
 * The error of a failed Git command, as simple-git gives it, without the secrets.
 *
 * The secrets go before the other redaction, which would take a part of a password for an
 * address and leave the rest. Only the exact URLs go first. The shown names of the
 * repositories stay whole, a password can be a part of one.
 *
 * @internal
 */
export function withoutSecrets(
  error: Buffer | Error | undefined,
  addresses: readonly string[],
  secrets: readonly string[]
): Buffer | Error | undefined {
  const names = addresses.map(redactRepoUrl);
  // A name inside of a secret would cut it, and its parts would stay
  const kept = names.filter((name) => !secrets.some((secret) => secret.includes(name)));
  const star = (text: string): string =>
    secrets.reduce((shown, secret) => shown.replaceAll(secret, '***'), text);
  const cleaned = (text: string): string => {
    const known = addresses.reduce(
      (shown, url, index) => shown.replaceAll(url, () => names[index]!),
      text
    );
    return redactAbout(outside(known, kept, star), ...addresses);
  };
  if (Buffer.isBuffer(error)) return Buffer.from(cleaned(error.toString('utf-8')));
  if (error) {
    error.message = cleaned(error.message);
    if (error.stack) error.stack = cleaned(error.stack);
  }
  return error;
}
