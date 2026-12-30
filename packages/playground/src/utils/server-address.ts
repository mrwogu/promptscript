import { hasFlag, setFlag } from './flags';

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

/** Whether the server runs on the computer of the user. */
export function isLocalServer(host: string): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(host.replace(/:\d+$/, ''));
}

/** Names the computer of a server. A server here is the same one under each name and port. */
export function computerOf(host: string): string {
  return isLocalServer(host) ? 'localhost' : host;
}

const allowedKey = (host: string): string => `prs-server-allowed:${host}`;

/** Remember in this tab that the user connected to the server, so a reload does not ask. */
export function allowServer(host: string): void {
  if (!isLocalServer(host)) setFlag('sessionStorage', allowedKey(host));
}

/** Ask before a link connects to another computer. */
export function mayFollowLink(address: string): boolean {
  const host = parseServerAddress(address);
  // The connection itself says when the text is no address
  if (host === null || isLocalServer(host)) return true;
  if (hasFlag('sessionStorage', allowedKey(host))) return true;
  return window.confirm(
    `This link connects to another computer: ${host}\n\n` +
      'This page will show the files of this server, and what you save goes there. Connect?'
  );
}
