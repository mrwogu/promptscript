import { isReferenceValue } from '@promptscript/core';

const SECRET_NAMES = [
  /token(?!iz)|secret|passw|passphrase|credential|cookie|session|signature|dsn/i,
  /(?:api|access|account|private|secret)[_-]?key|auth(?!or(?!iz))/i,
  /(?:^|[_.-])(?:pat|key|pwd|pass|jwt|sid|sig)(?:$|[_.-])/i,
];
/** Names such as `--key-file`, which hold a place and no secret */
const PLACE_NAME = /[_-](?:file|dir|path)$/i;
/** Settings such as MAX_TOKENS, which hold a number and no secret */
const COUNT_NAME = /tokens|max|limit|count|timeout|ttl|port|size|expir/i;
/** Forms which the services give their own keys */
const SECRET_VALUES = [
  /\b(?:gh[a-z]_|github_pat_|glpat-|npm_|sk-|xox[a-z]-|pk_live_|sk_live_)[\w-]{10,}/,
  /\b(?:AKIA|ASIA|AIza)[\w-]{12,}/,
  /\beyJ[\w-]{10,}/,
  // Webhook addresses, where the path is the key
  /\bhooks\.slack(?:-gov)?\.com\/(?:services|workflows|triggers)\/\w/i,
  /\bdiscord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]/i,
  /\bapi\.telegram\.org\/bot\d+:[\w-]/i,
  /\bwebhook\.office\.com\/webhookb2\/\w/i,
];
/** What a shell fills in: `$name`, `${name`, `$1`, `$?` and the end of `${name:-}` */
const SHELL_VALUE = /^(?:\$\{?\w+\}?|\$[@*#?!-]|[-=?+]?\})\)*$/;
/** The start of a command in `$(...)` or backticks. Other text after them can be a password. */
const SHELL_COMMAND = /^(?:\$\(|`)(?:<?[a-z._~/][a-z0-9._~/-]*)?[)`]*$/;
const SCHEME = /^(?:bearer|basic|token) +/i;
const FLAG = /^--?[a-z][\w-]*$/i;
/** `--name=value`, `NAME=value` and `Name: value` */
const PAIR = /^(-{0,2}[a-z_][\w.-]*)(=|: ?)(.*)$/is;
/** Longer texts are checked as a whole, because pairs are read one inside of the other */
const MAX_PAIR_LENGTH = 2000;
const URL_FORM = /^[a-z][\w+.-]*:\/\/\S+$/i;

/** `auth-server:latest` is a container image and no name with a value. */
function isImageTag(separator: string, value: string): boolean {
  return separator === ':' && /^(?:latest|v?\d+(?:\.\d+)+)$/.test(value);
}

function isSecretName(name: string): boolean {
  return !PLACE_NAME.test(name) && SECRET_NAMES.some((pattern) => pattern.test(name));
}

function isSecret(name: string, value: string): boolean {
  if (value === '' || isReferenceValue(value.replace(SCHEME, ''))) return false;
  if (SECRET_VALUES.some((pattern) => pattern.test(value))) return true;
  if (/^(?:true|false|none)$/i.test(value)) return false;
  if (/^\d+$/.test(value) && COUNT_NAME.test(name)) return false;
  return isSecretName(name);
}

/** `${NAME}`, `${env:NAME}`, `$NAME`, `{{ NAME }}` and `${{ secrets.NAME }}` */
const VARIABLE = /(?:\$\{?|\{\{ *)(?:env:|\{ *(?:secrets|vars)\.)?([a-z_]\w*)/gi;

/** The names of the variables which a text reads, in upper case. */
export function variablesIn(text: string): string[] {
  return [...text.matchAll(VARIABLE)].map(([, name]) => name!.toUpperCase());
}

/** The text of a URL part. A part which is not encoded well stays readable. */
function decoded(text: string): string {
  return text
    .replaceAll('+', ' ')
    .replaceAll(/%([0-9a-f]{2})/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
}

function variableName(text: string): string {
  const name = text.replaceAll(/_?\W+/g, '_').toUpperCase();
  return /^\d/.test(name) ? `_${name}` : name;
}

/**
 * Replaces the literal secrets of MCP servers by variables, so that no value gets into a `.prs`
 * file or a message. The notes say which variable to set.
 */
export class SecretVariables {
  private readonly values = new Map<string, string>();

  /** The reserved names already stand for another value */
  constructor(
    private readonly notes: string[],
    private readonly reserved: ReadonlySet<string> = new Set()
  ) {}

  /** The entries of `env` or `headers` */
  entries(
    server: string,
    field: 'env' | 'headers',
    source: Record<string, unknown>
  ): Record<string, string> {
    return Object.fromEntries(
      Object.entries(source).map(([key, value]) => {
        const place = `${field} "${key}"`;
        const variable = field === 'env' ? key : `${server}_${key}`;
        return [key, this.value(server, place, key, variable, String(value))];
      })
    );
  }

  /** The command with its arguments */
  command(server: string, parts: string[]): string[] {
    return parts.map((part, index) => {
      const flag = parts[index - 1] ?? '';
      const isValue = FLAG.test(flag) && !FLAG.test(part);
      if (isValue && isSecretName(flag)) {
        return this.value(server, `argument "${flag}"`, flag, `${server}_${flag}`, part);
      }
      return this.value(server, `argument ${index}`, '', `${server}_arg_${index}`, part);
    });
  }

  url(server: string, url: string): string {
    return this.value(server, 'url', '', `${server}_url`, url);
  }

  /** One value, of which only the secret part is replaced when its form is known. */
  private value(
    server: string,
    place: string,
    name: string,
    variable: string,
    text: string
  ): string {
    const cleaned = this.withoutUrlSecrets(server, place, variable, text);
    if (cleaned !== undefined) return cleaned;
    if (isSecret(name, text)) return this.replace(server, place, variable, text);
    if (URL_FORM.test(text)) return text;
    const pair = this.withoutPairSecret(server, place, text);
    if (pair !== undefined) return pair;
    // A quoted value can have spaces, so nothing of the line is kept
    return hasSecretInLine(text) ? this.replace(server, place, variable, text) : text;
  }

  /** `NAME=value` with a clean value, which can be a pair or a URL again. */
  private withoutPairSecret(server: string, place: string, text: string): string | undefined {
    if (text.length > MAX_PAIR_LENGTH) return undefined;
    const [, name = '', separator = '', value = ''] = PAIR.exec(text) ?? [];
    if (name === '' || isImageTag(separator, value)) return undefined;
    if (separator === '=' && /\s/.test(value)) return undefined;
    const own = `${place} (${name})`;
    const cleaned = this.value(server, own, name, `${server}_${name}`, value);
    return cleaned === value ? undefined : name + separator + cleaned;
  }

  /** The URL with variables for its secrets, or nothing when it is no URL with a secret. */
  private withoutUrlSecrets(
    server: string,
    place: string,
    variable: string,
    text: string
  ): string | undefined {
    if (!URL_FORM.test(text)) return undefined;
    const start = text.indexOf('://') + 3;
    const user = userInfo(text.slice(start));
    const rest = text.slice(start + user.length);
    const hostAndPath = rest.split(/[?#]/, 1).join('');
    // A key in the path has no name, so its form is the only sign
    if (SECRET_VALUES.some((pattern) => pattern.test(decoded(hostAndPath)))) {
      return this.replace(server, place, variable, text);
    }
    const query = rest
      .split(/([?&#;])/)
      .map((part) => {
        const [key = '', ...values] = part.split('=');
        const value = values.join('=');
        const name = decoded(key);
        if (!isSecret(name, value) && !isSecret('', decoded(value))) return part;
        const taken = this.replace(server, `${place} (${name})`, `${variable}_${name}`, value);
        return `${key}=${taken}`;
      })
      .join('');
    const head = text.slice(0, start);
    const cleaned = head + this.withoutPassword(server, place, variable, head, user) + query;
    return cleaned === text ? undefined : cleaned;
  }

  private withoutPassword(
    server: string,
    place: string,
    variable: string,
    scheme: string,
    user: string
  ): string {
    const [name = '', ...password] = user.replace(/@$/, '').split(':');
    const secret = password.join(':');
    // A name alone is a token on the web and only a user name for a database
    const isToken = (secret === '' && /^https?:/i.test(scheme)) || name.length >= 20;
    const [first, last] = [
      (isToken || isSecret('', name)) && name !== '' && !isReferenceValue(name)
        ? this.replace(server, `${place} (user)`, `${variable}_user`, name)
        : name,
      secret === '' || isReferenceValue(secret)
        ? secret
        : this.replace(server, `${place} (password)`, `${variable}_password`, secret),
    ];
    if (user === '') return '';
    return password.length > 0 ? `${first}:${last}@` : `${first}@`;
  }

  private replace(server: string, place: string, wanted: string, text: string): string {
    const scheme = SCHEME.exec(text)?.[0] ?? '';
    const secret = text.slice(scheme.length);
    const variable = this.freeName(server, variableName(wanted), secret);
    this.values.set(variable, secret);
    const part = scheme ? `the part after "${scheme.trim()}"` : 'it';
    this.notes.push(
      `MCP server "${server}": the literal value of ${place} was not copied. ` +
        `Set the variable ${variable} to ${part}.`
    );
    return `${scheme}\${${variable}}`;
  }

  /** Two servers can have different keys with one name, and a reference has a value already. */
  private freeName(server: string, wanted: string, secret: string): string {
    const isFree = (name: string): boolean =>
      !this.reserved.has(name) && (this.values.get(name) ?? secret) === secret;
    if (isFree(wanted)) return wanted;
    const own = variableName(`${server}_${wanted}`);
    let count = 1;
    const numbered = (): string => (count === 1 ? own : `${own}_${count}`);
    while (!isFree(numbered())) count++;
    return numbered();
  }
}

/** The part of a URL up to the `@` before the host, also when a password has a `/`. */
function userInfo(text: string): string {
  const authority = text.split(/[/?#]/, 1).join('');
  const end = authority.lastIndexOf('@');
  if (end >= 0) return text.slice(0, end + 1);
  // `host:80/@scope` has a port before the slash, `user:pa/ss@host` a password
  const isPort = /^[^:]*(?::\d*)?$/.test(authority);
  return isPort ? '' : text.slice(0, text.lastIndexOf('@') + 1);
}

interface LinePart {
  text: string;
  /** What is between this part and the one before */
  separator: string;
  /** Whether the shell fills in the part, so it is no literal */
  isFilled: boolean;
}

/** The parts of a shell line. A shell fills in nothing right after a single quote. */
function partsOf(line: string, separators: RegExp): LinePart[] {
  const parts: LinePart[] = [];
  let quote = '';
  let separator = '';
  for (const [index, text] of line.split(separators).entries()) {
    if (index % 2 === 0) {
      const isLiteral = quote === "'" && separator.includes("'");
      const isFilled = !isLiteral && (SHELL_VALUE.test(text) || SHELL_COMMAND.test(text));
      parts.push({ text, separator, isFilled });
      continue;
    }
    separator = text;
    quote = quoteAfter(text, quote);
  }
  return parts;
}

/** The quote which is open after the text, or nothing. */
function quoteAfter(text: string, before: string): string {
  let quote = before;
  for (const char of text.replaceAll(/[^"']/g, '')) {
    if (quote === '') quote = char;
    else if (quote === char) quote = '';
  }
  return quote;
}

/** Whether a shell line has a literal secret. A reference such as `$TOKEN` is none. */
function hasSecretInLine(line: string): boolean {
  const words = partsOf(line, /([\s"']+)/).filter(
    ({ text }) => text !== '' && !/^(?:bearer|basic)$/i.test(text)
  );
  const isSecretWord = ({ text, isFilled }: LinePart, index: number): boolean => {
    const before = words[index - 1]?.text ?? '';
    const isNamed = !isFilled && FLAG.test(before) && !FLAG.test(text);
    return isSecret(isNamed ? before : '', text) || hasSecretInUrl(text);
  };
  return hasSecretPair(line) || words.some(isSecretWord);
}

/** `name=value` or `name: value` anywhere in a text, also in JSON. */
function hasSecretPair(line: string): boolean {
  const parts = partsOf(line, /([\s"';,&=:]+)/);
  return parts.some(({ text, separator }, index) => {
    if (!/[=:]/.test(separator) || /[;,&]/.test(separator)) return false;
    const value = /^(?:bearer|basic|token)$/i.test(text) ? parts[index + 1] : parts[index];
    if (!value || value.isFilled || isImageTag(separator, value.text)) return false;
    return isSecret(parts[index - 1]?.text ?? '', value.text);
  });
}

/** Uses the code for a URL and drops what it notes. */
function hasSecretInUrl(word: string): boolean {
  const end = word.indexOf('://');
  if (end < 0) return false;
  const before = word.slice(0, end);
  const url = word.slice(Math.max(before.lastIndexOf('='), before.lastIndexOf(':')) + 1);
  return new SecretVariables([]).url('', url) !== url;
}
