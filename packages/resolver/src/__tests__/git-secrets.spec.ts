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

  it('keeps a password as written when its encoding is not valid', () => {
    expect(secretForms(['https://usr:p%zz@host.example/o/r'])).toContain('p%zz');
  });

  it('knows a password as written, decoded and in the header', () => {
    const forms = secretForms(['https://usr:p%40ss@host.example/o/r']);

    expect(forms).toContain('p%40ss');
    expect(forms).toContain('p@ss');
    expect(forms).toContain(
      Buffer.from('usr:p@ss')
        .toString('base64')
        .replace(/={1,2}$/, '')
    );
  });

  it.each(['ZZa@b.de/ZZrest', 'ZZ//x@yZZ', 'ZZ?token=abZZ', 'ZZhttps://host.example/o/rZZ'])(
    'removes the whole password %s, which looks like a part of an address',
    (password) => {
      const address = `https://usr:${encodeURIComponent(password)}@host.example/o/r`;
      const secrets = secretForms([address]);

      const error = withoutSecrets(new Error(`login usr:${password} end`), [address], secrets);

      expect((error as Error).message).toBe('login *** end');
    }
  );

  it('removes a password which starts with an @ and is written twice', () => {
    const address = 'https://usr:%40ZZab@host.example/o/r';

    const error = withoutSecrets(
      new Error('login @ZZab@ZZab end'),
      [address],
      secretForms([address])
    ) as Error;

    expect(error.message).toBe('login ****** end');
  });

  it.each([
    ['https://usr:%40ZZab@host.example/p@git.example/o/r', '@ZZab'],
    ['https://usr:@ZZ/ab@host.example/o/r', '@ZZ/ab'],
    ['https://%40ZZtoken@host.example/p@git.example/o/r', '@ZZtoken'],
    ['https://@ZZ/ab@host.example/o/r', '@ZZ/ab'],
    ['ssh://ZZ/ab@host.example/o/r', 'ZZ/ab'],
  ])('removes the whole secret of the hidden address %s, written twice', (address, secret) => {
    const error = withoutSecrets(
      new Error(`login ${secret}${secret} end`),
      [address],
      secretForms([address])
    ) as Error;

    expect(error.message).toBe('login ****** end');
  });

  it('finds percent-encoding in lower case', () => {
    const address = 'https://usr:ZZ%2Fab%40ZZ@host.example/o/r';

    const forms = secretForms([address]);

    expect(forms).toContain('ZZ%2fab%40ZZ');
  });

  it('still names the repository when the password is a part of its address', () => {
    const address = 'https://usr:example@git.example.com/o/r';
    const output = `unable to access '${address}/': login usr:example`;

    const error = withoutSecrets(new Error(output), [address], secretForms([address])) as Error;

    expect(error.message).toContain('https://git.example.com/o/r');
    expect(error.message.replace('https://git.example.com/o/r', '')).not.toContain('example');
  });

  it('cleans the message and the stack of an error', () => {
    const error = withoutSecrets(new Error('login usr:abc123'), [], ['abc123']) as Error;

    expect(error.message).toBe('login usr:***');
    expect(error.stack).not.toContain('abc123');
  });

  it('cleans the output of Git which is no error yet', () => {
    const output = withoutSecrets(Buffer.from('login usr:abc123'), [], ['abc123']);

    expect(output?.toString()).toBe('login usr:***');
  });

  it('adds no stack to an error without one', () => {
    const thrown = new Error('login usr:abc123');
    delete thrown.stack;

    const error = withoutSecrets(thrown, [], ['abc123']) as Error;

    expect(error.message).toBe('login usr:***');
    expect(error.stack).toBeUndefined();
  });

  it('keeps an empty result empty', () => {
    expect(withoutSecrets(undefined, [], ['abc'])).toBeUndefined();
  });
});
