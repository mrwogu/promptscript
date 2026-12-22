import { describe, expect, it } from 'vitest';
import { printableLockfile } from '../utils/printable-config.js';

describe('printableLockfile', () => {
  it.each([
    'ssh://git@host.example:2222/org/skills',
    'git@github.com:org/skills.git',
    'https://github.com/org/skills',
  ])('keeps %s', (url) => {
    expect(printableLockfile({ [url]: { gitUrl: url } })).toEqual({ [url]: { gitUrl: url } });
  });

  it.each([
    ['a token as the SSH user', 'ssh://pwsecret@host.example/org/skills'],
    ['an uppercase scheme', 'SSH://pwsecret@host.example/org/skills'],
    ['an encoded colon', 'ssh://user%3Apwsecret@host.example/org/skills'],
    ['a password of the git user', 'ssh://git:pwsecret@host.example/org/skills'],
    ['a second URL', 'ssh://git@host.example/x?m=https://user:pwsecret@other.example/r'],
    ['a reference key', 'ssh://pwsecret@host.example/org\0SKILL.md\0v1'],
  ])('redacts %s', (_name, url) => {
    const printed = JSON.stringify(printableLockfile({ [url]: { gitUrl: url, version: url } }));

    expect(printed).not.toContain('pwsecret');
    expect(printed).toContain('host.example');
  });

  it('shows no user of the scp form but git', () => {
    expect(printableLockfile({ 'deploy@host.example:org/skills': 1 })).toEqual({
      'ssh://host.example/org/skills': 1,
    });
  });
});
