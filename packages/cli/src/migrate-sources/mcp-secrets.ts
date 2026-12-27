import { isReferenceValue } from '@promptscript/core';

const SECRET_NAMES = [
  /token|secret|passw|passphrase|credential|cookie|session|signature|dsn/i,
  /(?:api|access|private|secret)[_-]?key|auth(?!or(?!iz))/i,
  /(?:^|[_.-])(?:pat|key|pwd|pass|jwt|sid|sig)(?:$|[_.-])/i,
];
/** Settings such as MAX_TOKENS, which hold a number and no secret */
const COUNT_NAME = /tokens|max|limit|count|timeout|ttl|port|size|expir/i;
/** Forms which the services give their own keys */
const SECRET_VALUES = [
  /\b(?:gh[a-z]_|github_pat_|glpat-|npm_|sk-|xox[a-z]-|pk_live_|sk_live_)[\w-]{10,}/,
  /\b(?:AKIA|ASIA|AIza)[\w-]{12,}/,
  /\beyJ[\w-]{10,}/,
];
const SCHEME = /^(?:bearer|basic|token) +/i;
const FLAG = /^--?[a-z][\w-]*$/i;
/** `--name=value`, `NAME=value` and `Name: value` */
const PAIR = /^(-{0,2}[a-z_][\w.-]*)(=|: ?)(.*)$/is;

function isSecretName(name: string): boolean {
  return SECRET_NAMES.some((pattern) => pattern.test(name));
}

function isSecret(name: string, value: string): boolean {
  if (value === '' || isReferenceValue(value.replace(SCHEME, ''))) return false;
  if (SECRET_VALUES.some((pattern) => pattern.test(value))) return true;
  if (/^(?:true|false)$/i.test(value)) return false;
  if (/^\d+$/.test(value) && COUNT_NAME.test(name)) return false;
  return isSecretName(name);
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

  constructor(private readonly notes: string[]) {}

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
      const name = isValue ? flag : '';
      const place = isValue ? `argument "${flag}"` : `argument ${index}`;
      return this.argument(server, place, name, part, index);
    });
  }

  url(server: string, url: string): string {
    return this.value(server, 'url', '', `${server}_url`, url);
  }

  private argument(
    server: string,
    place: string,
    flag: string,
    text: string,
    index: number
  ): string {
    if (flag !== '' && isSecret(flag, text)) {
      return this.value(server, place, flag, `${server}_${flag}`, text);
    }
    const [, name = '', separator = '', value = ''] = PAIR.exec(text) ?? [];
    // A quoted value in a shell line can have spaces, so there the whole line is replaced
    const isLine = separator === '=' && /\s/.test(value);
    if (isSecretName(name) && !isLine) {
      const variable = `${server}_${name}`;
      const own = `argument "${name}"`;
      return `${name}${separator}${this.value(server, own, name, variable, value)}`;
    }
    const variable = `${server}_arg_${index}`;
    if (/\s/.test(text) && hasSecretInLine(text)) {
      return this.replace(server, place, variable, text);
    }
    return this.value(server, place, '', variable, text);
  }

  /** One value, of which only the secret part is replaced when it is a URL. */
  private value(
    server: string,
    place: string,
    name: string,
    variable: string,
    text: string
  ): string {
    const cleaned = this.withoutUrlSecrets(server, place, variable, text);
    if (cleaned !== undefined) return cleaned;
    return isSecret(name, text) ? this.replace(server, place, variable, text) : text;
  }

  /** The URL with variables for its secrets, or nothing when it is no URL with a secret. */
  private withoutUrlSecrets(
    server: string,
    place: string,
    variable: string,
    text: string
  ): string | undefined {
    if (!/^[a-z][\w+.-]*:\/\/\S+$/i.test(text)) return undefined;
    const start = text.indexOf('://') + 3;
    const user = userInfo(text.slice(start));
    const rest = text.slice(start + user.length);
    const hostAndPath = rest.split(/[?#]/, 1).join('');
    // A key in the path has no name, so its form is the only sign
    if (SECRET_VALUES.some((pattern) => pattern.test(hostAndPath))) {
      return this.replace(server, place, variable, text);
    }
    const query = rest
      .split(/([?&#;])/)
      .map((part) => {
        const [key = '', ...values] = part.split('=');
        const value = values.join('=');
        if (!isSecret(key, value)) return part;
        const taken = this.replace(server, `${place} (${key})`, `${variable}_${key}`, value);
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

  /** Two servers can have different keys with one name. */
  private freeName(server: string, wanted: string, secret: string): string {
    const isFree = (name: string): boolean => (this.values.get(name) ?? secret) === secret;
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

function hasSecretInLine(line: string): boolean {
  const words = line
    .split(/[\s"']+/)
    .filter((word) => word !== '' && !/^(?:bearer|basic)$/i.test(word));
  return words.some((word, index) => {
    const before = words[index - 1] ?? '';
    // `NAME="value"` is split at the quote
    const isNamed = /[:=]$/.test(before) || (FLAG.test(before) && !FLAG.test(word));
    const name = isNamed ? before.replace(/[:=]$/, '') : '';
    return isSecret(name, word) || hasSecretPair(word) || hasSecretInUrl(word);
  });
}

function hasSecretPair(word: string): boolean {
  const [, name = '', , value = ''] = PAIR.exec(word) ?? [];
  return isSecret(name, value);
}

/** Uses the code for a URL and drops what it notes. */
function hasSecretInUrl(word: string): boolean {
  return new SecretVariables([]).url('', word) !== word;
}
