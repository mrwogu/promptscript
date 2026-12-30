import { BlockList, isIP } from 'node:net';
import type { FastifyReply, FastifyRequest, onRequestHookHandler } from 'fastify';

const HOST_HEADER = /^(?:\[([0-9a-f:.]+)\]|([\w.-]+))(?::(\d{1,5}))?$/i;

// The short forms of 127.0.0.0/8, such as 127.1, which isIP does not accept.
const SHORT_LOOPBACK = /^127(?:\.\d{1,3}){1,2}$/;
const MAX_LOGGED_HOSTS = 20;
const MAX_LOGGED_HOST_LENGTH = 100;

// BlockList compares addresses, not spellings, and matches IPv4-mapped IPv6
// addresses against the IPv4 rules.
const LOOPBACK = new BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

// The trailing dot of a fully qualified name does not change the host.
function normalizeHost(host: string): string {
  return host.replace(/\.$/, '').toLowerCase();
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
  return normalizeHost(name ?? '') || undefined;
}

/**
 * Check whether a hostname or IP address reaches only this machine.
 */
export function isLoopbackHost(host: string): boolean {
  const name = normalizeHost(host);
  if (name === 'localhost' || name.endsWith('.localhost') || SHORT_LOOPBACK.test(name)) return true;
  const family = isIP(name);
  return family !== 0 && LOOPBACK.check(name, family === 4 ? 'ipv4' : 'ipv6');
}

/**
 * Check the Host header against DNS rebinding. An attack needs a DNS name, so
 * a server bound to a non-loopback host also accepts any IP address.
 */
export function isAllowedHost(header: string | undefined, configuredHost: string): boolean {
  const host = parseHostHeader(header);
  if (host === undefined) return false;
  if (isLoopbackHost(host) || host === normalizeHost(configuredHost)) return true;
  return isIP(host) !== 0 && !isLoopbackHost(configuredHost);
}

// The name comes from the client, so it is cut, escaped and counted.
function createRefusalLog(): (header: string | undefined) => void {
  const logged = new Set<string>();
  return (header) => {
    if (logged.size > MAX_LOGGED_HOSTS) return;
    const name = (parseHostHeader(header) ?? header ?? '').slice(0, MAX_LOGGED_HOST_LENGTH);
    if (logged.has(name)) return;
    logged.add(name);
    if (logged.size > MAX_LOGGED_HOSTS) {
      console.warn('prs serve: more Host names were refused. They are not logged.');
      return;
    }
    const escaped = JSON.stringify(name).replaceAll(
      /[^ -~]/g,
      (char) => `<${char.codePointAt(0)?.toString(16)}>`
    );
    console.warn(
      `prs serve: refused a request for Host ${escaped}. ` +
        'See the Host header rules of prs serve in the CLI reference.'
    );
  };
}

/**
 * Close the socket of an upgrade request once its reply is sent. Nothing else
 * closes it, and close() of the server waits for it.
 */
export function closeRefusedUpgrade(request: FastifyRequest, reply: FastifyReply): void {
  if (request.headers.upgrade === undefined) return;
  const { socket } = request.raw;
  reply.header('connection', 'close');
  reply.raw.once('finish', () => socket.end(() => socket.destroy()));
}

/**
 * Create the onRequest hook that answers 403 to a Host that is not allowed and
 * logs each refused name once.
 */
export function createHostGuard(configuredHost: string): onRequestHookHandler {
  const logRefusal = createRefusalLog();
  return (request, reply, done) => {
    if (isAllowedHost(request.headers.host, configuredHost)) {
      done();
      return;
    }
    logRefusal(request.headers.host);
    closeRefusedUpgrade(request, reply);
    reply.status(403).send({
      error: 'Host not allowed. See the Host header rules of prs serve in the CLI reference.',
    });
  };
}
