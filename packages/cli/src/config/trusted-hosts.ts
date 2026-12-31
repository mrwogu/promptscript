import { ErrorCode, PSError } from '@promptscript/core';
import type { PromptScriptConfig, UserConfig } from '@promptscript/core';
import { variableAt, type ConfigVariables } from './config-variables.js';
import { lockRepositoryUrl } from '@promptscript/resolver';
import { registryPlace, registryPlaces } from './registry-place.js';

/**
 * Hosts which get a value of the environment without an entry in the user config.
 */
const PUBLIC_PLACES = [
  ...['github.com', 'gitlab.com', 'bitbucket.org', 'dev.azure.com'].map(
    (host) => `https://${host}`
  ),
  ...['github.com', 'gitlab.com', 'bitbucket.org', 'ssh.dev.azure.com'].map(
    (host) => `ssh://${host}`
  ),
];

export const TRUSTED_HOSTS_VARIABLE = 'PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS';

export interface TrustedHostSources {
  userConfig: UserConfig;
  envOverrides: Partial<PromptScriptConfig>;
  cliFlags?: Partial<PromptScriptConfig>;
}

/** A path on this machine. With one more slash, also an encoded one, it can be a network share. */
const LOCAL_URL = /^file:\/\/\/(?![/\\])(?!.*%(?:2f|5c))/i;
const LOCAL_PATH = /^(?:[/~.]|[a-z]:[/\\])/i;

/** The place of an entry in a list of trusted hosts. One without a protocol means https. */
function listedPlace(entry: string): string | undefined {
  return registryPlace(/^[\w.-]+(?::\d+)?(?:\/|$)/.test(entry) ? `https://${entry}` : entry);
}

function registryUrls(registry: PromptScriptConfig['registry']): unknown[] {
  return [registry?.git?.url, registry?.git?.fallbackUrl, registry?.url];
}

/**
 * The places set outside of the project: public hosts, user and system config, environment, flags.
 * Holds their URLs too, since one without a clear host has no place.
 */
function trustedPlaces({ userConfig, envOverrides, cliFlags }: TrustedHostSources): Set<unknown> {
  const isText = (value: unknown): value is string => typeof value === 'string';
  const listed: unknown = userConfig.trustedRegistryHosts;
  const entries: unknown[] = [
    ...PUBLIC_PLACES,
    ...(Array.isArray(listed) ? listed : []),
    ...(process.env[TRUSTED_HOSTS_VARIABLE] ?? '').split(/[\s,]+/),
  ];
  const urls = [
    ...registryUrls(userConfig.registry),
    ...Object.values(userConfig.registries ?? {}).flatMap((entry) =>
      typeof entry === 'string' ? [entry] : [entry?.url, entry?.fallbackUrl]
    ),
    ...registryUrls(envOverrides.registry),
    ...registryUrls(cliFlags?.registry),
  ];
  const places = new Set<unknown>([
    ...entries.filter(isText).map(listedPlace),
    ...urls.filter(isText).flatMap((url) => [url, ...(registryPlaces(url) ?? [])]),
  ]);
  places.delete(undefined);
  return places;
}

/** A config value and where it is in the config. */
interface Field {
  path: string[];
  value: unknown;
}

function fieldsAt(section: unknown, path: string[], keys: string[]): Record<string, Field> {
  const values = (section ?? {}) as Record<string, unknown>;
  return Object.fromEntries(keys.map((key) => [key, { path: [...path, key], value: values[key] }]));
}

/** Values which are sent together to every one of the URLs. */
interface HostUse {
  urls: Field[];
  sent: Field[];
  /** The field that names the variable with the token */
  tokenVariable?: Field;
  /** A token written out in the user or system config, with no URL there to tie it to a host */
  looseToken?: string;
}

/** `prs lock` also asks the fallback of an alias for the same repository. */
function aliasFallbacks(config: PromptScriptConfig, repository: unknown): Field[] {
  const same = (url: unknown): boolean =>
    lockRepositoryUrl(String(url)) === lockRepositoryUrl(String(repository));
  return aliasUses(config.registries)
    .filter(({ urls }) => same(urls[0]?.value))
    .flatMap(({ urls }) => urls.slice(1));
}

function registryUses(config: PromptScriptConfig, userConfig: UserConfig): HostUse[] {
  const { git, url, auth } = config.registry ?? {};
  const inherit = { path: ['inherit'], value: config.inherit };
  const uses: HostUse[] = [];
  if (git) {
    const path = ['registry', 'git'];
    const fields = fieldsAt(git, path, ['url', 'fallbackUrl', 'ref', 'path']);
    // Not sshKeyPath: the path of the key stays on this machine
    const login = fieldsAt(git.auth, [...path, 'auth'], ['token', 'tokenEnvVar']);
    uses.push({
      urls: [fields['url']!, fields['fallbackUrl']!, ...aliasFallbacks(config, git.url)],
      sent: [...Object.values(fields), inherit],
    });
    if (git.auth?.type !== 'ssh') {
      const own = userConfig.registry?.git;
      // The merge keeps the object, so a token of the project is another one
      const isLoose = !own?.url && git.auth === own?.auth && Boolean(git.auth?.token);
      uses.push({
        urls: [fields['url']!],
        sent: [login['token']!],
        tokenVariable: login['tokenEnvVar'],
        ...(isLoose ? { looseToken: 'registry.git.auth.token' } : {}),
      });
    }
  }
  if (url !== undefined) {
    const login = fieldsAt(auth, ['registry', 'auth'], ['token', 'tokenEnvVar']);
    const field = { path: ['registry', 'url'], value: url };
    uses.push({
      urls: [field],
      sent: [field, inherit, login['token']!],
      tokenVariable: login['tokenEnvVar'],
    });
  }
  return uses;
}

function aliasUses(registries: PromptScriptConfig['registries']): HostUse[] {
  return Object.entries(registries ?? {}).map(([alias, entry]) => {
    const path = ['registries', alias];
    if (typeof entry !== 'object') {
      const url = { path, value: entry };
      return { urls: [url], sent: [url] };
    }
    const fields = fieldsAt(entry, path, ['url', 'fallbackUrl', 'root']);
    return { urls: [fields['url']!, fields['fallbackUrl']!], sent: Object.values(fields) };
  });
}

function invalidConfig(message: string, file: string): PSError {
  return new PSError(message, ErrorCode.INVALID_VALUE, { location: { file, line: 1, column: 1 } });
}

/** The name of an alias can hold a value of the environment, so it is not printed. */
function nameOf({ path }: Field): string {
  const [section, , ...rest] = path;
  return `"${(section === 'registries' ? [section, '<alias>', ...rest] : path).join('.')}"`;
}

/** The host to print, or `undefined` when it is not clear or comes from a variable. */
function printablePlace(
  url: Field,
  place: string | undefined,
  variables: ConfigVariables
): string | undefined {
  if (place === undefined) return undefined;
  const literalStart = variableAt(variables, url.path)?.source.split('${')[0];
  if (literalStart !== undefined && !registryPlaces(literalStart)?.includes(place)) {
    return undefined;
  }
  return withoutDefaultPort(place);
}

function withoutDefaultPort(place: string): string {
  return place.replace(/^(https:.*):443$|^(ssh:.*):22$|^(http:.*):80$|^(git:.*):9418$/, '$1$2$3$4');
}

/** How to write an entry for a place without its host. Only a known protocol and a port are printed. */
function entryForm(place: string | undefined): string {
  const known = withoutDefaultPort(place ?? '');
  const protocol = /^(?:ssh|http|git)(?=:)/.exec(known)?.[0] ?? 'https';
  const port = /:\d+$/.exec(known)?.[0] ?? '';
  return `its address as ${protocol}://<host>${port}`;
}

function untrustedHostError(
  url: Field,
  place: string | undefined,
  names: string[],
  variables: ConfigVariables,
  file: string
): PSError {
  const host = printablePlace(url, place, variables);
  const target = host ?? `the host of ${nameOf(url)}`;
  const fix = LOCAL_PATH.test(String(url.value))
    ? 'If it is a repository on this machine, write it as a file:/// URL.'
    : `If you trust it, add ${host ?? entryForm(place)} to trustedRegistryHosts in ` +
      `~/.promptscript/config.yaml or to the ${TRUSTED_HOSTS_VARIABLE} environment variable.`;
  return invalidConfig(
    `The project config would send the value of ${[...new Set(names)].join(', ')} to ${target}, ` +
      `which is not a trusted registry host. ${fix}`,
    file
  );
}

/**
 * Only a text, or a number or boolean which is one when it is sent. YAML can also give a list, a
 * map or a symbol, and the check of the host does not read these.
 */
function assertTexts({ urls, sent, tokenVariable }: HostUse, file: string): void {
  const wrong = [...urls, ...sent, ...(tokenVariable ? [tokenVariable] : [])].find(
    ({ value }) => value !== undefined && value !== null && textOf(value) === undefined
  );
  if (wrong) throw invalidConfig(`${nameOf(wrong)} must be a text.`, file);
}

/** The text which is sent for a value of the config, none for an empty value. */
function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined;
}

/** What a use sends and may not leave the trusted places, by the name to print. */
function sentNames(
  { sent, tokenVariable, looseToken }: HostUse,
  variables: ConfigVariables
): string[] {
  const names = sent
    .filter(({ value }) => value !== undefined && value !== null)
    .flatMap(({ path }) => variableAt(variables, path)?.names ?? []);
  const token = textOf(tokenVariable?.value);
  if (token && process.env[token]) names.push(token);
  if (looseToken) names.push(looseToken);
  return names;
}

/**
 * Refuse a project config that sends a value of the environment, or a token of the
 * user or system config which has no URL there, to a host which was not trusted
 * outside of the project.
 *
 * @param merged - The effective config, its registry is the one that is asked
 * @param projectConfig - The project config, for its own aliases
 * @param variables - Which values of the project config hold variables
 * @throws PSError which names the variables and the host, never a value
 */
export function assertTrustedHosts(
  merged: PromptScriptConfig,
  projectConfig: PromptScriptConfig,
  variables: ConfigVariables,
  sources: TrustedHostSources,
  file: string
): void {
  const trusted = trustedPlaces(sources);
  const uses = [
    ...registryUses(merged, sources.userConfig),
    ...aliasUses(projectConfig.registries),
  ];
  for (const use of uses) {
    const { urls } = use;
    assertTexts(use, file);
    const names = sentNames(use, variables);
    if (names.length === 0) continue;

    for (const url of urls) {
      const text = textOf(url.value);
      if (text === undefined || LOCAL_URL.test(text) || trusted.has(text)) {
        continue;
      }
      const places = registryPlaces(text) ?? [undefined];
      const untrusted = places.findIndex((place) => !trusted.has(place));
      if (untrusted !== -1) {
        throw untrustedHostError(url, places[untrusted], names, variables, file);
      }
    }
  }
}
