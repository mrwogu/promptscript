import { assertRepositoryAddress, stripUrlCredentials } from '@promptscript/resolver';
import { hasSecretParameter } from './login-in-path.js';

/** The user of an SSH address. It is a part of the address, and no secret. */
const SSH_USER = /^(?:git\+)?ssh:\/\/[^/?#:@\s]+@/i;

/** The same in the form `user@host:path`. With `//` or a port behind the colon it is no SSH. */
const SCP_USER = /^[^/?#:@\s]+@[^/?#:@\s]+:(?!\/\/|\d+\/)/;

/** A login which is read from an environment variable, so the file does not hold it. */
const VARIABLE_LOGIN = /^https?:\/\/(?:(?:[^/?#:@\s$]|\$\{\w+\})*:)?\$\{\w+\}@/i;

const SSH_PASSWORD = /^((?:git\+)?ssh:\/\/[^/?#:@\s]+):[^/?#]*@/i;

/** A token behind the user `git`, as in `git@token@host:path`. */
const SCP_TOKEN = /^git@[^/\s]*@/i;

/**
 * The address of a Git repository as a shared file can hold it, without a password or a token.
 *
 * @throws Error when it is not clear where the login ends, as with a raw `/` in a password
 */
export function addressWithoutLogin(address: string): string {
  const given = address.trim();
  assertRepositoryAddress(given);
  const plain = given.replace(SSH_PASSWORD, '$1@').replace(SCP_TOKEN, 'git@');
  const kept = SSH_USER.exec(plain) ?? SCP_USER.exec(plain) ?? VARIABLE_LOGIN.exec(plain);
  const start = kept?.[0] ?? '';
  const rest = stripUrlCredentials(plain.slice(start.length));
  // A hidden value would be a wrong address, so all parameters go. They can also stand behind
  // a `#`, or a `&` without a `?`.
  const hasSecret = rest.includes('***') || hasSecretParameter(rest);
  return start + (hasSecret ? rest.slice(0, rest.search(/[?&#]|$/)) : rest);
}
