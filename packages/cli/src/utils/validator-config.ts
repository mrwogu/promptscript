import {
  portableRealpathSync,
  type BuildProfileConfig,
  type PromptScriptConfig,
} from '@promptscript/core';
import type { ValidatorConfig, ValidatorTarget } from '@promptscript/validator';
import { resolveProjectPath } from './project-config.js';
import { parseTargetEntries, type ParsedTarget } from './target-config.js';

/**
 * Build the validator config of a command from the project config. Policies get
 * the `governance` and `releases` sections to check roles and environments.
 * A `skipPolicies` key under `validation` in `promptscript.yaml` is dropped:
 * only the `--skip-policies` flag of `prs validate` turns policies off.
 *
 * @param entry - The entry file to check, for the targets of the builds which compile it
 */
export function buildValidatorConfig(config: PromptScriptConfig, entry?: string): ValidatorConfig {
  const targets =
    entry === undefined ? readableTargets(config.targets) : getEntryTargets(config, entry);
  const validator: ValidatorConfig = {
    ...config.validation,
    policies: config.policies,
    governance: config.governance,
    releases: config.releases,
    targets: validatorTargets(targets),
  };
  delete validator.skipPolicies;
  return validator;
}

/** The targets of a list. An unreadable list gives none, `prs check` and the compile report it. */
function readableTargets(targets: unknown): ParsedTarget[] {
  try {
    return parseTargetEntries(targets);
  } catch {
    return [];
  }
}

/** The file of an entry path. Two spellings of one file, such as one over a link, are equal. */
function entryFile(path: string): string {
  const file = resolveProjectPath(process.cwd(), path);
  try {
    return portableRealpathSync(file);
  } catch {
    return file;
  }
}

/**
 * The targets which an entry file is compiled for, by the top level of the config and by each
 * build with this entry. A file which no build has gets the targets of the top level. Only the
 * checks of `onlyFor` lists read them, so a mistake in the config is no error here.
 */
function getEntryTargets(config: PromptScriptConfig, entry: string): ParsedTarget[] {
  const file = entryFile(entry);
  const configured: unknown = config.input?.entry;
  const defaultEntry =
    typeof configured === 'string' && configured.trim() !== ''
      ? configured
      : '.promptscript/project.prs';
  const isEntry = (path: unknown): boolean => typeof path === 'string' && entryFile(path) === file;

  const lists: unknown[] = isEntry(defaultEntry) ? [config.targets] : [];
  for (const profile of Object.values<BuildProfileConfig | null>(config.builds ?? {})) {
    if (isEntry(profile?.entry ?? defaultEntry)) lists.push(profile?.targets ?? config.targets);
  }
  const targets = (lists.length > 0 ? lists : [config.targets]).flatMap(readableTargets);
  return [...new Map(targets.map((target) => [JSON.stringify(target), target])).values()];
}

/** The targets of the project in the form which the validator checks `onlyFor` lists with. */
export function validatorTargets(targets: readonly ParsedTarget[]): ValidatorTarget[] {
  return targets.map(({ name, config }) => ({ ...config, name }));
}
