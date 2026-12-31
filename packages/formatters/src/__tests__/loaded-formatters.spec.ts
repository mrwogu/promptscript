import { describe, expect, it } from 'vitest';
import { ClaudeFormatter } from '../index.js';
import {
  getOtherTargets,
  getProjectTargets,
  loadFormatters,
  toWarningMessage,
} from '../loaded-formatters.js';
import type { Formatter } from '../types.js';

const loc = { file: 'project.prs', line: 1, column: 1 };

describe('loadFormatters', () => {
  it.each([
    ['a name', 'claude', undefined],
    ['a name with a config', { name: 'claude', config: { version: 'full' } }, { version: 'full' }],
    ['a class', ClaudeFormatter as unknown as Formatter, undefined],
  ])('makes a new formatter for %s', (_name, entry, config) => {
    const [loaded] = loadFormatters([entry]);

    expect(loaded?.formatter).toBeInstanceOf(ClaudeFormatter);
    expect(loaded?.config).toEqual(config);
    expect(loaded?.create?.()).toBeInstanceOf(ClaudeFormatter);
    expect(loaded?.create?.()).not.toBe(loaded?.formatter);
  });

  it('keeps an instance and can not make another one', () => {
    const formatter = new ClaudeFormatter();

    expect(loadFormatters([formatter])).toEqual([{ formatter }]);
  });

  it('refuses an unknown name', () => {
    expect(() => loadFormatters(['nothing'])).toThrow("Unknown formatter: 'nothing'");
  });
});

describe('targets of the project', () => {
  const loaded = loadFormatters([
    { name: 'claude', config: { version: 'full' } },
    { name: 'cursor', config: { version: 'full' } },
  ]);

  it('adds the targets of the compile which are not configured', () => {
    expect(getProjectTargets(loaded, [{ name: 'claude', version: 'simple' }])).toEqual([
      { name: 'claude', version: 'simple' },
      { name: 'cursor', version: 'full' },
    ]);
    expect(getProjectTargets([])).toEqual([]);
  });

  it('gives the known targets which the compile leaves out, with their options', () => {
    const targets = [{ name: 'claude' }, { name: 'codex', version: 'full' }, { name: 'nothing' }];
    const others = getOtherTargets(loaded, targets, (_name, config) => ({ targetConfig: config }));

    expect(others.map(({ formatter }) => formatter.name)).toEqual(['codex']);
    expect(others[0]?.options).toEqual({ targetConfig: { version: 'full' } });
    expect(others[0]?.output).toBeUndefined();
  });
});

describe('toWarningMessage', () => {
  it('keeps the fields of the warning', () => {
    const warning = { code: 'PS4002', ruleName: 'r', message: 'm', suggestion: 's', location: loc };

    expect(toWarningMessage(warning)).toEqual({
      ruleId: 'PS4002',
      ruleName: 'r',
      severity: 'warning',
      message: 'm',
      suggestion: 's',
      location: loc,
    });
  });

  it('has a default rule name and no empty fields', () => {
    expect(toWarningMessage({ code: 'PS4001', message: 'm' })).toEqual({
      ruleId: 'PS4001',
      ruleName: 'target-hook-compatibility',
      severity: 'warning',
      message: 'm',
    });
  });
});
