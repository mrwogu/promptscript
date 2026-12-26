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
});
