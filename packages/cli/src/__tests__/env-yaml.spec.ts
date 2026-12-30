import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { interpolateEnvVars } from '@promptscript/core';
import { parseConfigYaml } from '../config/env-yaml.js';

function parse(text: string, env: Record<string, string> = {}): unknown {
  return parseConfigYaml(text, (name) => env[name]);
}

describe('parseConfigYaml', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['unquoted number', 'a: ${V}', { V: '8080' }, { a: 8080 }],
    ['unquoted boolean', 'a: ${V}', { V: 'false' }, { a: false }],
    ['unquoted null', 'a: ${V}', { V: 'null' }, { a: null }],
    ['unquoted hex number', 'a: ${V}', { V: '0x1f' }, { a: 31 }],
    ['unquoted float', 'a: ${V}', { V: '1.10' }, { a: 1.1 }],
    ['number built from text and a variable', 'a: 1.${V}', { V: '5' }, { a: 1.5 }],
    ['value with surrounding spaces', 'a: ${V}', { V: ' 5 ' }, { a: 5 }],
    ['double quoted number', 'a: "${V}"', { V: '8080' }, { a: '8080' }],
    ['single quoted boolean', "a: '${V}'", { V: 'true' }, { a: 'true' }],
    ['block scalar', 'a: |\n  ${V}\n', { V: '1' }, { a: '1\n' }],
    ['explicit string tag', 'a: !!str ${V}', { V: '1' }, { a: '1' }],
    ['text around a variable', 'a: x-${V}-y', { V: 'mid' }, { a: 'x-mid-y' }],
    ['default', 'a: ${V:-fallback}', {}, { a: 'fallback' }],
    ['typed default', 'a: ${V:-3}', {}, { a: 3 }],
    ['default with spaces', 'a: ${V:-two words}', {}, { a: 'two words' }],
    ['set variable over default', 'a: ${V:-3}', { V: '4' }, { a: 4 }],
    ['unquoted missing variable', 'a: ${V}', {}, { a: null }],
    ['quoted missing variable', 'a: "${V}"', {}, { a: '' }],
    ['plain key', '${V}: 1', { V: 'name' }, { name: 1 }],
    ['quoted key', '"${V}": 1', { V: 'name' }, { name: 1 }],
    ['flow list', 'a: [${V}]', { V: 'claude' }, { a: ['claude'] }],
    ['flow list with default', 'a: [${V:-claude}, github]', {}, { a: ['claude', 'github'] }],
    ['flow map', 'a: { b: ${V} }', { V: '1' }, { a: { b: 1 } }],
    ['anchor and alias', 'a: &x ${V}\nb: *x', { V: '1' }, { a: 1, b: 1 }],
    ['CRLF line ends', 'a: ${V}\r\nb: 2\r\n', { V: '1' }, { a: 1, b: 2 }],
    ['no second pass', 'a: ${V}', { V: '${N}', N: 'no' }, { a: '${N}' }],
    ['unclosed expression', 'a: ${V', { V: '1' }, { a: '${V' }],
    ['invalid name', 'a: ${1X}', {}, { a: '${1X}' }],
    ['unclosed default', 'a: ${V:-x', { V: '1' }, { a: '${V:-x' }],
    ['collection key', '? [b]\n: ${V}', { V: '1' }, { '[ b ]': 1 }],
  ])('handles %s', (_name, text, env, expected) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(parse(text, env)).toEqual(expected);
  });

  it.each([
    'x\n  admin: true',
    'x\nadmin: true',
    'a #b',
    'a: b',
    '[claude, cursor]',
    '{ admin: true }',
    '*anchor',
    '@scope',
    'it\'s "quoted"',
    String.raw`C:\dir\new`,
  ])('keeps the value %j literal', (value) => {
    const result = parse('registry:\n  url: ${V}\n', { V: value });

    expect(result).toEqual({ registry: { url: value } });
  });

  it.each([
    'a: ${X:-""}',
    'a: ${X:-[b, c]}',
    'a: [${X:-"b, c"}]',
    String.raw`a: "${'$'}{X:-b\tc}"`,
    "a: '${X:-it''s}'",
    'a: ${X:-{ b: 1 }}',
    'a: ${X:-b #comment}',
    'a: ${X:-b${Y}}',
    'a: ${X:-"8080"}',
    'a: ${X:-}',
    'a: "${X:-}"',
    'a: [b, ${X:-}]',
    'a: [${X:-}]',
  ])('reads the default of %s as YAML text', (text) => {
    const expected: unknown = parseYaml(interpolateEnvVars(text, () => undefined));

    expect(parse(text)).toEqual(expected);
  });

  it('keeps a list default a list', () => {
    expect(parse('targets: ${T:-[claude, cursor]}')).toEqual({ targets: ['claude', 'cursor'] });
  });

  it.each([
    ['unset variable first', 'a: [${V}, b]', {}, ['b']],
    ['unset variable last', 'a: [b, ${V}]', {}, ['b']],
    ['unset variable alone', 'a: [${V}]', {}, []],
    ['empty variable first', 'a: [${V}, b]', { V: '' }, ['b']],
    ['empty variable last', 'a: [b, ${V}]', { V: '' }, ['b']],
    ['empty variable alone', 'a: [${V}]', { V: '' }, []],
    ['empty default first', 'a: [${V:-}, b]', {}, ['b']],
    ['quoted unset variable', 'a: ["${V}"]', {}, ['']],
    ['tagged unset variable', 'a: [!!str ${V}]', {}, ['']],
  ])('handles an %s in a flow list', (_name, text, env, expected) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(parse(text, env)).toEqual({ a: expected });
  });

  it('keeps an empty item of a block list', () => {
    expect(parse('a:\n  - ${V}', { V: '' })).toEqual({ a: [null] });
  });

  it.each([
    ['a: !!int ${V}', 8],
    ['a: !!float ${V}', 8],
    ['a: !custom ${V}', '8'],
  ])('types %s only for a core tag', (text, expected) => {
    vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);

    expect(parse(text, { V: '8' })).toEqual({ a: expected });
  });

  it.each(['\ufeff', '\u00a0', '\u00a08', '8\ufeff'])(
    'does not treat the space in %j as blank',
    (value) => {
      expect(parse('a: ${V}', { V: value })).toEqual({ a: value });
    }
  );

  it('shows the expression, not the hidden text, for an alias error', () => {
    expect(() => parse('a: *${V}', { V: 'x' })).toThrow('${V}');
  });

  it('does not read variables in comments', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const provider = vi.fn(() => undefined);

    const result = parseConfigYaml('# ${TOKEN}\na: 1 # ${OTHER}\n', provider);

    expect(result).toEqual({ a: 1 });
    expect(provider).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns about a missing variable', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    parse('a: ${MISSING_VAR}');

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Environment variable 'MISSING_VAR' is not set")
    );
  });

  it('refuses keys that become equal after the replacement', () => {
    expect(() => parse('name: 1\n${V}: 2', { V: 'name' })).toThrow('Map keys must be unique');
  });

  it.each(['token: ${TOKEN}\n  bad: [', `key: "${'x'.repeat(60)}" \${TOKEN} ${'y'.repeat(60)}`])(
    'shows the expression, not the value, in a parse error',
    (text) => {
      let message = '';
      try {
        parse(text, { TOKEN: 'super-secret' });
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).not.toBe('');
      expect(message).not.toContain('super-secret');
      expect(message).not.toMatch(/[\uE000-\uF8FF]/);
    }
  );
});
