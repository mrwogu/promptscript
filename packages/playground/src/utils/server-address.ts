/** A host name, an IPv4 address or an IPv6 address in brackets, with an optional port. */
const ADDRESS = /^(?:[a-z\d][\w.-]*|\[[\da-f:.]+\])(?::\d{1,5})?$/i;

/**
 * The address of a `prs serve` as the browser reads it, null when the text is anything else.
 * It comes from a link, so a path, a query or a user name must not get into a request.
 */
export function parseServerAddress(text: string): string | null {
  const address = text.trim();
  if (!ADDRESS.test(address)) return null;
  try {
    return new URL(`http://${address}`).host;
  } catch {
    return null;
  }
}

/** Where the requests for a server go. Throws when the text is no server address. */
export function serverBaseUrl(text: string): string {
  const host = parseServerAddress(text);
  if (host === null || !ADDRESS.test(host)) throw new TypeError('Not a server address');
  return `${host.endsWith(':443') ? 'https' : 'http'}://${host}`;
}
