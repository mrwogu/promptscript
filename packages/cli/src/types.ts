/**
 * Options for the init command.
 */
export interface InitOptions {
  /** Team namespace */
  team?: string;
  /** Project name (overrides auto-detection) */
  name?: string;
  /** Inheritance path (e.g., @company/team) */
  inherit?: string;
  /** Registry path or URL */
  registry?: string;
  /** Target AI tools */
  targets?: string[];
  /** Interactive mode (prompts for all options) */
  interactive?: boolean;
  /** Skip prompts, use defaults */
  yes?: boolean;
  /** Force reinitialize even if already initialized */
  force?: boolean;
  /** Install migration skill for AI-assisted migration */
  migrate?: boolean;
  /** Non-interactive static import of detected files (--auto-import) */
  autoImport?: boolean;
  /** Create backup before migration */
  backup?: boolean;
  /** Preview planned files without writing */
  dryRun?: boolean;
  /**
   * Install auto-compile hooks for selected targets.
   * Defaults to `true`; pass `--no-hooks` on the CLI to opt out.
   */
  hooks?: boolean;
  /** Internal: force migrate flow (used by prs migrate) */
  _forceMigrate?: boolean;
  /** Internal: force LLM flow (used by prs migrate --llm) */
  _forceLlm?: boolean;
  /** Internal: specific files to migrate (used by prs migrate --files) */
  _migrateFiles?: string[];
  /** Internal: leave out skills, agents, servers and targets of another rules tool */
  _migrateRulesOnly?: boolean;
}

/**
 * Options for the migrate command.
 */
export interface MigrateOptions {
  static?: boolean;
  llm?: boolean;
  files?: string[];
  targets?: string[];
  backup?: boolean;
  force?: boolean;
  dryRun?: boolean;
}

/**
 * Options for the compile command.
 */
export interface CompileOptions {
  /** Named build profile from config.builds */
  build?: string;
  /** Compile all named build profiles in deterministic key order */
  allBuilds?: boolean;
  /** Specific target to compile (github, claude, cursor) */
  target?: string;
  /** Output format (github, claude, cursor) - alias for target */
  format?: string;
  /** Compile all configured targets */
  all?: boolean;
  /** Watch mode for continuous compilation */
  watch?: boolean;
  /** Output directory */
  output?: string;
  /**
   * Compile only selected resource kinds (agents, skills, commands, mcp,
   * hooks, plugins, main). Omits unselected resources and, without `main`,
   * all root instruction files.
   */
  resources?: string[];
  /** Preview changes without writing files */
  dryRun?: boolean;
  /**
   * Write nothing and exit 1 when generated files are out of date: files to
   * write or change, and stale generated files to remove.
   */
  check?: boolean;
  /** Migrate unambiguous legacy Factory settings hooks during compilation */
  migrateFactoryHooks?: boolean;
  /** Registry path or URL (overrides config) */
  registry?: string;
  /** Path to custom config file */
  config?: string;
  /** Force overwrite existing files without prompts */
  force?: boolean;
  /** Treat output path conflicts as errors */
  strict?: boolean;
  /** Skip reference integrity hash verification */
  ignoreHashes?: boolean;
  /** Working directory (project root) */
  cwd?: string;
}

/**
 * Options for the validate command.
 */
export interface ValidateOptions {
  /** Specific PromptScript files to validate */
  files?: string[];
  /** Treat warnings as errors */
  strict?: boolean;
  /** Output format: text or json, anything else is rejected */
  format?: string;
  /** Auto-fix syntax version issues */
  fix?: boolean;
  /** Skip policy evaluation */
  skipPolicies?: boolean;
  /** Skip reference integrity checks (disables PS031) */
  ignoreHashes?: boolean;
}

/**
 * Options for the fmt command.
 */
export interface FmtOptions {
  /** Files or directories to format (defaults to .promptscript) */
  paths?: string[];
  /** Write nothing, exit 1 if any file would change */
  check?: boolean;
}

/**
 * Options for the pull command.
 */
export interface PullOptions {
  /** Force overwrite local files */
  force?: boolean;
  /** Preview changes without pulling */
  dryRun?: boolean;
  /** Git branch to pull from */
  branch?: string;
  /** Git tag to pull from */
  tag?: string;
  /** Git commit hash to pull from */
  commit?: string;
  /** Force refresh/re-fetch from remote registry */
  refresh?: boolean;
}

/**
 * Options for the diff command.
 */
export interface DiffOptions {
  /** Named build profile from config.builds */
  build?: string;
  /** Specific target to diff */
  target?: string;
  /** Output format */
  format?: 'text' | 'json';
  /** Show diff for all targets at once */
  all?: boolean;
  /** Show full diff without truncation */
  full?: boolean;
  /** Exit with code 1 when a generated file is out of date */
  check?: boolean;
  /** Include canonical output content in JSON reports */
  includeContent?: boolean;
  /** False with --no-pager (like git --no-pager) */
  pager?: boolean;
  /** Force colored output */
  color?: boolean;
}

/**
 * Options for the check command.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface CheckOptions {}

/**
 * Options for the registry init command.
 */
export interface RegistryInitOptions {
  /** Registry name */
  name?: string;
  /** Registry description */
  description?: string;
  /** Namespace names to create */
  namespaces?: string[];
  /** Skip prompts, use defaults */
  yes?: boolean;
  /** Output directory */
  output?: string;
  /** Whether to seed with starter configs (default true) */
  seed?: boolean;
  /** Force overwrite existing files */
  force?: boolean;
}

/**
 * Options for the registry validate command.
 */
export interface RegistryValidateOptions {
  /** Treat warnings as errors */
  strict?: boolean;
  /** Output format */
  format?: 'text' | 'json';
}

/**
 * Options for the registry publish command.
 */
export interface RegistryPublishOptions {
  /** Preview what would be published */
  dryRun?: boolean;
  /** Skip validation */
  force?: boolean;
  /** Git commit message */
  message?: string;
  /** Git tag for release */
  tag?: string;
}

/**
 * Options for the registry list command.
 */
export interface RegistryListOptions {
  /** Filter aliases by configuration source */
  source?: 'all' | 'global' | 'project';
  /** Output format */
  format?: 'text' | 'json';
}

/**
 * Options for the registry add command.
 */
export interface RegistryAddOptions {
  /** Add to global user config instead of project config */
  global?: boolean;
}

/**
 * Options for the lock command.
 */
export interface LockOptions {
  /** Preview without writing lockfile */
  dryRun?: boolean;
  /** Re-resolve remote commits even when pins exist */
  update?: boolean;
  /** Limit forced resolution to matching dependency URLs */
  updatePackage?: string;
  /** Internal command context for user-facing output */
  command?: 'lock' | 'update';
}

/**
 * Options for the update command.
 */
export interface UpdateOptions {
  /** Preview without writing lockfile */
  dryRun?: boolean;
}

/**
 * Options for the vendor sync command.
 */
export interface VendorSyncOptions {
  /** Preview without copying files */
  dryRun?: boolean;
}

/**
 * Options for the vendor check command.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface VendorCheckOptions {}

/**
 * Options for the resolve command.
 */
export interface ResolveCommandOptions {
  /** Output format for tooling or humans */
  format?: string;
}

/**
 * Options for the hook command.
 */
export interface HookOptions {
  action: 'pre-edit' | 'post-edit';
}

/**
 * Options for the hooks install/uninstall command.
 */
export interface HooksOptions {
  /** Install/uninstall for all detected tools */
  all?: boolean;
}

/**
 * Options for the skills add subcommand.
 */
export interface SkillsAddOptions {
  /** Target .prs file to modify */
  file?: string;
  /** Preview changes without writing */
  dryRun?: boolean;
  /** Skip post-clone SKILL.md frontmatter validation (not recommended) */
  skipValidation?: boolean;
  /** Treat validation warnings as errors */
  strict?: boolean;
  /** Local sources: copy the skill into .promptscript/skills/ instead of referencing it in place */
  copy?: boolean;
  /** Local sources: replace an existing skill with the same name */
  force?: boolean;
}

/**
 * Options for the skills remove subcommand.
 */
export interface SkillsRemoveOptions {
  /** Preview changes without writing */
  dryRun?: boolean;
}

/**
 * Options for the skills update subcommand.
 */
export interface SkillsUpdateOptions {
  /** Preview changes without writing */
  dryRun?: boolean;
  /** Skip post-clone SKILL.md frontmatter validation (not recommended) */
  skipValidation?: boolean;
  /** Treat validation warnings as errors */
  strict?: boolean;
}

/**
 * Options for the inspect command.
 */
export interface InspectOptions {
  /** Show layer-level view instead of property-level */
  layers?: boolean;
  /** Output format */
  format?: 'text' | 'json';
  /** Path to custom config file */
  config?: string;
  /** Working directory (project root) */
  cwd?: string;
}

/**
 * Options for the explain command.
 */
export interface ExplainOptions {
  /** Output format */
  format?: 'text' | 'json';
  /** Path to custom config file */
  config?: string;
  /** Working directory (project root) */
  cwd?: string;
  /** Include absolute filesystem paths in output */
  absolutePaths?: boolean;
}
