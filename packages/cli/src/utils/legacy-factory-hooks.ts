import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isPromptScriptHookCommand } from '../hooks/tool-configs/claude.js';
import { mergeGeneratedSettings } from './managed-output-cleanup.js';
import { unwrapFactoryHooks, wrapFactoryHooks } from './factory-hooks-shape.js';
import type { FormatterOutput } from '@promptscript/compiler';
import type { FactoryHooksFile, TargetConfig } from '@promptscript/core';
import { hookMarkerBelongsToBuild, parseHookOwnershipMarker } from '@promptscript/formatters';
import { jsonFileError, parseJsonText } from './json-error.js';

export interface LegacyFactoryMigrationResult {
  canonical: Record<string, unknown>;
  legacy: Record<string, unknown>;
  migrated: number;
  /** Legacy handlers dropped because `@hooks` already generates the same command. */
  duplicates: number;
  ambiguous: string[];
  changed: boolean;
}

export interface LegacyFactoryMigrationOptions {
  preserveInstalledHooks?: boolean;
  rejectMixedOwnership?: boolean;
  /** Build profile whose generated handlers this migration may drop. */
  buildName?: string;
  /** No other configured writer can write this Factory hook file. */
  soleWriter?: boolean;
  /** Hook names the active named build generates. */
  hookNames?: ReadonlySet<string>;
}

export interface LegacyFactoryMigrationPlan {
  settingsPath: string;
  hooksPath: string;
  expectedSettingsContent: string;
  migration: LegacyFactoryMigrationResult;
  /**
   * The generated `.factory/settings.json` keys were merged into
   * `migration.legacy`, so the migration writes settings.json in one step.
   */
  settingsFolded?: boolean;
}

export interface PrepareLegacyFactoryMigrationOptions {
  /** Factory target `hooksFile`; `settings.json` keeps hooks where they are. */
  hooksFile?: FactoryHooksFile;
  /** Build profile whose generated handlers this migration may drop. */
  buildName?: string;
  /** No other configured writer can write this Factory hook file. */
  soleWriter?: boolean;
}

/**
 * Factory hooks file of the compiled targets. `settings.json` wins when any
 * Factory target asks for it, so the legacy migration never moves those hooks.
 */
export function getFactoryHooksFile(
  targets: readonly { name: string; config?: TargetConfig }[]
): FactoryHooksFile {
  return targets.some(
    (target) => target.name === 'factory' && target.config?.hooksFile === 'settings.json'
  )
    ? 'settings.json'
    : 'hooks.json';
}

export async function prepareLegacyFactoryMigration(
  outputs: Map<string, FormatterOutput>,
  outputRoot: string,
  options: PrepareLegacyFactoryMigrationOptions = {}
): Promise<LegacyFactoryMigrationPlan | undefined> {
  // With hooksFile: settings.json the settings `hooks` key is the canonical place.
  if (options.hooksFile === 'settings.json') return undefined;
  const factoryOutput = outputs.get('.factory/hooks.json');
  const plan = await planLegacyFactoryHooksMigration(
    outputRoot,
    factoryOutput?.content,
    options.buildName,
    options.soleWriter
  );
  if (!plan) return undefined;
  if (plan.migration.ambiguous.length > 0) {
    throw new Error(
      `Cannot migrate legacy Factory hooks safely. Review these entries in ${plan.settingsPath}: ` +
        plan.migration.ambiguous.join(', ')
    );
  }
  if (!plan.migration.changed) return undefined;

  const content = JSON.stringify(plan.migration.canonical, null, 2) + '\n';
  if (factoryOutput) {
    factoryOutput.content = content;
  } else {
    outputs.set('.factory/hooks.json', {
      path: '.factory/hooks.json',
      content,
    });
  }

  // Settings keys generated for the same file must land together with the
  // migration rewrite; a separate write would race with it.
  const settingsOutput = outputs.get('.factory/settings.json');
  if (settingsOutput) {
    const generated = parseJsonObject(settingsOutput.content, 'generated .factory/settings.json');
    plan.migration.legacy = mergeGeneratedSettings(
      '.factory/settings.json',
      plan.migration.legacy,
      generated
    );
    settingsOutput.content = JSON.stringify(plan.migration.legacy, null, 2) + '\n';
    plan.settingsFolded = true;
  }
  return plan;
}

const LEGACY_EVENT_NAMES: Readonly<Record<string, string>> = {
  PreToolUse: 'PreToolUse',
  preToolUse: 'PreToolUse',
  'pre-tool-use': 'PreToolUse',
  PostToolUse: 'PostToolUse',
  postToolUse: 'PostToolUse',
  'post-tool-use': 'PostToolUse',
  SessionStart: 'SessionStart',
  sessionStart: 'SessionStart',
  'session-start': 'SessionStart',
  Setup: 'Setup',
  setup: 'Setup',
  Notification: 'Notification',
  notification: 'Notification',
  Stop: 'Stop',
  stop: 'Stop',
};
const LEGACY_ENTRY_FIELDS = new Set(['matcher', 'commandRegex', 'hooks']);
const LEGACY_HANDLER_FIELDS = new Set(['type', 'command', 'timeout', 'statusMessage']);

/**
 * Detect a legacy `.factory/settings.json` that still carries a `hooks` key.
 *
 * PromptScript versions before 1.16 wrote language-level `@hooks` into
 * `.factory/settings.json`. Factory falls back to that file when
 * `.factory/hooks.json` is absent, so a stale `hooks` section silently
 * reactivates old commands. Fully PromptScript-owned hook files (including
 * legacy CLI-installed commands) are managed elsewhere and do not need this
 * warning.
 *
 * Returns the absolute settings path when a non-owned `hooks` key is present
 * and `.factory/hooks.json` is absent (only then does the legacy section
 * actually take effect), or undefined when there is nothing to migrate.
 */
export async function detectLegacyFactorySettingsHooks(
  outputRoot: string,
  includeOwned = false
): Promise<string | undefined> {
  const hooksPath = resolve(outputRoot, '.factory', 'hooks.json');
  try {
    await readFile(hooksPath, 'utf-8');
    // hooks.json exists - Factory ignores the legacy settings.json fallback.
    return undefined;
  } catch {
    // hooks.json absent - legacy settings hooks would take effect.
  }

  const settingsPath = resolve(outputRoot, '.factory', 'settings.json');

  let content: string;
  try {
    content = await readFile(settingsPath, 'utf-8');
  } catch {
    return undefined;
  }

  let parsed: unknown;
  try {
    parsed = parseJsonText(content);
  } catch {
    return undefined;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }
  const hooks = (parsed as Record<string, unknown>)['hooks'];
  if (hooks === undefined || isAbsentHooks(hooks)) {
    return undefined;
  }
  if (!includeOwned && hasOnlyOwnedLegacyFactoryHooks(hooks)) {
    return undefined;
  }

  return settingsPath;
}

function isAbsentHooks(hooks: unknown): boolean {
  if (hooks === null) return true;
  const events = Object.values(getObject(hooks) ?? {});
  return events.length > 0 && events.every((value) => value === null);
}

function hasOnlyOwnedLegacyFactoryHooks(value: unknown): boolean {
  const scan = (current: unknown): { found: boolean; valid: boolean } => {
    if (Array.isArray(current)) {
      return current.reduce(
        (result, item) => {
          const itemScan = scan(item);
          return {
            found: result.found || itemScan.found,
            valid: result.valid && itemScan.valid,
          };
        },
        { found: false, valid: true }
      );
    }
    if (typeof current !== 'object' || current === null) {
      return { found: false, valid: true };
    }

    const object = current as Record<string, unknown>;
    if (typeof object['command'] === 'string') {
      return {
        found: true,
        valid:
          isPromptScriptHookCommand(object['command']) ||
          parseHookOwnershipMarker(object['command']) !== undefined,
      };
    }
    return scan(Object.values(object));
  };

  const result = scan(value);
  return result.found && result.valid;
}

/**
 * Move unowned legacy Factory hook entries into the canonical hooks file.
 *
 * The migration is deliberately all-or-nothing for user entries. Unknown event
 * names or malformed hook arrays are left in settings.json and reported as
 * ambiguous so a partial migration cannot silently disable a user's hook.
 */
export function migrateLegacyFactoryHooks(
  legacy: Record<string, unknown>,
  canonical: Record<string, unknown>,
  options: LegacyFactoryMigrationOptions = {}
): LegacyFactoryMigrationResult {
  const legacyHooksValue = legacy['hooks'];
  if (legacyHooksValue === undefined || legacyHooksValue === null) {
    return { canonical, legacy, migrated: 0, duplicates: 0, ambiguous: [], changed: false };
  }
  const legacyHooks = getObject(legacyHooksValue);
  if (!legacyHooks) {
    return {
      canonical,
      legacy,
      migrated: 0,
      duplicates: 0,
      ambiguous: ['hooks'],
      changed: false,
    };
  }

  // A null event counts as absent, and a file which holds nothing else is left alone
  const legacyEvents = Object.entries(legacyHooks).filter(([, value]) => value !== null);
  if (legacyEvents.length === 0 && Object.keys(legacyHooks).length > 0) {
    return { canonical, legacy, migrated: 0, duplicates: 0, ambiguous: [], changed: false };
  }

  const canonicalHooksValue = canonical['hooks'] ?? {};
  const canonicalHooks = getObject(canonicalHooksValue);
  if (!canonicalHooks) {
    return {
      canonical,
      legacy,
      migrated: 0,
      duplicates: 0,
      ambiguous: ['canonical.hooks'],
      changed: false,
    };
  }
  const malformedCanonicalEvents = Object.entries(canonicalHooks)
    .filter(([, value]) => value !== null && !Array.isArray(value))
    .map(([eventName]) => `canonical.hooks.${eventName}`);
  if (malformedCanonicalEvents.length > 0) {
    return {
      canonical,
      legacy,
      migrated: 0,
      duplicates: 0,
      ambiguous: malformedCanonicalEvents,
      changed: false,
    };
  }
  const migratedByEvent: Record<string, unknown[]> = {};
  const remainingLegacyHooks: Record<string, unknown> = {};
  const ambiguous: string[] = [];
  let migrated = 0;
  let duplicates = 0;

  for (const [eventName, value] of legacyEvents) {
    const nativeEvent = LEGACY_EVENT_NAMES[eventName];
    const entries = Array.isArray(value) ? value : undefined;
    if (!nativeEvent || !entries) {
      ambiguous.push(`hooks.${eventName}`);
      remainingLegacyHooks[eventName] = value;
      continue;
    }

    for (const [index, entry] of entries.entries()) {
      const migration = splitLegacyEntry(entry, options);
      if (migration.ambiguous) {
        ambiguous.push(`hooks.${eventName}[${index}]`);
        continue;
      }
      if (migration.userEntry !== undefined) {
        const canonicalEntries = canonicalHooks[nativeEvent] as unknown[] | undefined;
        const deduplicated = dropGeneratedDuplicates(migration.userEntry, canonicalEntries ?? []);
        duplicates += deduplicated.dropped;
        if (deduplicated.entry === undefined) continue;
        const target = migratedByEvent[nativeEvent] ?? [];
        target.push(deduplicated.entry);
        migratedByEvent[nativeEvent] = target;
        migrated++;
      }
    }
  }

  if (ambiguous.length > 0) {
    return { canonical, legacy, migrated: 0, duplicates: 0, ambiguous, changed: false };
  }

  const mergedHooks: Record<string, unknown> = { ...canonicalHooks };
  for (const [eventName, entries] of Object.entries(migratedByEvent)) {
    const existingValue = mergedHooks[eventName];
    const existing = Array.isArray(existingValue) ? existingValue : [];
    mergedHooks[eventName] = appendUnique(existing, entries);
  }

  const nextLegacy = { ...legacy };
  if (Object.keys(remainingLegacyHooks).length === 0) {
    delete nextLegacy['hooks'];
  } else {
    nextLegacy['hooks'] = remainingLegacyHooks;
  }

  const nextCanonical = { ...canonical, hooks: mergedHooks };
  return {
    canonical: nextCanonical,
    legacy: nextLegacy,
    migrated,
    duplicates,
    ambiguous,
    changed:
      migrated > 0 ||
      JSON.stringify(nextLegacy) !== JSON.stringify(legacy) ||
      JSON.stringify(nextCanonical) !== JSON.stringify(canonical),
  };
}

export async function planLegacyFactoryHooksMigration(
  outputRoot: string,
  generatedCanonicalContent?: string,
  buildName?: string,
  soleWriter = false
): Promise<LegacyFactoryMigrationPlan | undefined> {
  const hooksPath = resolve(outputRoot, '.factory', 'hooks.json');
  try {
    await readFile(hooksPath, 'utf-8');
    return undefined;
  } catch (error) {
    if (!isFileNotFound(error)) throw error;
  }

  const settingsPath = resolve(outputRoot, '.factory', 'settings.json');
  let expectedSettingsContent: string;
  try {
    expectedSettingsContent = await readFile(settingsPath, 'utf-8');
  } catch (error) {
    if (isFileNotFound(error)) return undefined;
    throw error;
  }

  const legacy = parseJsonObject(expectedSettingsContent, settingsPath);
  if (!Object.prototype.hasOwnProperty.call(legacy, 'hooks')) return undefined;
  const canonical =
    generatedCanonicalContent === undefined
      ? {}
      : wrapFactoryHooks(
          parseJsonObject(generatedCanonicalContent, 'generated .factory/hooks.json')
        );
  const migration = migrateLegacyFactoryHooks(legacy, canonical, {
    preserveInstalledHooks: true,
    rejectMixedOwnership: true,
    buildName,
    soleWriter,
    hookNames: generatedHookNames(generatedCanonicalContent),
  });
  return {
    settingsPath,
    hooksPath,
    expectedSettingsContent,
    // The plan carries hooks.json in its on-disk shape, a bare event map.
    migration: { ...migration, canonical: unwrapFactoryHooks(migration.canonical) },
  };
}

function splitLegacyEntry(
  entry: unknown,
  options: LegacyFactoryMigrationOptions
): { userEntry?: unknown; ambiguous: boolean } {
  const object = getObject(entry);
  if (!object) return { ambiguous: true };

  const handlers = object['hooks'];
  if (!Array.isArray(handlers)) {
    if (isGeneratedCommandObject(object, options)) return { ambiguous: false };
    if (isForeignGeneratedCommandObject(object, options)) {
      return { userEntry: object, ambiguous: false };
    }
    if (options.preserveInstalledHooks && isInstalledCommandObject(object)) {
      return { userEntry: object, ambiguous: false };
    }
    return isInstalledCommandObject(object) ? { ambiguous: false } : { ambiguous: true };
  }
  if (!hasOnlyFields(object, LEGACY_ENTRY_FIELDS)) return { ambiguous: true };
  if (object['matcher'] !== undefined && typeof object['matcher'] !== 'string') {
    return { ambiguous: true };
  }
  if (object['commandRegex'] !== undefined && typeof object['commandRegex'] !== 'string') {
    return { ambiguous: true };
  }
  if (handlers.length === 0) return { ambiguous: true };

  const generatedHandlers = handlers.filter((handler) => isGeneratedCommandObject(handler, options));
  const foreignHandlers = handlers.filter((handler) =>
    isForeignGeneratedCommandObject(handler, options)
  );
  const installedHandlers = handlers.filter(isInstalledCommandObject);
  const userHandlers = handlers.filter(
    (handler) =>
      !isGeneratedCommandObject(handler, options) &&
      !isForeignGeneratedCommandObject(handler, options) &&
      !isInstalledCommandObject(handler) &&
      isCommandObject(handler)
  );
  const hasAmbiguousHandler = handlers.some((handler) => !isCommandObject(handler));
  if (hasAmbiguousHandler) return { ambiguous: true };
  if (
    options.rejectMixedOwnership &&
    ((generatedHandlers.length > 0 && installedHandlers.length + userHandlers.length > 0) ||
      (installedHandlers.length > 0 && userHandlers.length > 0))
  ) {
    return { ambiguous: true };
  }
  const migratedHandlers = handlers.filter(
    (handler) =>
      userHandlers.includes(handler) ||
      foreignHandlers.includes(handler) ||
      (options.preserveInstalledHooks && installedHandlers.includes(handler))
  );
  if (migratedHandlers.length === 0) return { ambiguous: false };

  return {
    userEntry: { ...object, hooks: migratedHandlers },
    ambiguous: false,
  };
}

const GENERATED_MARKER = '# promptscript-generated:';
const FACTORY_ROOT_GUARD_PREFIX = 'if [ -z "${FACTORY_PROJECT_DIR:-}" ]; then ';
const MATCH_ALL = new Set(['', '*', '.*']);

/**
 * Drop legacy handlers that `@hooks` already generates for the same event.
 *
 * A project moving to PromptScript often keeps its hand-written hooks in
 * settings.json and declares the same hooks in `@hooks`. Without this the
 * migration copies the hand-written handler next to the generated one and
 * Factory runs the hook twice. A handler is a duplicate when the matcher is
 * the same and its command equals a generated command without the ownership
 * marker and the project-root guard.
 */
function dropGeneratedDuplicates(
  entry: unknown,
  canonicalEntries: unknown[]
): { entry?: unknown; dropped: number } {
  const object = getObject(entry);
  const handlers = object?.['hooks'];
  if (!object || !Array.isArray(handlers)) return { entry, dropped: 0 };

  const generatedCommands = collectGeneratedCommands(object, canonicalEntries);
  if (generatedCommands.size === 0) return { entry, dropped: 0 };

  const kept = handlers.filter((handler) => {
    const command = getObject(handler)?.['command'];
    return typeof command !== 'string' || !generatedCommands.has(command.trim());
  });
  const dropped = handlers.length - kept.length;
  if (dropped === 0) return { entry, dropped: 0 };
  return kept.length === 0 ? { dropped } : { entry: { ...object, hooks: kept }, dropped };
}

/** Generated commands of canonical entries with the same matcher and command regex. */
function collectGeneratedCommands(
  legacyEntry: Record<string, unknown>,
  canonicalEntries: unknown[]
): Set<string> {
  const matcher = normalizeMatcher(legacyEntry['matcher']);
  const commands = new Set<string>();
  for (const canonicalEntry of canonicalEntries) {
    const canonicalObject = getObject(canonicalEntry);
    const canonicalHandlers = canonicalObject?.['hooks'];
    if (
      !canonicalObject ||
      !Array.isArray(canonicalHandlers) ||
      normalizeMatcher(canonicalObject['matcher']) !== matcher ||
      canonicalObject['commandRegex'] !== legacyEntry['commandRegex']
    ) {
      continue;
    }
    for (const handler of canonicalHandlers.filter((candidate) => {
      const command = getObject(candidate)?.['command'];
      return typeof command === 'string' && parseHookOwnershipMarker(command) !== undefined;
    })) {
      commands.add(stripGeneratedWrapping(String(getObject(handler)?.['command'])));
    }
  }
  return commands;
}

function normalizeMatcher(value: unknown): unknown {
  return value === undefined || (typeof value === 'string' && MATCH_ALL.has(value)) ? '*' : value;
}

function stripGeneratedWrapping(command: string): string {
  // Callers pass generated commands only, so the marker is the last token.
  const markerStart = command.lastIndexOf(GENERATED_MARKER);
  let stripped = (markerStart === -1 ? command : command.slice(0, markerStart)).trim();
  if (stripped.startsWith(FACTORY_ROOT_GUARD_PREFIX)) {
    const guardEnd = stripped.indexOf('; fi; ');
    if (guardEnd !== -1) stripped = stripped.slice(guardEnd + '; fi; '.length);
  }
  return stripped.trim();
}

function appendUnique(existing: unknown[], additions: unknown[]): unknown[] {
  const result = [...existing];
  for (const addition of additions) {
    const serialized = stableSerialize(addition);
    if (!result.some((item) => stableSerialize(item) === serialized)) result.push(addition);
  }
  return result;
}

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableSerialize(object[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? String(value);
}

function isCommandObject(value: unknown): boolean {
  const object = getObject(value);
  if (
    !object ||
    object['type'] !== 'command' ||
    typeof object['command'] !== 'string' ||
    object['command'].trim().length === 0 ||
    !hasOnlyFields(object, LEGACY_HANDLER_FIELDS)
  ) {
    return false;
  }
  const timeout = object['timeout'];
  if (timeout !== undefined && (typeof timeout !== 'number' || !Number.isFinite(timeout))) {
    return false;
  }
  return object['statusMessage'] === undefined || typeof object['statusMessage'] === 'string';
}

function generatedHookNames(content: string | undefined): Set<string> {
  const names = new Set<string>();
  if (content === undefined) return names;
  for (const match of content.matchAll(
    /# promptscript-generated:(?:build:[^:\s]+:)?([A-Za-z0-9._-]+)/g
  )) {
    names.add(match[1]!);
  }
  return names;
}

function claimsLegacyHook(
  command: string,
  options: Pick<LegacyFactoryMigrationOptions, 'buildName' | 'soleWriter' | 'hookNames'>
): boolean {
  if (hookMarkerBelongsToBuild(command, options.buildName)) return true;
  if (options.buildName === undefined) return false;
  const parsed = parseHookOwnershipMarker(command);
  if (!parsed || parsed.buildName !== undefined) return false;
  return options.soleWriter === true || options.hookNames?.has(parsed.hookId) === true;
}

function isGeneratedCommandObject(value: unknown, options: LegacyFactoryMigrationOptions): boolean {
  const object = getObject(value);
  return (
    typeof object?.['command'] === 'string' &&
    isCommandObject(object) &&
    claimsLegacyHook(object['command'], options)
  );
}

/** A generated handler of another build, or of a top-level compile, which this run must keep. */
function isForeignGeneratedCommandObject(
  value: unknown,
  options: LegacyFactoryMigrationOptions
): boolean {
  const object = getObject(value);
  return (
    typeof object?.['command'] === 'string' &&
    isCommandObject(object) &&
    parseHookOwnershipMarker(object['command']) !== undefined &&
    !claimsLegacyHook(object['command'], options)
  );
}

function isInstalledCommandObject(value: unknown): boolean {
  const object = getObject(value);
  return (
    typeof object?.['command'] === 'string' &&
    isCommandObject(object) &&
    parseHookOwnershipMarker(object['command']) === undefined &&
    isPromptScriptHookCommand(object['command'])
  );
}

function parseJsonObject(content: string, path: string): Record<string, unknown> {
  try {
    const parsed = parseJsonText(content);
    const object = getObject(parsed);
    if (!object) throw new Error('expected a JSON object');
    return object;
  } catch (error) {
    throw jsonFileError(`Failed to parse Factory hooks file ${path}`, error);
  }
}

function isFileNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    String(error.code) === 'ENOENT'
  );
}

function hasOnlyFields(object: Record<string, unknown>, fields: ReadonlySet<string>): boolean {
  return Object.keys(object).every((key) => fields.has(key));
}

function getObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
