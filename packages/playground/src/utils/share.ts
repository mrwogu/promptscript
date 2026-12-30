/**
 * URL sharing utilities for the playground.
 * Uses LZ-String compression for compact, shareable URLs.
 */

import LZString from 'lz-string';
import { TARGET_DEFINITIONS, isKnownTarget, type KnownTarget } from '@promptscript/core';
import {
  DEFAULT_CONFIG,
  type FileState,
  type PlaygroundConfig,
  type TargetSettings,
} from '../store';

/**
 * Partial config for URL - only stores non-default values.
 */
export interface PartialConfig {
  targets?: Partial<Record<KnownTarget, Partial<TargetSettings>>>;
  formatting?: Partial<PlaygroundConfig['formatting']>;
  envVars?: Record<string, string>;
}

/**
 * Shareable state structure for URL encoding.
 */
export interface ShareableState {
  /** Files with their paths and content */
  files: Array<{ path: string; content: string }>;
  /** Entry file path */
  entry?: string;
  /** Set when the user chose the first file as entry, which `entry` alone does not tell */
  chosen?: boolean;
  /** Active formatter */
  formatter?: KnownTarget;
  /** Non-default config settings */
  config?: PartialConfig;
  /** Version for future compatibility */
  version: string;
}

const CURRENT_VERSION = '1';

/**
 * Extract only non-default config values for compact URL storage.
 */
export function getConfigDiff(config: PlaygroundConfig): PartialConfig | undefined {
  const diff: PartialConfig = {};

  // Check targets
  const targetsDiff: PartialConfig['targets'] = {};
  for (const [name, settings] of Object.entries(config.targets) as [
    KnownTarget,
    TargetSettings,
  ][]) {
    const defaultSettings = DEFAULT_CONFIG.targets[name];
    const settingsDiff: Partial<TargetSettings> = {};

    if (settings.enabled !== defaultSettings.enabled) {
      settingsDiff.enabled = settings.enabled;
    }
    if (settings.version !== defaultSettings.version) {
      settingsDiff.version = settings.version;
    }
    if (settings.convention !== defaultSettings.convention) {
      settingsDiff.convention = settings.convention;
    }
    if (settings.rulesMode !== defaultSettings.rulesMode) {
      settingsDiff.rulesMode = settings.rulesMode;
    }

    if (Object.keys(settingsDiff).length > 0) {
      targetsDiff[name] = settingsDiff;
    }
  }
  if (Object.keys(targetsDiff).length > 0) {
    diff.targets = targetsDiff;
  }

  // Check formatting
  const formattingDiff: Partial<PlaygroundConfig['formatting']> = {};
  if (config.formatting.tabWidth !== DEFAULT_CONFIG.formatting.tabWidth) {
    formattingDiff.tabWidth = config.formatting.tabWidth;
  }
  if (config.formatting.proseWrap !== DEFAULT_CONFIG.formatting.proseWrap) {
    formattingDiff.proseWrap = config.formatting.proseWrap;
  }
  if (config.formatting.printWidth !== DEFAULT_CONFIG.formatting.printWidth) {
    formattingDiff.printWidth = config.formatting.printWidth;
  }
  if (Object.keys(formattingDiff).length > 0) {
    diff.formatting = formattingDiff;
  }

  // Check envVars - include if any variables are defined
  if (config.envVars && Object.keys(config.envVars).length > 0) {
    diff.envVars = config.envVars;
  }

  return Object.keys(diff).length > 0 ? diff : undefined;
}

/**
 * Merge partial config with defaults to get full config.
 */
export function mergeConfigWithDefaults(partial?: PartialConfig): PlaygroundConfig {
  if (!partial) return { ...DEFAULT_CONFIG };

  const config: PlaygroundConfig = {
    targets: { ...DEFAULT_CONFIG.targets },
    formatting: { ...DEFAULT_CONFIG.formatting },
    envVars: { ...DEFAULT_CONFIG.envVars },
  };

  // Merge targets
  if (partial.targets) {
    for (const [name, settings] of Object.entries(partial.targets) as [
      KnownTarget,
      Partial<TargetSettings>,
    ][]) {
      config.targets[name] = {
        ...config.targets[name],
        ...settings,
      };
    }
  }

  // Merge formatting
  if (partial.formatting) {
    config.formatting = {
      ...config.formatting,
      ...partial.formatting,
    };
  }

  // Merge envVars
  if (partial.envVars) {
    config.envVars = { ...partial.envVars };
  }

  return config;
}

/**
 * Encode playground state to a URL-safe compressed string.
 */
export function encodeState(
  files: FileState[],
  formatter?: KnownTarget,
  entry?: string,
  config?: PlaygroundConfig
): string {
  const state: ShareableState = {
    files: files.map((f) => ({ path: f.path, content: f.content })),
    entry: entry ?? files[0]?.path,
    chosen: entry !== undefined && entry === files[0]?.path ? true : undefined,
    formatter,
    config: config ? getConfigDiff(config) : undefined,
    version: CURRENT_VERSION,
  };

  const json = JSON.stringify(state);
  const compressed = LZString.compressToEncodedURIComponent(json);
  return compressed;
}

/**
 * Decode a compressed string back to playground state.
 */
export function decodeState(encoded: string): ShareableState | null {
  try {
    const json = LZString.decompressFromEncodedURIComponent(encoded);
    if (!json) return null;

    const state = JSON.parse(json) as ShareableState;

    // Validate structure
    if (!state.files || !Array.isArray(state.files)) {
      return null;
    }

    // Ensure all files have required fields
    for (const file of state.files) {
      if (typeof file.path !== 'string' || typeof file.content !== 'string') {
        return null;
      }
    }

    return state;
  } catch {
    return null;
  }
}

/** Links longer than this are cut by some chat and mail tools. */
export const LONG_LINK_LENGTH = 8000;

/**
 * The encoded state of an address. It is in the fragment, which is not sent to
 * the server. Older links, as the badges in the docs, have it in the query.
 */
export function getEncodedState(url: URL): string | null {
  return new URLSearchParams(url.hash.slice(1)).get('s') ?? url.searchParams.get('s');
}

function setEncodedState(url: URL, encoded: string, formatter?: KnownTarget): void {
  url.searchParams.delete('s');
  url.searchParams.delete('e');
  url.hash = `s=${encoded}`;
  if (formatter) {
    url.searchParams.set('f', formatter);
  }
}

/**
 * Generate a shareable URL from the current state.
 */
export function generateShareUrl(
  files: FileState[],
  formatter?: KnownTarget,
  entry?: string,
  config?: PlaygroundConfig
): string {
  const encoded = encodeState(files, formatter, entry, config);
  const url = new URL(window.location.href);
  setEncodedState(url, encoded, formatter);
  return url.toString();
}

/** A decoded link without the settings this playground cannot use. */
export interface LoadedState extends ShareableState {
  /** Names of the dropped settings, to tell the user */
  ignored: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type Check = (value: unknown) => boolean;

/** Keep the fields which have a check and pass it, report all others. */
function pickValid(
  value: unknown,
  checks: Record<string, Check>,
  prefix: string,
  ignored: string[]
): Record<string, unknown> {
  if (!isRecord(value)) {
    ignored.push(prefix);
    return {};
  }
  const result: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (Object.hasOwn(checks, key) && checks[key]!(field)) {
      result[key] = field;
    } else {
      ignored.push(`${prefix}.${key}`);
    }
  }
  return result;
}

function targetChecks(target: KnownTarget): Record<string, Check> {
  const { versions, versionAliases } = TARGET_DEFINITIONS[target];
  return {
    enabled: (v) => typeof v === 'boolean',
    version: (v) =>
      typeof v === 'string' && (Object.hasOwn(versions, v) || Object.hasOwn(versionAliases, v)),
    convention: (v) => v === 'markdown' || v === 'xml',
    rulesMode: (v) => v === 'monolith' || v === 'split',
  };
}

const FORMATTING_CHECKS: Record<string, Check> = {
  tabWidth: (v) => v === 2 || v === 4,
  proseWrap: (v) => v === 'always' || v === 'never' || v === 'preserve',
  printWidth: (v) => Number.isInteger(v) && (v as number) > 0,
};

function sanitizeTargets(value: Record<string, unknown>, ignored: string[]): object {
  const targets: Record<string, unknown> = {};
  for (const [name, settings] of Object.entries(value)) {
    if (isKnownTarget(name)) {
      targets[name] = pickValid(settings, targetChecks(name), `targets.${name}`, ignored);
    } else {
      ignored.push(`targets.${name}`);
    }
  }
  return targets;
}

/**
 * Drop the config values of a link which would break the page, for example
 * a target which was removed after the link was made.
 */
function sanitizeConfig(config: unknown, ignored: string[]): PartialConfig | undefined {
  if (config === undefined) return undefined;
  if (!isRecord(config)) {
    ignored.push('config');
    return undefined;
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (key === 'targets' && isRecord(value)) {
      result['targets'] = sanitizeTargets(value, ignored);
    } else if (key === 'formatting') {
      result['formatting'] = pickValid(value, FORMATTING_CHECKS, 'formatting', ignored);
    } else if (key === 'envVars' && isRecord(value)) {
      const names = Object.keys(value);
      const checks = Object.fromEntries(
        names.map((name) => [name, (v: unknown) => typeof v === 'string'])
      );
      result['envVars'] = pickValid(value, checks, 'envVars', ignored);
    } else {
      ignored.push(key);
    }
  }
  return result as PartialConfig;
}

/**
 * Drop what this playground cannot use from a decoded state.
 */
export function sanitizeState(state: ShareableState): LoadedState {
  const ignored: string[] = [];
  const config = sanitizeConfig(state.config, ignored);
  let { formatter } = state;
  if (formatter !== undefined && !isKnownTarget(formatter)) {
    ignored.push('formatter');
    formatter = undefined;
  }
  return { ...state, config, formatter, ignored };
}

/**
 * Load state from the current URL if present.
 */
export function loadStateFromUrl(): LoadedState | null {
  const url = new URL(window.location.href);
  const encoded = getEncodedState(url);

  if (!encoded) return null;

  const state = decodeState(encoded);
  if (!state) return null;

  const loaded = sanitizeState(state);

  // Override formatter if specified in URL and it's a known formatter
  const formatter = url.searchParams.get('f');
  if (formatter && isKnownTarget(formatter)) {
    loaded.formatter = formatter;
  }

  return loaded;
}

/**
 * Load example by ID from URL.
 */
export function getExampleIdFromUrl(): string | null {
  const url = new URL(window.location.href);
  return url.searchParams.get('e');
}

/**
 * Update the URL without reloading the page.
 */
export function updateUrlState(
  files: FileState[],
  formatter?: KnownTarget,
  entry?: string,
  config?: PlaygroundConfig
): void {
  const encoded = encodeState(files, formatter, entry, config);
  const url = new URL(window.location.href);
  // This also removes the example param of a state which was edited
  setEncodedState(url, encoded, formatter);

  window.history.replaceState(null, '', url.toString());
}

/**
 * Clear state from URL.
 */
export function clearUrlState(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('s');
  url.searchParams.delete('f');
  url.searchParams.delete('e');
  url.hash = '';
  window.history.replaceState(null, '', url.toString());
}

/**
 * What the user should know before sending a link to somebody.
 */
export function getShareWarnings(url: string, config: PlaygroundConfig): string[] {
  const warnings: string[] = [];
  if (Object.keys(config.envVars).length > 0) {
    warnings.push('The link holds the values of your environment variables. Do not share secrets.');
  }
  if (url.length > LONG_LINK_LENGTH) {
    warnings.push(
      `The link is ${url.length} characters long. Some chat and mail tools cut long links.`
    );
  }
  return warnings;
}

/**
 * Copy the share URL to clipboard.
 */
export async function copyShareUrl(
  files: FileState[],
  formatter?: KnownTarget,
  entry?: string,
  config?: PlaygroundConfig
): Promise<boolean> {
  try {
    const url = generateShareUrl(files, formatter, entry, config);
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}
