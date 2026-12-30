import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasLogin, hideLogin, hideLoginAndFile } from './login-in-path.js';

describe('a login in an import path', () => {
  it.each([
    'base',
    'team/base',
    'team/@y/z',
    'company/@scope/pkg',
    '@team/@y/z',
    '@a/@b/c@v1',
    'git@host:org/repo',
    'host:8443/o/r',
    '@company/base@v1.0.0',
    '@company/base@^1.2.0',
    '@company/base@release/1.0',
    '@a/b@feature/x.io/y',
    '@a/b?x=1',
    '@a/b#c',
    'C:\\work\\a',
    '../base',
    './team/@y/z',
    '../base@v1.0.0',
    './dir@2/file',
    '@company/../base',
    '@a/b?author=me',
  ])('is not in %s', (path) => {
    expect(hasLogin(path)).toBe(false);
    expect(hideLogin(`Not found: ${path}`, path)).toBe(`Not found: ${path}`);
  });

  it.each([
    '@company/team/base@feature/docs',
    '@company/team/base@release/1.x',
    '@company/team/base@v1.0/hotfix',
    '@company/@org/team/base@fix/a/b',
  ])('is not in %s, but a message about it can be shorter', (path) => {
    expect(hasLogin(path)).toBe(false);
    expect(hideLoginAndFile(`Not found: ${path}`, path)).toContain('Not found: @company/');
  });

  it.each([
    ['@a/user/pw77@gitserver/o/r', false],
    ['@a/@user/pw77@gitserver/o/r', false],
    ['@a/user/pw77@git.xn--p1ai/o/r', true],
    ['@a/user/pw77@xn--e1afmkfd.xn--p1ai/o/r', true],
  ])('is hidden with the file of %s', (path, refused) => {
    expect(hasLogin(path)).toBe(refused);
    const file = path.slice(1, path.lastIndexOf('@'));
    for (const text of [path, `/work/${file}.prs`, `C:\\work\\${file.replaceAll('/', '\\')}.prs`]) {
      expect(hideLoginAndFile(`Not found: ${text}`, path)).not.toMatch(/pw|77/);
    }
  });

  it.each(['@a/user/pw77@gitserver/o/r', '@a/user/pw77@git.xn--p1ai/o/r'])(
    'is hidden in a message about %s',
    (path) => {
      expect(hideLogin(`Not found: ${path}`, path)).not.toMatch(/pw|77/);
    }
  );

  it('is hidden in a file which a message names without a folder', () => {
    const path = '@a/x/../user/pw77@gitserver/o/r@1.0.0';

    expect(hideLoginAndFile('user/pw77', path)).toBe('***');
    expect(hideLoginAndFile('Not found: user/pw77.prs in superuser/a', path)).toBe(
      'Not found: ***.prs in superuser/a'
    );
  });

  it('is hidden in another address of a message about a plain path', () => {
    const message = 'Cannot read https://u:pw77@h.io/o/r';

    expect(hideLoginAndFile(message, '@a/b')).toBe('Cannot read https://h.io/o/r');
  });

  it('leaves the words of a message about a parameter', () => {
    expect(hideLoginAndFile('Not found', '@a/x?token=pw77')).toBe('Not found');
  });

  it('leaves the file of a path with a plain version', () => {
    const path = '@company/base@v1.0.0';

    expect(hideLoginAndFile('/work/company/base.prs', path)).toBe('/work/company/base.prs');
  });

  it('is not in a parameter whose name only holds a word such as key', () => {
    expect(hasLogin('@a/b?monkey=a')).toBe(false);
  });

  it.each([
    'u:pw77@h.io/o/r',
    'pw77@h.io/o/r',
    'u:pw77@h/o/r',
    'u:pw?77@h.io/o/r',
    '@u:pw77@h.io/o/r',
    'https://u:pw77@h.io/o/r',
    '//u:pw77@h.io/o',
    'u:pw77@h.io\\o\\r',
    'https:\\\\u:pw77@h.io\\o',
    '\\\\u:pw77@h.io\\o',
    '@company/u:pw77@h.io/o/r',
    '@company//u:pw77@h.io/o/r',
    '@company\\u:pw77@h.io\\o',
    '@company/pw77@h.io/o/r',
    '@company/u:pw77@h.io:o/r',
    '@company/git@pw77@h.io/o/r',
    '@company/https://u:pw77@h.io/o/r',
    '@company/x?token=pw77',
    '@company/x#access_token=pw77',
    './u:pw77@h.io/o',
    '../u:pw77@h.io/o',
    './https://u:pw77@h.io/o',
    '@company/../u:pw77@h.io/o/r',
    '@company/./u:pw77@h.io/o/r',
    '@company/x?sig=pw77',
    '@company/x?accessToken=pw77',
    '@company/x?tok%65n=pw77',
  ])('is hidden in %s, also with the other slashes', (path) => {
    expect(hasLogin(path)).toBe(true);
    const spellings = [path, path.replaceAll('/', '\\'), `/work/.promptscript/${path}.prs`];
    for (const spelling of spellings) {
      expect(hideLogin(`Not found: ${spelling}`, path)).not.toMatch(/pw|77/);
    }
  });

  it.each([
    '@company/https://u:pw77/x@h.io',
    '@company/u/pw77@h.io/o/r',
    '@company/u/pw77@localhost/o/r',
    '@company/u/pw77@10.0.0.1/o/r',
    '@company/u/pw77@h:8443/o/r',
    '@company/u:pw/77@h/o/r',
    '@company/team/base@feature/docs?token=pw77',
  ])('is hidden in %s, where a slash should be encoded', (path) => {
    expect(hasLogin(path)).toBe(true);
    expect(hideLogin(`Not found: ${path}`, path)).not.toMatch(/pw|77/);
  });
});

const SECRET_NAMES = (
  'signingkey encryptionkey masterkey licensekey gpgkey ' +
  'tokens token1 token2 githubtoken gitlabtoken ghtoken gittoken mytoken usertoken ' +
  'deploytoken readtoken authkey apikeys accesskeyid awsaccesskeyid sessionkey deploykey ' +
  'dbpassword userpassword newpassword secrets sigv4 token[] token%5B%5D api:key api~key ' +
  'api+key bearer sas'
).split(' ');
const PLAIN_NAMES = (
  'author authority design monkey turkey keyword keyboard sign signal assignee tokenizer ' +
  'hotkeys secretary bypass patch pattern passage path compass dispatch branch ref tag'
).split(' ');

describe('the names of secret parameters', () => {
  it.each(SECRET_NAMES)('should hide ?%s=', (name) => {
    expect(hasLogin(`@a/b?${name}=pw77`)).toBe(true);
  });

  it.each(PLAIN_NAMES)('should not hide ?%s=', (name) => {
    expect(hasLogin(`@a/b?${name}=pw77`)).toBe(false);
  });

  /** The word list and the split rule, as they are written in a source file. */
  function ruleOf(file: string): string[] {
    const source = readFileSync(new URL(file, import.meta.url), 'utf-8');
    return [
      /const SECRET_WORDS = new Set\([^;]*;/,
      /const SECRET_ENDINGS = [^;]*;/,
      /function wordsOf\([\s\S]*?\n}/,
      /function isSecretWord\([\s\S]*?\n}/,
    ].map((part) => part.exec(source)?.[0] ?? `missing in ${file}`);
  }

  it('should be the same here and in the server', () => {
    expect(ruleOf('./login-in-path.ts')).toEqual(ruleOf('../../../server/src/credentials.ts'));
  });

  it('keeps the dots of other paths when a version has a slash', () => {
    const path = '@company/team/base@release/1.x';
    const message = 'Cannot write /work/.promptscript/.inherited/company/team/base.prs';

    expect(hideLoginAndFile(message, path)).toBe(
      'Cannot write /work/.promptscript/.inherited/company/***.prs'
    );
  });

  it('keeps a longer name which ends as the file of the path', () => {
    const path = '@company/team/base@release/1.x';

    expect(hideLoginAndFile('Not read: steam/base.prs, team/base.prs', path)).toBe(
      'Not read: steam/base.prs, ***.prs'
    );
  });
});
