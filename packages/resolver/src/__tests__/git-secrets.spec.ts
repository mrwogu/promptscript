import { describe, expect, it } from 'vitest';
import { secretForms, withoutSecrets } from '../git-secrets.js';

describe('the secrets which are removed from an error of Git', () => {
  it('leaves short and usual values alone, so that messages stay readable', () => {
    const forms = secretForms([
      'https://git:ab@host.example/o/r',
      'https://git@host.example/o/r',
      'https://org@dev.example/org/r',
      'ssh://deploy@host.example/o/r',
      'git@host.example:o/r',
    ]);

    expect(forms).not.toContain('ab');
    expect(forms).not.toContain('git');
    expect(forms).not.toContain('deploy');
    expect(forms).not.toContain('org');
    // The pair is long enough, also with a short password
    expect(forms).toContain('git:ab');
  });

  it('knows a password as written, decoded and in the header', () => {
    const forms = secretForms(['https://usr:p%40ss@host.example/o/r']);

    expect(forms).toContain('p%40ss');
    expect(forms).toContain('p@ss');
    expect(forms).toContain(Buffer.from('usr:p@ss').toString('base64').replace(/=+$/, ''));
  });

  describe.each([
    'ZZa@b.de/ZZrest',
    'ZZ//x@yZZ',
    'ZZ?token=abZZ',
    'ZZhttps://host.example/o/rZZ',
    '@ZZab',
  ])('the secret %s, which looks like a part of an address', (secret) => {
    it.each([
      ['a password', `https://usr:${encodeURIComponent(secret)}@host.example/o/r`, undefined],
      ['a token', 'https://host.example/o/r', secret],
    ])('is removed whole as %s, also when written twice', (_kind, address, token) => {
      const secrets = secretForms([address], token);

      const error = withoutSecrets(
        new Error(`login ${secret}${secret} end`),
        [address],
        secrets
      ) as Error;

      expect(error.message).toBe('login ****** end');
    });
  });

  it('finds percent-encoding in lower case', () => {
    const address = 'https://usr:ZZ%2Fab%40ZZ@host.example/o/r';

    const forms = secretForms([address]);

    expect(forms).toContain('ZZ%2fab%40ZZ');
  });

  it('cleans the message and the stack of an error', () => {
    const error = withoutSecrets(new Error('login usr:abc123'), [], ['abc123']) as Error;

    expect(error.message).toBe('login usr:***');
    expect(error.stack).not.toContain('abc123');
  });

  it('keeps an empty result empty', () => {
    expect(withoutSecrets(undefined, [], ['abc'])).toBeUndefined();
  });
});
