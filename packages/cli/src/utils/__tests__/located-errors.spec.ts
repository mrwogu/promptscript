import { stripVTControlCharacters } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResolveError } from '@promptscript/core';
import { locationOf, messageWithCode, printError, printErrors } from '../located-errors.js';

const LOCATION = { file: '/project/a.prs', line: 3, column: 5 };

describe('located errors', () => {
  const lines: string[] = [];

  beforeEach(() => {
    lines.length = 0;
    vi.spyOn(console, 'error').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    // The place belongs to the message, so nothing goes to stdout
    expect(console.log).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('should print the place below the message', () => {
    printError(new ResolveError('Bad extension', LOCATION), { prefix: 'Inspect failed: ' });

    expect(lines).toEqual([
      expect.stringContaining('✗ Inspect failed: PS2000: Bad extension'),
      '    at /project/a.prs:3:5',
    ]);
  });

  it.each([
    ['the code of a rule', { code: 'PS005', message: 'Blocked' }, 'PS005: Blocked'],
    ['the code of a resolver error', new ResolveError('Missing'), 'PS2000: Missing'],
    ['no code of the compiler for an unknown error', { code: 'PS0000', message: 'Bad' }, 'Bad'],
    ['no code of Node.js', { code: 'ENOENT', message: 'Bad' }, 'Bad'],
    ['no code which is not a text', { code: 5, message: 'Bad' }, 'Bad'],
    ['a text as it is', 'Bad', 'Bad'],
  ])('should put %s in front of the message', (_name, error, text) => {
    expect(messageWithCode(error)).toBe(text);
  });

  it.each([
    ['an Error without a place', new Error('No place'), 'No place'],
    ['a text', 'No place', 'No place'],
    ['nothing', undefined, 'undefined'],
    ['a place without a line', { message: 'Half', location: { file: 'a.prs' } }, 'Half'],
    ['a place which is a text', { message: 'Half', location: 'a.prs' }, 'Half'],
  ])('should print only the message of %s', (_name, error, message) => {
    printError(error);

    expect(locationOf(error)).toBeUndefined();
    expect(lines).toEqual([expect.stringContaining(message)]);
  });

  it('should print the suggestion below the place', () => {
    const suggestion = 'Remove secret-token\u001b[2J';

    printError(
      { message: 'Bad', location: LOCATION, suggestion },
      { cleanText: (text) => text.replaceAll('secret-token', '***') }
    );

    expect(lines).toEqual([
      expect.stringContaining('✗ Bad'),
      '    at /project/a.prs:3:5',
      '    suggestion: Remove ***[2J',
    ]);
  });

  it.each([
    ['prints one without a place', 'Fix it', ['    suggestion: Fix it']],
    ['leaves out an empty one', '', []],
    ['leaves out one which is not a text', 5, []],
  ])('should handle a suggestion: %s', (_name, suggestion, rest) => {
    printError({ message: 'Bad', suggestion });

    expect(lines).toEqual([expect.stringContaining('✗ Bad'), ...rest]);
  });

  it('should remove control characters and keep the lines of a message', () => {
    const location = { ...LOCATION, file: '/project/\u001b[2J\na.prs' };

    printError({ message: 'First\u001b[2J\nsecond', location });

    // The lines are printed in color on some terminals
    expect(stripVTControlCharacters(lines[0] ?? '')).toBe('  ✗ First[2J\nsecond');
    expect(lines[1]).toBe('    at /project/[2Ja.prs:3:5');
  });

  it('should print each error of an error which holds several', () => {
    const errors = [new ResolveError('One', LOCATION), new ResolveError('Two')];

    printError(new AggregateError(errors, 'One; Two'));

    expect(lines).toEqual([
      expect.stringContaining('✗ PS2000: One'),
      '    at /project/a.prs:3:5',
      expect.stringContaining('✗ PS2000: Two'),
    ]);
  });

  it('should print the message of an error which holds an empty list', () => {
    printError(new AggregateError([], 'Nothing worked'));

    expect(lines).toEqual([expect.stringContaining('✗ Nothing worked')]);
  });

  it('should clean the message and the path', () => {
    const errors = [{ message: 'Bad SECRET', location: { ...LOCATION, file: 'SECRET/a.prs' } }];
    const cleanText = (text: string): string => text.replace('SECRET', '***');

    printErrors(errors, { cleanText });
    printErrors(errors, { cleanText, cleanPath: () => 'a.prs' });

    expect(lines).toEqual([
      expect.stringContaining('✗ Bad ***'),
      '    at ***/a.prs:3:5',
      expect.stringContaining('✗ Bad ***'),
      '    at a.prs:3:5',
    ]);
  });
});
