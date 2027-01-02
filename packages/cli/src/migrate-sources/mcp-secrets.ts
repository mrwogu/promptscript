import { isContainerUser } from './container-user.js';
import {
  hasKnownPassword,
  programPlace,
  SEPARATORS,
  runsPasswordProgram,
} from './known-password.js';
import { commandName, hasShortPassword } from './short-password.js';

/** Names of secrets. A word such as `licenseKey` counts by its end, and `author` is no `auth`. */
const SECRET_NAMES = [
  /token(?!iz)|secret|passw|passphrase|passcode|credential|cookie|session|signature|bearer/i,
  /auth(?!or(?!iz))|dsn|webhook|mnemonic|keys?\d*(?:$|[_.-])/i,
  /(?:^|[_.-])(?:pat|pwd|pass|pw|jwt|sid|sig|otp|pin|salt|creds?)\d*(?:$|[_.-])/i,
  /(?<!by|com|tres|sur)pass\d*$|(?:pwd|pw)\d*$/i,
  /(?:^|[_.-])access$/i,
];
/** Names which say that there is no secret: a place, a number of tokens or a switch */
const PLAIN_NAMES = [
  /[_-](?:file|dir|path|stdin)$/i,
  /(?:^|[_.-])max[_-]?(?:[a-z]+[_-]?)?tokens$/i,
  /^-*no[_-]/i,
];

/** Stands for a reference, so that every other text is a literal */
const REF = '\0';
const REFERENCES = [
  /\$\{\{ *[\w.]+ *\}\}|\{\{ *\w+ *\}\}/g,
  /\$\{(?:env:|input:)?\w+(?::-)?\}|\$(?:[a-z_]\w*|\d|[@*#?])/gi,
];
const COMMAND_START = /(?:\$\(|`)(?=<?[a-z._~/])/g;
/** What can stand after a reference, such as the end of a command */
const ONLY_REFERENCES = /^[)\]}`:/.@-]*\0[\0)\]}`:/.@-]*$/;
/** The end of a reference in a line of shell */
const AFTER_REFERENCE = /^([^,;&|]*)[,;&|].*$/;
/** The same in an address, where only `&` ends a value. The marks at the end are of the shell. */
const AFTER_URL_REFERENCE = /^([^&]*?)(?:[,;|]{1,2}|&.*)$/;

/** Forms which are or can be a secret, whatever name they have */
const SECRET_FORMS = [
  /\b(?:gh[a-z]_|github_pat_|glpat-|npm_|sk-|xox[a-z]-|pk_live_|sk_live_)[\w-]{10,}/,
  /\b(?:AKIA|ASIA|AIza)[\w-]{12,}/,
  /\beyJ[\w-]{10,}/,
  /\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/i,
  // Webhook addresses, where the path is the key
  /\bhooks\.slack(?:-gov)?\.com\/(?:services|workflows|triggers)\/\w/i,
  /\bdiscord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]/i,
  /\bapi\.telegram\.org\/bot\d+:[\w-]/i,
  /\bwebhook\.office\.com\/webhookb2\/\w/i,
  /\bbearer +[^\0\s]/i,
  // Credentials in a URL, also with a `/` in the password. `git@` is only a user name.
  /:\/\/(?!git@|(?:[\w.-]*:)?\0@|\0:\0?@)[^\s/]*@/,
  /:\/\/[^\s/:@]*:(?!\d+(?:[/?#\s]|$)|\0(?:[/?#\s@]|$))\S*@/,
  // `name:password@host`, as in the address of a database. A digest is no host.
  /(?<![\w:/@.\0-])(?!npm:)[\w.\0-]+:(?!\0+@)[^\s/:@][^\s/@]*@(?!sha256:)[\w(\0]/i,
];
/** The search below takes very long in a longer text */
const MAX_LENGTH = 8 * 1024;
/** Commands with a password in a short option or on their input */
const PASSWORD_COMMANDS = /\b(?:sshpass|mysql\w*|mariadb\w*|mongo\w*|ldap\w+)\b/;
const PASSWORD_OPTION = /[ \t]-[paw](?![ \t]*\0+(?:[\s;&|)\]}`]|$))/;
/** Here `-p` is a port */
const REDIS = /\bredis-cli\b/;
const REDIS_OPTION = /[ \t]-[aw](?![ \t]*\0+(?:[\s;&|)\]}`]|$))/;
const PASSWORD_INPUT = /\bsudo[ \t]+-\w*S|-stdin\b/;
const PRINTED_TEXT = /\b(?:echo|printf)\b|<<</;

function isSecretName(name: string): boolean {
  const words = name.replaceAll(/([a-z\d])(?=[A-Z])/g, '$1_');
  return (
    !PLAIN_NAMES.some((pattern) => pattern.test(words)) &&
    SECRET_NAMES.some((pattern) => pattern.test(words))
  );
}

/** A login can be a name alone, and a secret is only the part after a colon */
const LOGIN = /(?:^|[_.-])login$/i;
const PASSWORD_IN_LOGIN = /^[^:]*:([\s\S]*)$/;

/** Whether a login has a password which is more than a reference, whatever its name is. */
function hasLiteralPassword(login: string): boolean {
  const password = PASSWORD_IN_LOGIN.exec(login)?.[1]!.trim() ?? '';
  return password !== '' && !ONLY_REFERENCES.test(password);
}

/** `curl -u name:password`, also as `-su` or `--user` */
const LOGIN_OPTION = /(?<!\S)(?:-[a-z]{0,20}u|--(?:proxy-)?user)(?:\s+|=)?(\S+)/gi;

/** HTTPie has its login in `-a` */
const HTTPIE = new Set(['http', 'https']);
const HTTPIE_LOGIN = /(?<!\S)-a(?:\s+|=)?(\S+)/g;

/** `user:group` of a container, as names or as numbers */
const USER_AND_GROUP = /^(?:\d+|[a-z_][a-z\d_-]*):(?:\d+|[a-z_][a-z\d_-]*)$/;

/** The value of an option, without a `;` which can stand after a word of a shell. */
function loginIn(value: string): string {
  return value.replace(/[;&|]{1,2}$/, '');
}

function isLiteralLogin(login: string): boolean {
  return !login.includes('://') && hasLiteralPassword(login);
}

/** Whether an option has a login with a literal password. */
function hasLoginOption(text: string): boolean {
  return [...text.matchAll(LOGIN_OPTION)].some(({ 0: option, 1: value, index }) => {
    const login = loginIn(value!);
    if (!isLiteralLogin(login)) return false;
    // In other places the same is a login
    return !(USER_AND_GROUP.test(login) && isContainerUser(option, text.slice(0, index)));
  });
}

/** Only the name counts. What the value looks like says nothing about a password. */
function isSecretPair(name: string, value: string): boolean {
  if (LOGIN.test(name) && hasLiteralPassword(value)) return true;
  return value.trim() !== '' && !ONLY_REFERENCES.test(value.trim()) && isSecretName(name);
}

/** The text without quotes, where each reference is one character. */
function masked(text: string): string {
  // After a single quote or a backslash a `$` is a part of the literal
  const plain = text.replaceAll(/['\\]\$/g, '').replaceAll(/["'\\]/g, '');
  // What is in a command is checked as other text
  const start = plain.replaceAll(COMMAND_START, `${REF} ( `);
  return REFERENCES.reduce((result, pattern) => result.replaceAll(pattern, REF), start);
}

/** The text with the plain names and values of its URLs, or undefined when one is not valid. */
function decoded(text: string): string | undefined {
  try {
    const plain = text.replaceAll(/:\/\/\S*/g, (url) => decodeURIComponent(url));
    return /:\/\/\S*%[\da-f]{2}/i.test(plain) ? undefined : plain;
  } catch {
    return undefined;
  }
}

/** A long word with letters and digits, but not the digest of a container image. */
function hasRandomWord(text: string): boolean {
  const words = text.replaceAll(/sha256:[\da-f]{64}/g, '').match(/[a-z\d]{20,}/gi) ?? [];
  return words.some((word) => /\d/.test(word) && /[a-z]/i.test(word));
}

const IN_ADDRESS = '\x01';
/** Stands for the end of a command */
const END = '\x02';

/** The text with a mark at each place which is in an address, after its `://`. */
function withAddressMarks(text: string): string {
  return text.replaceAll(/:\/\/\S*/g, (url) => `://${IN_ADDRESS.repeat(url.length - 3)}`);
}

/** `name=value`, `name: value` and `--name value`. In a shell `name=;` has no value. */
function hasSecretPair(text: string): boolean {
  const pairs = [
    ...text.matchAll(
      /(?<![\w.-])([\w.-]+)\]?[ \t]*[=:][ \t]*(?:(?:bearer|basic|token)[ \t]+)?(?=(\S{0,200}))/gi
    ),
    ...text.matchAll(/(?<!\S)-(-?[a-z][\w-]*)[ \t]+(?=(\S{0,200}))/gi),
  ];
  const marked = withAddressMarks(text);
  return pairs.some(({ 1: name, 2: value, index }) => {
    if (value === ';') return false;
    const end = marked[index] === IN_ADDRESS ? AFTER_URL_REFERENCE : AFTER_REFERENCE;
    const first = value!.replace(end, '$1');
    return isSecretPair(name!, ONLY_REFERENCES.test(first) ? first : value!);
  });
}

/**
 * The parts of a line of a shell, where each second one is in quotes. Undefined when it is not sure
 * where a command ends, for example because of a quote in a quote.
 */
function quotedParts(line: string): string[] | undefined {
  const parts = line.split(/("[^"]*"|'[^']*')/);
  const isUnsure = parts.some((part, index) => index % 2 === 0 && /["'\\(`]/.test(part));
  return isUnsure ? undefined : parts;
}

/** A text in a variable, which a later command of the line can use as its options */
const TEXT_IN_VARIABLE = /(?:^|[\s;&|])\w+=["'][^"']*\s-/;

/** The commands of a line of a shell. All of it is one command when it is not sure. */
function commandsIn(line: string): string[] {
  if (TEXT_IN_VARIABLE.test(line)) return [line];
  const open = quotedParts(line)?.map((part, index) =>
    index % 2 === 0 ? part.replaceAll(/(?<![<>])[&|](?!>)|[;\n]/g, END) : part
  );
  return open?.join('').split(END) ?? [line];
}

function runsHttpie(form: string): boolean {
  return programPlace(form.split(/\s+/), HTTPIE) >= 0;
}

function hasLiteralLogin(form: string): boolean {
  return [...form.matchAll(HTTPIE_LOGIN)].some(([, value]) => isLiteralLogin(loginIn(value!)));
}

/** Whether a command runs HTTPie with a literal password. */
function hasHttpieLogin(command: string): boolean {
  const parts = quotedParts(command);
  // A command in a quote can have quotes and ends of its own, so all of the text counts
  if (!parts || /\$\(|`/.test(command)) {
    const form = masked(command);
    return form.split(SEPARATORS).some(runsHttpie) && hasLiteralLogin(form);
  }
  // A text with a separator is one value, as in an address, or a line of its own, as after `-c`
  const isLine = (part: string, index: number): boolean => index % 2 === 1 && SEPARATORS.test(part);
  const outer = parts.map((part, index) =>
    isLine(part, index) ? part.replaceAll(/[;&|()]|(?<!^["'])\s(?!["']$)/g, '-') : part
  );
  return (
    masked(outer.join(''))
      .split(SEPARATORS)
      .some((form) => runsHttpie(form) && hasLiteralLogin(form)) ||
    parts
      .filter((part, index) => isLine(part, index))
      .some((part) => hasHttpieLogin(part.slice(1, -1)))
  );
}

/** Whether one command has a literal password in a short option, also in an address. */
function hasPasswordOption(command: string): boolean {
  return [command, decoded(command) ?? ''].some((text) => {
    const form = masked(text);
    return (
      (PASSWORD_COMMANDS.test(form) && PASSWORD_OPTION.test(form)) ||
      (REDIS.test(form) && REDIS_OPTION.test(form)) ||
      hasHttpieLogin(text)
    );
  });
}

/**
 * Whether an address, an argument or a command has a literal secret, or cannot be read for sure.
 * It does not say where the secret is, so the caller leaves out everything.
 *
 * @param commands - The commands in the text, when it is no line of a shell
 */
export function canHaveSecret(text: string, commands?: readonly string[]): boolean {
  if (text.length > MAX_LENGTH) return true;
  const plain = decoded(text);
  if (plain === undefined || (commands ?? commandsIn(text)).some(hasPasswordOption)) return true;
  return [text, plain]
    .map(masked)
    .some(
      (form) =>
        SECRET_FORMS.some((pattern) => pattern.test(form)) ||
        (PASSWORD_INPUT.test(form) && PRINTED_TEXT.test(form)) ||
        hasLoginOption(form) ||
        hasKnownPassword(form) ||
        hasRandomWord(form) ||
        hasSecretPair(form)
    );
}

/** `--name=value`, `name:value`, or the name of an option or a setting before its value */
const NAMED_ARGUMENT = /^([\w.-]+)[=:]([\s\S]*)$/;
const NAME_ARGUMENT = /^(?:-[\w.-]+|(?:api[_-]?)?(?:key|token|secret|password))$/i;

/** Programs which make commands out of their arguments, so a separator can end one there */
const COMMAND_RUNNERS = new Set(
  'cmd eval fd find parallel powershell pwsh ssh watch wsl'.split(' ')
);

/** An argument which is only the end of a command, as `;` of `find -exec` */
const END_ARGUMENT = /^(?:&&?|\|\|?|\\?;)$|[^\\];$/;

/** `source:target` of a mount, or its target by name. A drive letter alone is no source. */
const MOUNT_PAIR = /^(?:--(?:volume|mount)=)?(?:[a-z]:)?[^-:][^:]+:\//i;
const MOUNT_TARGET = /,(?:target|dst|destination)=\//;

/** Whether a program which runs commands is one here, and not only a value or a file. */
function runsCommands(words: readonly string[]): boolean {
  // Before an option, as in `-s ; -Q`, a separator is the value of another one
  const ends = words.map(
    (word, index) => END_ARGUMENT.test(word) && words[index + 1]?.startsWith('-') === false
  );
  return words.some((word, runner) => {
    if (!COMMAND_RUNNERS.has(commandName(word))) return false;
    // The target of a mount can have the name of one, such as `/find`
    if (MOUNT_PAIR.test(word) || MOUNT_TARGET.test(word)) return false;
    const before = words.slice(ends.slice(0, runner).lastIndexOf(true) + 1, runner);
    return !runsPasswordProgram(before.join(' ').split(/\s+/));
  });
}

/**
 * Whether the arguments have the literal password of a known program. No shell reads them, so a
 * separator in one is text, and the options behind it count for the same program.
 */
function hasPasswordArgument(parts: readonly string[]): boolean {
  if (runsCommands(parts)) return false;
  const words = parts.map((part) =>
    SEPARATORS.test(part) ? masked(part).replaceAll(/[;&|()`\s]/g, '_') : masked(part)
  );
  return hasKnownPassword(words.join(' '));
}

/** Whether a command can have a literal secret. The whole of an argument is a value. */
export function canCommandHaveSecret(parts: readonly string[]): boolean {
  const line = parts.join(' ');
  // An argument with a separator is one value, so it gets its quotes back. With quotes of its own
  // nobody knows where a command in it ends, and the backslash says so.
  const quoted = /["']/.test(line)
    ? String.raw`\ ${line}`
    : parts.map((part) => (SEPARATORS.test(part) ? `"${part}"` : part)).join(' ');
  if (canHaveSecret(line, [quoted]) || hasPasswordArgument(parts)) return true;
  if (hasShortPassword(parts.map(masked))) return true;
  return parts.some((part, index) => {
    const [, name = part, own] = NAMED_ARGUMENT.exec(part) ?? [];
    const value = own ?? (NAME_ARGUMENT.test(part) ? parts[index + 1] : undefined) ?? '';
    return isSecretPair(name, masked(value.trim().replace(SCHEME, '')));
  });
}

/** The scheme of a header, which stays when its value is replaced */
const SCHEME = /^(?:bearer|basic|token)[ \t]+/i;

export type EntryValue = 'plain' | 'secret' | 'unsure';

/** What a value of `env` or `headers` is. Only a secret without a reference in it can be replaced. */
export function entryValue(name: string, text: string): EntryValue {
  const value = text.trim().replace(SCHEME, '');
  const form = masked(value);
  // What stands after a scheme is a secret in every header
  const field = value === text.trim() ? name : 'token';
  if (!isSecretPair(field, form) && !canHaveSecret(value)) return 'plain';
  return form.includes(REF) ? 'unsure' : 'secret';
}

/** `${NAME}`, `${env:NAME}`, `$NAME`, `{{ NAME }}` and `${{ secrets.NAME }}` */
const VARIABLE = /(?:\$\{?|\{\{ *)(?:env:|\{ *(?:secrets|vars)\.)?([a-z_]\w*)/gi;

/** The names of the variables which a text reads, in upper case. */
export function variablesIn(text: string): string[] {
  return [...text.matchAll(VARIABLE)].map(([, name]) => name!.toUpperCase());
}

/** A variable for one value of a server, with a name which nothing else reads. */
export function newVariable(server: string, key: string, taken: Set<string>): string {
  const plain = `${server}_${key}`.replaceAll(/\W+/g, '_').toUpperCase();
  const name = /^\d/.test(plain) ? `_${plain}` : plain;
  let free = name;
  let count = 2;
  while (taken.has(free)) {
    free = `${name}_${count}`;
    count += 1;
  }
  taken.add(free);
  return free;
}

/** The value with the variable in place of the secret. The scheme of a header stays. */
export function withVariable(text: string, variable: string): string {
  return `${SCHEME.exec(text.trim())?.[0] ?? ''}\${${variable}}`;
}
