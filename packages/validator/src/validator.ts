import {
  isCanonicalProgram,
  noopLogger,
  normalizeProgram,
  toLegacyProgram,
  type CanonicalProgram,
  type Logger,
  type OriginRecord,
  type ProgramInput,
} from '@promptscript/core';
import type {
  ValidationRule,
  ValidatorConfig,
  ValidationResult,
  ValidationMessage,
  Severity,
  RuleContext,
} from './types.js';
import { allRules } from './rules/index.js';

/**
 * AST validator for PromptScript files.
 *
 * Validates resolved AST for semantic correctness and compliance.
 *
 * @example
 * ```typescript
 * import { Validator } from '@promptscript/validator';
 *
 * const validator = new Validator({
 *   requiredGuards: ['@core/guards/compliance'],
 *   rules: { 'empty-block': 'warning' },
 * });
 *
 * const result = validator.validate(ast);
 * if (!result.valid) {
 *   for (const err of result.errors) {
 *     console.error(`${err.ruleId}: ${err.message}`);
 *   }
 * }
 * ```
 */
export class Validator {
  private rules: ValidationRule[];
  private config: ValidatorConfig;
  private disabledRules: Set<string>;
  private logger: Logger;

  /**
   * Create a new validator instance.
   *
   * @param config - Validator configuration
   */
  constructor(config: ValidatorConfig = {}) {
    this.config = config;
    this.rules = [...allRules];
    this.disabledRules = new Set(config.disableRules ?? []);
    this.logger = config.logger ?? noopLogger;

    // Add custom rules if provided
    if (config.customRules) {
      for (const rule of config.customRules) {
        this.rules.push(rule);
      }
    }

    this.logger.debug(`Validator initialized with ${this.rules.length} rules`);
  }

  /**
   * Update validator configuration after construction.
   * Allows the compiler to inject runtime data (registry references, lockfile, etc.)
   * that becomes available only after resolution.
   */
  updateConfig(partial: Partial<ValidatorConfig>): void {
    this.config = { ...this.config, ...partial };
    // Update disabled rules if changed
    if (partial.disableRules) {
      this.disabledRules = new Set(partial.disableRules);
    }
  }

  /**
   * Validate an AST.
   *
   * @param ast - The resolved AST to validate
   * @param origins - Where each file of the AST comes from, which the policies read. Without
   *   it every path is taken as a virtual one
   * @returns Validation result with all messages
   */
  validate(input: ProgramInput, origins?: OriginRecord): ValidationResult {
    const canonicalAst: CanonicalProgram = isCanonicalProgram(input)
      ? input
      : normalizeProgram(input);
    const ast = toLegacyProgram(canonicalAst, { preserveCanonicalBody: true });
    const messages: ValidationMessage[] = [];
    const activeRules = this.rules.filter(
      (r) => !this.disabledRules.has(r.name) && !this.disabledRules.has(r.id)
    );

    this.logger.verbose(`Running ${activeRules.length} validation rules`);

    for (const rule of this.rules) {
      // Skip if rule is disabled via disableRules
      if (this.disabledRules.has(rule.name) || this.disabledRules.has(rule.id)) {
        this.logger.debug(`Skipping disabled rule: ${rule.name}`);
        continue;
      }

      // Determine the severity for this rule
      const configuredSeverity = this.config.rules?.[rule.name];
      const severity: Severity | 'off' = configuredSeverity ?? rule.defaultSeverity;

      // Skip if rule is turned off
      if (severity === 'off') {
        this.logger.debug(`Skipping off rule: ${rule.name}`);
        continue;
      }

      this.logger.debug(`Running rule: ${rule.name} (${severity})`);

      // Create rule context
      const ctx: RuleContext = {
        ast,
        origins,
        canonicalAst,
        config: this.config,
        report: (msg) => {
          messages.push({
            ruleId: rule.id,
            ruleName: rule.name,
            severity,
            ...msg,
          });
        },
      };

      // Run the rule
      rule.validate(ctx);
    }

    // Categorize messages
    const errors = messages.filter((m) => m.severity === 'error');
    const warnings = messages.filter((m) => m.severity === 'warning');
    const infos = messages.filter((m) => m.severity === 'info');

    if (errors.length > 0 || warnings.length > 0) {
      this.logger.verbose(`Validation: ${errors.length} error(s), ${warnings.length} warning(s)`);
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      infos,
      all: messages,
    };
  }

  /**
   * Add a custom validation rule.
   *
   * @param rule - The rule to add
   */
  addRule(rule: ValidationRule): void {
    this.rules.push(rule);
  }

  /**
   * Remove a validation rule by name or id.
   *
   * @param ruleNameOrId - The rule name or id to remove
   * @returns True if the rule was found and removed
   */
  removeRule(ruleNameOrId: string): boolean {
    const index = this.rules.findIndex((r) => r.name === ruleNameOrId || r.id === ruleNameOrId);
    if (index !== -1) {
      this.rules.splice(index, 1);
      return true;
    }
    return false;
  }

  /**
   * Get the current configuration.
   */
  getConfig(): ValidatorConfig {
    return { ...this.config };
  }

  /**
   * Get all registered rules.
   */
  getRules(): ValidationRule[] {
    return [...this.rules];
  }
}

/**
 * Create a validator with default configuration.
 */
export function createValidator(config?: ValidatorConfig): Validator {
  return new Validator(config);
}
