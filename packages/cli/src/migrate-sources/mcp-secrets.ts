const SECRET_NAMES = [
  /token(?!iz)|secret|passw|passphrase|credential|cookie|session|signature|dsn/i,
  /(?:api|access|account|private|secret)[_-]?key|auth(?!or(?!iz))/i,
  /(?:^|[_.-])(?:pat|key|pwd|pass|jwt|sid|sig)(?:$|[_.-])/i,
];
/** Names such as `--key-file`, which hold a place and no secret */
const PLACE_NAME = /[_-](?:file|dir|path|stdin)$/i;
/** Settings such as MAX_TOKENS, which hold a number and no secret */
const COUNT_NAME = /tokens|max|limit|count|timeout|ttl|port|size|expir/i;

/** Stands for a reference, so that every other text is a literal */
const REF = '\0';
const REFERENCES = [
  /\$\{\{ *[\w.]+ *\}\}|\{\{ *\w+ *\}\}/g,
  /\$\{(?:env:|input:)?\w+(?::-)?\}|\$(?:[a-z_]\w*|\d|[@*#?])/gi,
];
const COMMAND_START = /(?:\$\(|`)(?=<?[a-z._~/])/g;
/** What can stand after a reference, such as the end of a command */
const ONLY_REFERENCES = /^[\0)\]}`:/.@-]+$/;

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
  /:\/\/[^\s/:@]*:(?!\d+(?:[/?#\s]|$)|\0)\S*@/,
  // `curl -u name:password`. Two numbers are the user and group of a container.
  /(?:^|\s)(?:-[a-z]*u|--(?:proxy-)?user)[ =]?(?!\S*:\/\/|[^\s:]*:\0|\d+:\d+)[^\s:]+:\S/i,
];
/** Commands with a password in a short option or on their input */
const PASSWORD_COMMANDS = /\b(?:sshpass|mysql\w*|mariadb\w*|mongo\w*|redis-cli|ldap\w+)\b/;
const PASSWORD_OPTION = / -[paw](?! ?\0)/;
const PASSWORD_INPUT = /\bsudo -\w*S|-stdin\b/;
const PRINTED_TEXT = /\b(?:echo|printf)\b|<<</;

function isSecretName(name: string): boolean {
  return !PLACE_NAME.test(name) && SECRET_NAMES.some((pattern) => pattern.test(name));
}

function isSecretPair(name: string, value: string): boolean {
  if (value === '' || ONLY_REFERENCES.test(value) || !isSecretName(name)) return false;
  if (/^(?:true|false|none|null)$/i.test(value)) return false;
  return !(/^\d+$/.test(value) && COUNT_NAME.test(name));
}

/** The text without quotes, where each reference is one character. */
function masked(text: string): string {
  // After a single quote or a backslash a `$` is a part of the literal
  const plain = text.replaceAll(/['\\]\$/g, '').replaceAll(/["'\\]/g, '');
  // What is in a command is checked as other text
  const start = plain.replaceAll(COMMAND_START, `${REF} `);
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

/** `name=value`, `name: value` and `--name value` */
function hasSecretPair(text: string): boolean {
  const pairs = [
    ...text.matchAll(
      /(?<![\w.-])([\w.-]+)(?:=| ?: ?)(?:(?:bearer|basic|token) +)?(?=([^\s,;&|]*))/gi
    ),
    ...text.matchAll(/(?<!\S)-(-?[a-z][\w-]*) +(?=(\S*))/gi),
  ];
  return pairs.some(([, name, value]) => isSecretPair(name!, value!));
}

/**
 * Whether an address, an argument or a command has a literal secret, or cannot be read for sure.
 * It does not say where the secret is, so the caller leaves out everything.
 */
export function canHaveSecret(text: string): boolean {
  const plain = decoded(text);
  if (plain === undefined) return true;
  return [text, plain]
    .map(masked)
    .some(
      (form) =>
        SECRET_FORMS.some((pattern) => pattern.test(form)) ||
        (PASSWORD_COMMANDS.test(form) && PASSWORD_OPTION.test(form)) ||
        (PASSWORD_INPUT.test(form) && PRINTED_TEXT.test(form)) ||
        hasRandomWord(form) ||
        hasSecretPair(form)
    );
}

/** The scheme of a header, which stays when its value is replaced */
const SCHEME = /^(?:bearer|basic|token) +/i;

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
  for (let count = 2; taken.has(free); count++) free = `${name}_${count}`;
  taken.add(free);
  return free;
}

/** The value with the variable in place of the secret. The scheme of a header stays. */
export function withVariable(text: string, variable: string): string {
  return `${SCHEME.exec(text.trim())?.[0] ?? ''}\${${variable}}`;
}
