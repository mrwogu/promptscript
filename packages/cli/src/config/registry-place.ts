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
// Without a user, one letter before the colon is a Windows drive.
const SCP_FORM = /^(?:[^@/:\\\s]+@([\w.-]+)|([\w.-]{2,})):(?!:|\/\/)/;

/** `protocol://host:port` of a registry URL, or `undefined` when it has no clear host. */
export function registryPlace(url: string): string | undefined {
  const parts = URL_AUTHORITY.exec(url);
  if (!parts) {
    const scp = SCP_FORM.exec(url);
    const host = scp?.[1] ?? scp?.[2];
    return host ? `ssh://${host.toLowerCase()}:22` : undefined;
  }
  const protocol = parts[1]!.toLowerCase();
  const authority = HOST_AND_PORT.exec(parts[2]!);
  if (!authority) return undefined;
  const port = authority[2]?.replace(/^0+(?=\d)/, '') ?? DEFAULT_PORTS[protocol] ?? '';
  return `${protocol}://${authority[1]!.toLowerCase()}:${port}`;
}

const HAS_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;

/**
 * The places a registry URL can be asked at, or `undefined` when one is not clear.
 * Git reads `host:path` as SSH, while some commands put `https://` before it.
 */
export function registryPlaces(url: string): string[] | undefined {
  const authority = url.replace(HAS_SCHEME, '').split('/')[0]!;
  // A local path has no host, and parsers do not agree on where a host with one of these ends
  if (/(?:^(?:[.~]|$))|[?#\\\s]/.test(authority)) return undefined;
  const places: (string | undefined)[] = [];
  if (HAS_SCHEME.test(url)) {
    places.push(registryPlace(url));
  } else if (authority.includes(':')) {
    if (authority.slice(authority.indexOf(':')).includes('@')) return undefined;
    places.push(registryPlace(url));
    if (/:\d+$/.test(authority)) places.push(registryPlace(`https://${url}`));
  } else {
    places.push(registryPlace(`https://${url}`));
  }
  const known = places.filter((place) => place !== undefined);
  return known.length === places.length ? known : undefined;
}
