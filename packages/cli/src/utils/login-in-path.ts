import { posix } from 'node:path';
import { redactAbout, redactRepoUrl } from '@promptscript/resolver';

// The same words and rule as in the credentials check of the server, which a spec compares.
/** A query or fragment parameter with one of these words in its name holds a secret. */
const SECRET_WORDS = new Set(
  'key sig sigv4 auth oauth authorization pat pwd pass passphrase jwt sas bearer'.split(' ')
);
/** A word which ends with one of these holds a secret too, such as `githubtoken`. */
const SECRET_ENDINGS = (
  'token secret password passwd signature credential apikey accesskey accesskeyid authkey ' +
  'sessionkey deploykey privatekey secretkey signingkey encryptionkey masterkey licensekey gpgkey'
).split(' ');

/** The words of a parameter name, such as `X-Auth-Token`, `accessToken` or `token[]`. */
function wordsOf(name: string): string[] {
  return name
    .replaceAll(/%([\da-f]{2})/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .split(/[^\p{L}\p{N}]+|(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/u)
    .map((word) => word.toLowerCase());
}

function isSecretWord(word: string): boolean {
  // `token2` and `tokens` name a token too
  const bare = word.replace(/(?<!\d)\d+$/, '');
  return [word, bare, bare.replace(/s$/, '')].some(
    (form) => SECRET_WORDS.has(form) || SECRET_ENDINGS.some((ending) => form.endsWith(ending))
  );
}

/** Whether an address has a parameter in its query or fragment which can hold a secret. */
export function hasSecretParameter(address: string): boolean {
  return Array.from(address.matchAll(/[?&#]([^?&#=/]+)=./g)).some(([, name = '']) =>
    wordsOf(name).some(isSecretWord)
  );
}

/**
 * A registry path with a version, such as `@company/team/base@feature/docs`. What stands behind
 * the version `@` must not look like a host. A host without a dot looks like a branch, so this
 * only says that a path is allowed. A message about it still hides what could be a login.
 */
const VERSIONED_PATH = /^@[\w.-]+(?:\/@?[\w.-]+)+@([^/@:?#\\\s]+)(?:\/[^/@:?#\\\s]+)*$/;
const HOST = /^localhost$|\.(?:[a-z]{2,}|xn--[a-z\d-]+)$|^(?:\d{1,3}\.){3}\d{1,3}$/i;

function isVersionedPath(path: string): boolean {
  const version = VERSIONED_PATH.exec(path)?.[1];
  return version !== undefined && !HOST.test(version);
}

/** A query is no login, but a password can have a question mark. */
function withoutQuery(address: string): string {
  const query = address.indexOf('?', address.lastIndexOf('@') + 1);
  return query === -1 ? address : address.slice(0, query);
}

/**
 * The addresses with a login which an import path can stand for, empty when it has none. A user
 * can put an address after an alias or write it with backslashes, and then it does not look like
 * an address any more.
 */
function addressesWithLogin(path: string): string[] {
  // `.` and `..` hide where an address starts. A folder can be named `@scope`, only the first
  // one could be a token without a user.
  const address = path
    .replaceAll('\\', '/')
    .split('/')
    .filter((segment) => segment !== '.' && segment !== '..')
    .join('/')
    .replaceAll('/@', '/_');
  const withoutAlias = address.replace(/^@[^/@:]+\//, '').replace(/^\/+/, '');
  const forms = [address, withoutAlias, withoutAlias.replace(/^git@(?=[^/]*@)/, '')];
  const hasLogin = forms.map(withoutQuery).some((form) => redactRepoUrl(form) !== form);
  if (!hasLogin && !hasSecretParameter(address)) return [];
  return [...forms, withoutAlias.replaceAll('#', '?')];
}

/** Whether an import path holds a user, a password or a token, so that it is refused. */
export function hasLogin(path: string): boolean {
  return !isVersionedPath(path) && addressesWithLogin(path).length > 0;
}

/**
 * A message about an import path without the login of the path, however the message spells it.
 * It can also shorten a path with a version which `hasLogin` allows.
 */
export function hideLogin(message: string, path: string): string {
  return redactAbout(message, ...addressesWithLogin(path));
}

/**
 * The names which the file of an import path can have in a message, the longest first. A
 * version can hold an `@` too, so each one can be the end of the name.
 */
function fileNamesOf(path: string): string[] {
  const start = path.indexOf('/') + 1;
  const names = Array.from(path.matchAll(/@/g), ({ index }) => path.slice(start, index))
    .reverse()
    .flatMap((name) => [name, posix.normalize(name).replace(/^(?:\.\.\/)+/, '')]);
  // Dots alone name no file, and they stand in many other paths
  return names
    .filter((name) => /[^./]/.test(name))
    .flatMap((name) => [name, name.replaceAll('/', '\\')]);
}

/**
 * `hideLogin` for a command which reads or writes the file of the path. The name of the file
 * has no version, so a token before the `@` stands there without the host.
 */
export function hideLoginAndFile(message: string, path: string): string {
  // The message can still name another address with a login
  if (addressesWithLogin(path).length === 0) return hideLogin(message, path);
  const withoutFile = fileNamesOf(path).reduce(
    (text, name) =>
      text.replaceAll(name, (found, at: number) =>
        at === 0 || /[\s"'/\\]/.test(text.charAt(at - 1)) ? '***' : found
      ),
    message
  );
  return hideLogin(withoutFile, path);
}
