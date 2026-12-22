import { afterEach, describe, expect, it, vi } from 'vitest';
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
    ['default with YAML syntax', 'a: ${V:-b: c #d}', {}, { a: 'b: c #d' }],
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
    'C:\\dir\\new',
  ])('keeps the value %j literal', (value) => {
    const result = parse('registry:\n  url: ${V}\n', { V: value });

    expect(result).toEqual({ registry: { url: value } });
  });

  it('turns a list default into a string', () => {
    expect(parse('targets: ${T:-[claude, cursor]}')).toEqual({ targets: '[claude, cursor]' });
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
