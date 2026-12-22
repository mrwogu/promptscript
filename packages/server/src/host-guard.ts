import { BlockList, isIP } from 'node:net';
import type { onRequestAsyncHookHandler } from 'fastify';

const HOST_HEADER = /^(?:\[([0-9a-f:.]+)\]|([\w.-]+))(?::(\d{1,5}))?$/i;

// BlockList compares addresses, not spellings, and matches IPv4-mapped IPv6
// addresses against the IPv4 rules.
const LOOPBACK = new BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

const WILDCARD = new BlockList();
WILDCARD.addAddress('0.0.0.0', 'ipv4');
WILDCARD.addAddress('::', 'ipv6');

function inList(list: BlockList, host: string): boolean {
  const family = isIP(host);
  return family !== 0 && list.check(host, family === 4 ? 'ipv4' : 'ipv6');
}

function isSameHost(host: string, other: string): boolean {
  if (host.toLowerCase() === other.toLowerCase()) return true;
  if (isIP(host) !== 6 || isIP(other) !== 6) return false;
  const list = new BlockList();
  list.addAddress(other, 'ipv6');
  return list.check(host, 'ipv6');
}

/**
 * Get the hostname of a Host header: lower case, without the port, the
 * trailing dot and the IPv6 brackets. Undefined when the value is malformed.
 */
export function parseHostHeader(value: string | undefined): string | undefined {
  const match = HOST_HEADER.exec(value ?? '');
  if (!match) return undefined;
  const [, ipv6, name, port] = match;
  if (port !== undefined && Number(port) > 65_535) return undefined;
  if (ipv6 !== undefined) return isIP(ipv6) === 6 ? ipv6.toLowerCase() : undefined;
  return name?.replace(/\.$/, '').toLowerCase() || undefined;
}

/**
 * Check whether a hostname or IP address reaches only this machine.
 */
export function isLoopbackHost(host: string): boolean {
  const name = host.toLowerCase();
  return name === 'localhost' || name.endsWith('.localhost') || inList(LOOPBACK, name);
}

/**
 * Check the Host header against DNS rebinding. An attack needs a DNS name, so
 * a server bound to all interfaces also accepts any IP address.
 */
export function isAllowedHost(header: string | undefined, configuredHost: string): boolean {
  const host = parseHostHeader(header);
  if (host === undefined) return false;
  if (isLoopbackHost(host) || isSameHost(host, configuredHost)) return true;
  return isIP(host) !== 0 && inList(WILDCARD, configuredHost);
}

/**
 * Create the onRequest hook that answers 403 to a Host that is not allowed.
 */
export function createHostGuard(configuredHost: string): onRequestAsyncHookHandler {
  return async (request, reply) => {
    if (isAllowedHost(request.headers.host, configuredHost)) return;
    // Nothing else closes a refused upgrade socket, and close() waits for it.
    if (request.headers.upgrade !== undefined) {
      const { socket } = request.raw;
      reply.header('connection', 'close');
      reply.raw.once('finish', () => socket.end(() => socket.destroy()));
    }
    return reply.status(403).send({ error: 'Host not allowed' });
  };
}
