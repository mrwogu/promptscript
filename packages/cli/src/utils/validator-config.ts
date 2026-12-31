import type { PromptScriptConfig } from '@promptscript/core';
import type { ValidatorConfig, ValidatorTarget } from '@promptscript/validator';
import { getEntryTargets } from './build-profile.js';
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
    entry === undefined ? parseTargetEntries(config.targets) : getEntryTargets(config, entry);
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

/** The targets of the project in the form which the validator checks `onlyFor` lists with. */
export function validatorTargets(targets: readonly ParsedTarget[]): ValidatorTarget[] {
  return targets.map(({ name, config }) => ({ ...config, name }));
}
