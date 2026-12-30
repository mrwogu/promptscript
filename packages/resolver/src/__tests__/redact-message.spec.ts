import { describe, expect, it } from 'vitest';
import { redactMessage } from '../git-url-utils.js';

describe('redactMessage', () => {
  it.each([
    [
      '(looked for /home/u/.promptscript/cache/registries/usr/pw@127.0.0.1:80/a.git/latest/x.prs)',
      '(looked for /home/u/.promptscript/cache/registries/usr/127.0.0.1:80/a.git/latest/x.prs)',
    ],
    [
      "Cloning into '/c/registries/token@host.invalid/o/r'",
      "Cloning into '/c/registries/host.invalid/o/r'",
    ],
    ['__registry__:https://usr:pw@host.invalid/r.git', '__registry__:https://host.invalid/r.git'],
    ['"@a": "https://host.invalid/r.git?token=pw"', '"@a": "https://host.invalid/r.git?token=***"'],
  ])('should remove the secret of %s', (message, expected) => {
    expect(redactMessage(message)).toBe(expected);
  });

  it.each([
    '/home/u/.promptscript/cache/registries/github.com/org/repo/v1.0.0',
    '/project/registries/@company/base.prs',
    'git@host.invalid:org/repo',
  ])('should keep %s', (message) => {
    expect(redactMessage(message)).toBe(message);
  });

  it.each([
    [
      'a quote',
      "http://usr:pa'ss@host.invalid/o/r",
      "registries/usr/pa'ss@host.invalid/o/r",
      "pa'ss",
    ],
    [
      'an IPv6 host',
      'http://usr:p4ssword@[::1]/o/r',
      'registries/usr/p4ssword@[::1]/o/r',
      'p4ssword',
    ],
    ['encoding', 'https://usr:p%40ss@host.invalid/o/r', 'failed for p@ss and p%40ss', 'p@ss'],
    [
      'a query',
      'https://host.invalid/o/r?sig=abc123def',
      'unable to access sig abc123def',
      'abc123def',
    ],
    ['a bare token', 'https://tok3nvalue@host.invalid/o/r', 'user tok3nvalue', 'tok3nvalue'],
  ])('should remove a known secret with %s', (_name, url, message, secret) => {
    expect(redactMessage(message, url)).not.toContain(secret);
  });

  it('should keep the text for a plain SSH user', () => {
    expect(redactMessage('git failed', 'ssh://git@host.invalid/o/r')).toBe('git failed');
  });

  it('should find each secret in the query of a URL', () => {
    const url = 'https://host.invalid/r?page=ONE&token=TWO?x#frag&a?key=THREE&flag&=FOUR';

    const shown = redactMessage('seen: ONE TWO?x THREE FOUR', url);

    expect(shown).toBe('seen: ONE *** *** FOUR');
  });

  it('should read a long URL with many question marks at once', () => {
    const url = `https://host.invalid/r&${'?"'.repeat(50_000)}`;
    const start = Date.now();

    redactMessage('git failed', url);

    expect(Date.now() - start).toBeLessThan(1500);
  });
});
