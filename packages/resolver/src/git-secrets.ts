/**
 * The secrets which Git sends for us, and their removal from what it says. A server can
 * repeat any of them in its answer, in a form which is in no URL.
 */

import { redactMessage } from './git-url-utils.js';

/** A shorter value stands in many words, so it would turn a message into stars. */
const MIN_SECRET_LENGTH = 3;

/**
 * A name without a password can be a token, which is long. A shorter one is a name, such
 * as an organization which also stands in the path.
 */
const MIN_TOKEN_NAME_LENGTH = 8;

const USER_INFO = /^([a-z][a-z\d+.-]*):\/\/([^/?#]*)@/i;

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

/** The password of an address, or its name alone when that can be a token. */
function addressSecrets(url: string): Secrets {
  const [, scheme = '', userInfo = ''] = USER_INFO.exec(url.trim()) ?? [];
  const colon = userInfo.indexOf(':');
  const name = colon < 0 ? userInfo : userInfo.slice(0, colon);
  const password = colon < 0 ? '' : userInfo.slice(colon + 1);
  const pair = `${decoded(name)}:${decoded(password)}`;
  if (password) return { values: [password, userInfo, pair], pair };
  // An SSH login name is no secret
  if (!name || scheme.toLowerCase() === 'ssh') return { values: [] };
  return { values: name.length < MIN_TOKEN_NAME_LENGTH ? [] : [name], pair };
}

/** A text as it is and percent-encoded, which some servers write in lower case. */
function spellings(text: string): string[] {
  const encoded = encodeURIComponent(text);
  const lower = encoded.replaceAll(/%[\dA-F]{2}/g, (escape) => escape.toLowerCase());
  return [text, encoded, lower];
}

/**
 * Every spelling of the passwords and tokens of these addresses and of the config: as
 * written, decoded, percent-encoded and in the base64 of a Basic header. The longest is
 * first, as a short one can be a part of it.
 *
 * @internal
 */
export function secretForms(addresses: readonly string[], token?: string): string[] {
  const found = addresses.map(addressSecrets);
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
 * The error of a failed Git command, as simple-git gives it, without the secrets. They go
 * first, the longest before its parts: the redaction of addresses would take a part of a
 * password for an address and leave the rest.
 *
 * @internal
 */
export function withoutSecrets(
  error: Buffer | Error | undefined,
  addresses: readonly string[],
  secrets: readonly string[]
): Buffer | Error | undefined {
  const cleaned = (text: string): string =>
    redactMessage(
      secrets.reduce((shown, secret) => shown.replaceAll(secret, '***'), text),
      ...addresses
    );
  if (Buffer.isBuffer(error)) return Buffer.from(cleaned(error.toString('utf-8')));
  if (error) {
    error.message = cleaned(error.message);
    if (error.stack) error.stack = cleaned(error.stack);
  }
  return error;
}
