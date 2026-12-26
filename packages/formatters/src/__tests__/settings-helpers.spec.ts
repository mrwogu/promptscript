import { describe, expect, it } from 'vitest';
import type { TargetSettingsConfig } from '@promptscript/core';
import { pickTargetSettings } from '../settings-helpers.js';

const pick = (permissions: unknown): Record<string, unknown> =>
  pickTargetSettings(
    { permissions } as TargetSettingsConfig,
    ['permissions'],
    'claude',
    '.claude/settings.json'
  ).settings;

describe('the permissions of target settings', () => {
  it('should keep lists and other values, without the keys which have none', () => {
    const permissions = { deny: ['Read'], allow: undefined, defaultMode: 'plan' };

    expect(pick(permissions)).toEqual({ permissions: { deny: ['Read'], defaultMode: 'plan' } });
  });

  it('should read an empty value as no rules', () => {
    expect(pick({ allow: null, deny: ['Read'] })).toEqual({
      permissions: { allow: [], deny: ['Read'] },
    });
    expect(pick(null)).toEqual({});
  });

  it.each<[unknown, string]>([
    ['none', '"settings.permissions" in the config must be an object.'],
    [['Read'], '"settings.permissions" in the config must be an object.'],
    [{ deny: 'Read' }, '"settings.permissions.deny" in the config must be a list of strings.'],
    [{ allow: [null] }, '"settings.permissions.allow" in the config must be a list of strings.'],
    [{ ask: [1] }, '"settings.permissions.ask" in the config must be a list of strings.'],
  ])('should reject %j', (permissions, message) => {
    expect(() => pick(permissions)).toThrow(message);
  });
});
