import type { PromptScriptConfig } from '@promptscript/core';
import type { ValidatorConfig, ValidatorTarget } from '@promptscript/validator';
import { parseTargetEntries, type ParsedTarget } from './target-config.js';

/**
 * Build the validator config of a command from the project config. Policies get
 * the `governance` and `releases` sections to check roles and environments.
 * A `skipPolicies` key under `validation` in `promptscript.yaml` is dropped:
 * only the `--skip-policies` flag of `prs validate` turns policies off.
 */
export function buildValidatorConfig(config: PromptScriptConfig): ValidatorConfig {
  const validator: ValidatorConfig = {
    ...config.validation,
    policies: config.policies,
    governance: config.governance,
    releases: config.releases,
    targets: validatorTargets(parseTargetEntries(config.targets)),
  };
  delete validator.skipPolicies;
  return validator;
}

/** The targets of the project in the form which the validator checks `onlyFor` lists with. */
export function validatorTargets(targets: readonly ParsedTarget[]): ValidatorTarget[] {
  return targets.map(({ name, config }) => ({ ...config, name }));
}
