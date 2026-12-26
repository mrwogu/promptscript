import { describe, it, expect } from 'vitest';
import { parseServerAddress, serverBaseUrl } from '../server-address';

describe('server address', () => {
  it.each([
    ['localhost:3000', 'localhost:3000', 'http://localhost:3000'],
    ['127.0.0.1:3000', '127.0.0.1:3000', 'http://127.0.0.1:3000'],
    ['[::1]:3000', '[::1]:3000', 'http://[::1]:3000'],
    ['example.org:443', 'example.org:443', 'https://example.org:443'],
    ['example.org', 'example.org', 'http://example.org'],
    ['example.org:80', 'example.org', 'http://example.org'],
    ['my_host-1:8080', 'my_host-1:8080', 'http://my_host-1:8080'],
    ['[0:0:0:0:0:0:0:1]', '[::1]', 'http://[::1]'],
    [' Example.ORG:3000 ', 'example.org:3000', 'http://example.org:3000'],
  ])('reads "%s"', (text, host, baseUrl) => {
    expect(parseServerAddress(text)).toBe(host);
    expect(serverBaseUrl(text)).toBe(baseUrl);
  });

  it.each([
    '',
    ' ',
    'host/path?x=',
    'host/',
    'host?x=1',
    'host#x',
    'user@host',
    'user:secret@host:3000',
    'http://localhost:3000',
    'javascript:alert(1)',
    'host:99999',
    'host:',
    'host:port',
    '::1',
    '[::1',
    '[::1]x',
    '[1.2.3]',
    '1.2.3.999',
    '.host',
    'ho st',
    'host\\path',
    'host%2fpath',
    'host\n.example',
    'h\u00f6st',
  ])('refuses "%s"', (text) => {
    expect(parseServerAddress(text)).toBeNull();
    expect(() => serverBaseUrl(text)).toThrow('Not a server address');
  });
});
