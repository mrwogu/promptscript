import { describe, expect, it } from 'vitest';
import { addressWithoutLogin } from './address-without-login.js';

describe('addressWithoutLogin', () => {
  it.each([
    ['https://bot:pass@git.example.invalid/o/r.git', 'https://git.example.invalid/o/r.git'],
    ['https://token@git.example.invalid/o/r', 'https://git.example.invalid/o/r'],
    ['https://bot:p@ss@git.example.invalid/o/r', 'https://git.example.invalid/o/r'],
    ['http://bot:pass@git.example.invalid:81/o/r', 'http://git.example.invalid:81/o/r'],
    ['token@git.example.invalid/o/r', 'git.example.invalid/o/r'],
    ['https://git.example.invalid/o/r?private_token=abc', 'https://git.example.invalid/o/r'],
    ['https://git.example.invalid/o/r?token=abc\n&x=1', 'https://git.example.invalid/o/r'],
    ['https://git.example.invalid/o/r?monkey=abc', 'https://git.example.invalid/o/r'],
    ['https://git.example.invalid/o/r#pat=abc', 'https://git.example.invalid/o/r'],
    ['https://git.example.invalid/o/r&token=abc', 'https://git.example.invalid/o/r'],
    [
      'https://${TOKEN}@git.example.invalid/o/r?sig=abc',
      'https://${TOKEN}@git.example.invalid/o/r',
    ],
    ['https://${TOKEN:-abc}@git.example.invalid/o/r', 'https://git.example.invalid/o/r'],
    ['ssh://deploy:pass@git.example.invalid/o/r', 'ssh://deploy@git.example.invalid/o/r'],
    ['ssh://git@token@git.example.invalid/o/r', 'ssh://git@git.example.invalid/o/r'],
    ['git@token@git.example.invalid:o/r', 'git@git.example.invalid:o/r'],
    ['https://${USER}:pass@git.example.invalid/o/r', 'https://git.example.invalid/o/r'],
  ])('should take the login out of %s', (address, expected) => {
    expect(addressWithoutLogin(address)).toBe(expected);
  });

  it.each([
    'https://git.example.invalid/o/r.git',
    'https://git.example.invalid/o/r?ref=1',
    'git.example.invalid/o/r/base@1.0.0',
    'git@git.example.invalid:o/r.git',
    'deploy@git.example.invalid:o/r.git',
    'ssh://git@git.example.invalid:2222/o/r',
    'https://${TOKEN}@git.example.invalid/o/r',
    'https://${NAME}:${TOKEN}@git.example.invalid/o/r',
    'https://bot-${NAME}:${TOKEN}@git.example.invalid/o/r',
    'https://git.example.invalid/***/r',
    'https://oauth2:${TOKEN}@git.example.invalid/o/r',
    'file:///srv/a@b.example/r',
  ])('should keep %s', (address) => {
    expect(addressWithoutLogin(address)).toBe(address);
  });

  it.each(['https://bot:pa/ss@git.example.invalid/o/r', ' bot:pass@git.example.invalid:o/r'])(
    'should refuse %s, where the end of the login is not clear',
    (address) => {
      expect(() => addressWithoutLogin(address)).toThrow('Invalid Git repository URL');
    }
  );
});
