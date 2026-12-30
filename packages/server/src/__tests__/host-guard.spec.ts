import { describe, expect, it } from 'vitest';
import { isAllowedHost, isLoopbackHost, parseHostHeader } from '../host-guard.js';

describe('parseHostHeader', () => {
  it.each([
    ['localhost', 'localhost'],
    ['localhost:3000', 'localhost'],
    ['LOCALHOST.', 'localhost'],
    ['LocalHost.:3000', 'localhost'],
    ['127.0.0.1:65535', '127.0.0.1'],
    ['my_service:3000', 'my_service'],
    ['[::1]', '::1'],
    ['[::1]:3000', '::1'],
    ['[FE80::1]:3000', 'fe80::1'],
  ])('reads the hostname from %s', (header, expected) => {
    expect(parseHostHeader(header)).toBe(expected);
  });

  it.each([
    undefined,
    '',
    '.',
    ':3000',
    'localhost:',
    'localhost:abc',
    'localhost:70000',
    'localhost:3000:3000',
    'user@localhost',
    'localhost/path',
    'localhost,evil.example',
    'localhost evil.example',
    '::1',
    '[::1',
    '[::1]3000',
    '[localhost]',
    '[127.0.0.1]:3000',
  ])('rejects the malformed value %j', (header) => {
    expect(parseHostHeader(header)).toBeUndefined();
  });
});

describe('isLoopbackHost', () => {
  it.each([
    'localhost',
    'LOCALHOST',
    'localhost.',
    'app.localhost',
    '127.0.0.1',
    '127.1.2.3',
    '::1',
    '0:0:0:0:0:0:0:1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '127.1',
    '127.0.1',
  ])('treats %s as loopback', (host) => {
    expect(isLoopbackHost(host)).toBe(true);
  });

  it.each([
    '',
    '0.0.0.0',
    '::',
    '192.168.1.5',
    '::ffff:192.168.1.5',
    '127.0.0.1.evil.example',
    'localhost.evil.example',
    'evillocalhost',
    'evil.example',
    '127',
    '128.1',
    '127.1.evil.example',
  ])('does not treat %j as loopback', (host) => {
    expect(isLoopbackHost(host)).toBe(false);
  });
});

describe('isAllowedHost', () => {
  it.each([
    ['localhost:3000', '127.0.0.1'],
    ['127.0.0.1:3000', '127.0.0.1'],
    ['[::1]:3000', '::1'],
    ['localhost:3000', '192.168.1.5'],
    ['192.168.1.5:3000', '192.168.1.5'],
    ['MyBox.lan.:3000', 'mybox.LAN'],
    ['mybox.lan.:3000', 'mybox.lan.'],
    ['mybox.lan:3000', 'mybox.lan.'],
    ['[fd00::5]:3000', 'fd00:0:0:0:0:0:0:5'],
    ['192.168.1.5:3000', '0.0.0.0'],
    ['[fd00::5]:3000', '0.0.0.0'],
    ['192.168.1.5:3000', '::'],
    ['localhost:3000', '0:0:0:0:0:0:0:0'],
    ['10.0.0.7', '0:0:0:0:0:0:0:0'],
    ['192.168.1.5:3000', '0'],
    ['192.168.1.5:3000', 'mybox.lan'],
    ['192.168.1.6:3000', '192.168.1.5'],
    ['[fd00::6]:3000', 'fd00::5'],
    ['192.0.2.2:3000', '::ffff:192.0.2.2'],
  ])('allows %s when bound to %s', (header, configured) => {
    expect(isAllowedHost(header, configured)).toBe(true);
  });

  it.each([
    ['evil.example', '127.0.0.1'],
    ['evil.example:3000', '0.0.0.0'],
    ['evil.example:3000', '::'],
    ['127.0.0.1.evil.example', '127.0.0.1'],
    ['localhost.evil.example', '0.0.0.0'],
    ['192.168.1.5:3000', '127.0.0.1'],
    ['192.168.1.5:3000', 'localhost'],
    ['192.168.1.5:3000', '::1'],
    ['192.168.1.5:3000', '127.1'],
    ['192.168.1.5:3000', 'localhost.'],
    ['evil.example:3000', 'mybox.lan.'],
    ['evil.example', 'mybox.lan'],
    ['user@localhost', '0.0.0.0'],
    ['', '0.0.0.0'],
    [undefined, '0.0.0.0'],
  ])('refuses %j when bound to %s', (header, configured) => {
    expect(isAllowedHost(header, configured)).toBe(false);
  });
});
