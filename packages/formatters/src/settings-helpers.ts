import { ErrorCode, PSError, type TargetSettingsConfig } from '@promptscript/core';
import type { FormatterWarning } from './types.js';

type SettingsKey = keyof TargetSettingsConfig;

const SETTINGS_KEYS: readonly SettingsKey[] = ['model', 'permissions', 'env', 'enabledPlugins'];

/**
 * Pick the configured settings keys a target supports.
 * Unsupported keys are reported as warnings and left out.
 *
 * @internal
 */
export function pickTargetSettings(
  config: TargetSettingsConfig | undefined,
  supported: readonly SettingsKey[],
  target: string,
  settingsPath: string
): { settings: Record<string, unknown>; warnings: FormatterWarning[] } {
  const settings: Record<string, unknown> = {};
  const warnings: FormatterWarning[] = [];
  if (!config) return { settings, warnings };

  for (const key of SETTINGS_KEYS) {
    const value = config[key];
    if (value === undefined) continue;
    if (!supported.includes(key)) {
      warnings.push({
        code: 'PS4002',
        message: `Target "${target}" does not support settings.${key}; it is not written to ${settingsPath}.`,
        suggestion: `Remove settings.${key} from the ${target} target or move it to a target that supports it.`,
      });
      continue;
    }
    if (key === 'permissions') {
      const permissions = readPermissions(value);
      if (Object.keys(permissions).length > 0) settings[key] = permissions;
      continue;
    }
    settings[key] = value;
  }

  return { settings, warnings };
}

const PERMISSION_LISTS: ReadonlySet<string> = new Set([
  'allow',
  'ask',
  'deny',
  'additionalDirectories',
]);

/** The configured permissions, without the keys which have no value. */
function readPermissions(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalidSetting('settings.permissions', 'an object');
  }
  const entries = Object.entries(value).filter(([, rules]) => rules !== undefined);
  for (const [name, rules] of entries) {
    const isList = Array.isArray(rules) && rules.every((rule) => typeof rule === 'string');
    if (PERMISSION_LISTS.has(name) && !isList) {
      throw invalidSetting(`settings.permissions.${name}`, 'a list of strings');
    }
  }
  return Object.fromEntries(entries);
}

function invalidSetting(key: string, expected: string): PSError {
  return new PSError(`"${key}" in the config must be ${expected}.`, ErrorCode.RESOLVE_ERROR);
}
