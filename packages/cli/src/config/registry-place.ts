/**
 * The place a registry URL points to: protocol, host and port. Registry
 * credentials set for one place are not used for another.
 */

const DEFAULT_PORTS: Readonly<Record<string, string>> = {
  http: '80',
  https: '443',
  ssh: '22',
  git: '9418',
};

// Strict on purpose. A backslash, a second "@" or an escaped host can be read
// differently by Git, so such a URL has no known place.
const URL_AUTHORITY = /^([a-z][a-z\d+.-]*):\/\/([^/?#]*)/i;
const HOST_AND_PORT = /^(?:[^@\\\s]*@)?([\w.-]+|\[[\da-f:]+\])(?::(\d+))?$/i;
const SCP_FORM = /^(?:[^@/:\\\s]+@)?([\w.-]{2,}):(?!:|\/\/)/;

/** `protocol://host:port` of a registry URL, or `undefined` when it has no clear host. */
export function registryPlace(url: string): string | undefined {
  const parts = URL_AUTHORITY.exec(url);
  if (!parts) {
    const host = SCP_FORM.exec(url)?.[1];
    return host ? `ssh://${host.toLowerCase()}:22` : undefined;
  }
  const protocol = parts[1]!.toLowerCase();
  const authority = HOST_AND_PORT.exec(parts[2]!);
  if (!authority) return undefined;
  const port = authority[2] ?? DEFAULT_PORTS[protocol] ?? '';
  return `${protocol}://${authority[1]!.toLowerCase()}:${port}`;
}
