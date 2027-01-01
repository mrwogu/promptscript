import type {
  CanonicalProgram,
  GovernanceConfig,
  Logger,
  ModelsConfig,
  OriginRecord,
  Program,
  SourceLocation,
  PolicyDefinition,
  Lockfile,
  ReleasesConfig,
  ValidationExclude,
} from '@promptscript/core';

/**
 * Severity level for validation messages.
 */
export type Severity = 'error' | 'warning' | 'info';

/**
 * A validation message produced by a rule.
 */
export interface ValidationMessage {
  /** Rule identifier (e.g., "PS001") */
  ruleId: string;
  /** Rule name (e.g., "required-meta-id") */
  ruleName: string;
  /** Message severity */
  severity: Severity;
  /** Human-readable message */
  message: string;
  /** Source location where the issue was found */
  location?: SourceLocation;
  /** Suggested fix */
  suggestion?: string;
  /**
   * What gets its text later in the value of the finding: `${` for an environment variable, or
   * the name of a parameter. The editor reads it, no report has this field.
   *
   * @internal
   */
  placeholders?: readonly string[];
}

/**
 * Result of validating an AST.
 */
export interface ValidationResult {
  /** True if no errors were found */
  valid: boolean;
  /** All error-level messages */
  errors: ValidationMessage[];
  /** All warning-level messages */
  warnings: ValidationMessage[];
  /** All info-level messages */
  infos: ValidationMessage[];
  /** All messages combined */
  all: ValidationMessage[];
}

/**
 * Context provided to validation rules.
 */
export interface RuleContext {
  /** The AST being validated */
  ast: Program;
  /** Where each file of the AST comes from, as the resolver recorded it */
  origins?: OriginRecord;
  /**
   * Immutable canonical AST for rules that need ordered entries or provenance.
   *
   * The legacy `ast` field remains during the compatibility window so existing
   * custom rules can migrate independently.
   */
  canonicalAst?: CanonicalProgram;
  /** Validator configuration */
  config: ValidatorConfig;
  /** Report a validation issue */
  report: (
    msg: Omit<ValidationMessage, 'ruleId' | 'ruleName' | 'severity'> & { severity?: Severity }
  ) => void;
}

/**
 * A validation rule definition.
 */
export interface ValidationRule {
  /** Unique rule identifier (e.g., "PS001") */
  id: string;
  /** Rule name (e.g., "required-meta-id") */
  name: string;
  /** Rule description */
  description: string;
  /** Default severity level */
  defaultSeverity: Severity;
  /** Validation function */
  validate: (ctx: RuleContext) => void;
}

/**
 * A target which the project compiles, with the filters of its config.
 */
export interface ValidatorTarget {
  /** Target name from promptscript.yaml */
  name: string;
  /** `includeSkills` of the target */
  includeSkills?: boolean | string[];
  /** `includeAgents` of the target */
  includeAgents?: boolean | string[];
  /** `excludeAgents` of the target */
  excludeAgents?: string[];
}

/**
 * What a release sets, apart from what the project has written.
 */
export interface ForcedRules {
  /** Names of the rules which are errors only because of the release */
  names: readonly string[];
  /**
   * The excludes of the project. In a release they do not cover the text of prompts, but still
   * the files next to a `SKILL.md`, which no bundle has.
   */
  excludes?: ValidationExclude[];
}

/**
 * Validator configuration options.
 */
export interface ValidatorConfig {
  /** Override severity for specific rules (rule name -> severity or 'off') */
  rules?: Record<string, Severity | 'off'>;
  /** List of guards that must be present in @guards block */
  requiredGuards?: string[];
  /**
   * The targets of the project, to check `onlyFor` lists. A compile of one target needs all of
   * them too. The compiler adds the targets which it compiles.
   */
  targets?: ValidatorTarget[];
  /** Patterns to block in content (strings are converted to RegExp) */
  blockedPatterns?: (string | RegExp)[];
  /** Array of rule names to disable */
  disableRules?: string[];
  /** Custom validation rules to add */
  customRules?: ValidationRule[];
  /** Logger for verbose/debug output */
  logger?: Logger;
  /** Policies for skill extensions and prompts */
  policies?: PolicyDefinition[];
  /** Skip policy evaluation */
  skipPolicies?: boolean;
  /** Lockfile for reference integrity checks */
  lockfile?: Lockfile;
  /** Set of resolved absolute paths that came from registry cache */
  registryReferences?: Set<string>;
  /** Canonical lock keys keyed by source file and declared reference */
  registryReferencePaths?: Map<string, Map<string, string>>;
  /** Skip reference integrity checks */
  ignoreHashes?: boolean;
  /**
   * Absolute path roots holding imported (registry cache, vendored) content.
   * Heuristic content rules skip text located under these roots by default.
   */
  externalRoots?: string[];
  /**
   * Scan imported content under externalRoots with heuristic rules anyway.
   * Concrete security findings (decoded payloads, suspicious URLs) always scan.
   * @default false
   */
  scanExternalContent?: boolean;
  /**
   * Rule exclusions for specific imports, bound to the commit pinned in the
   * lockfile. Declared by the consumer in promptscript.yaml; an imported file
   * can never mute its own scan.
   */
  excludes?: ValidationExclude[];
  /** Set for a release, which runs the security rules as errors */
  forcedRules?: ForcedRules;
  /**
   * Pattern sources exempt from blocked-patterns detection. A blocked pattern
   * is subtracted from the active set when its source text matches an entry
   * exactly.
   */
  allowedPatterns?: (string | RegExp)[];
  /**
   * Absolute roots holding imported content, keyed by import source and the
   * commit the lockfile pins for it. Computed by the compiler from the
   * lockfile (registry cache, vendor directory, reference roots).
   */
  importRoots?: ImportRoot[];
  /**
   * Model catalog settings from promptscript.yaml (`models`). Custom profiles
   * extend the catalog; `supported` enables model set checks.
   */
  models?: ModelsConfig;
  /**
   * Governance settings from promptscript.yaml (`governance`). Policies check
   * approval roles against it; PS047 runs only when it is set.
   */
  governance?: GovernanceConfig;
  /**
   * Release settings from promptscript.yaml (`releases`). Policies check their
   * `environments` against it.
   */
  releases?: ReleasesConfig;
}

/**
 * Root directory of imported content for one lockfile dependency.
 */
export interface ImportRoot {
  /** Normalized import key (matches promptscript.lock dependency keys) */
  import: string;
  /** Commit SHA the lockfile pins for the import */
  commit: string;
  /** Absolute path holding the import's resolved content */
  path: string;
}

/**
 * Options for standalone validate function.
 */
export interface ValidateOptions extends ValidatorConfig {
  /** Reuse an existing validator instance */
  validator?: Validator;
}

// Forward declare to avoid circular dependency
interface Validator {
  validate(ast: Program): ValidationResult;
}
