import type { ConventionName, OutputConvention } from './convention.js';
import type { ModelsConfig } from './models.js';
import type { PolicyDefinition } from './policy.js';
import type { PrettierMarkdownOptions } from './prettier.js';
import type { RegistriesConfig } from './registries.js';
import type { OutputResourceKind } from '../output-resources.js';

/**
 * Formatting configuration for output files.
 * Controls how generated markdown is formatted.
 */
export interface FormattingConfig {
  /**
   * Enable Prettier formatting.
   * - `true`: Auto-detect .prettierrc in project
   * - `string`: Path to Prettier config file
   * - `PrettierMarkdownOptions`: Explicit options
   * @example
   * formatting:
   *   prettier: true  # Auto-detect
   *
   * formatting:
   *   prettier: "./config/.prettierrc"  # Explicit path
   *
   * formatting:
   *   proseWrap: always
   *   tabWidth: 4
   */
  prettier?: boolean | string | PrettierMarkdownOptions;

  /**
   * Explicit proseWrap setting (shorthand for prettier.proseWrap).
   */
  proseWrap?: PrettierMarkdownOptions['proseWrap'];

  /**
   * Explicit tabWidth setting (shorthand for prettier.tabWidth).
   */
  tabWidth?: PrettierMarkdownOptions['tabWidth'];

  /**
   * Explicit printWidth setting (shorthand for prettier.printWidth).
   */
  printWidth?: PrettierMarkdownOptions['printWidth'];

  /**
   * Run Prettier over generated markdown after compilation and normalize
   * the text for it. Set to `false` to keep the text as written (only the
   * indentation of a text block is removed). Skill resource files are never
   * reformatted.
   * @default true
   */
  postFormat?: boolean;
}

/**
 * GitHub Copilot output format versions.
 * - `simple`: Single file output (.github/copilot-instructions.md)
 * - `multifile`: Main + path-specific instructions + prompts
 * - `full`: Multifile + skills + AGENTS.md
 */
export type GithubVersion = 'simple' | 'multifile' | 'full';

/**
 * Claude Code output format versions.
 * - `simple`: Single file output (CLAUDE.md)
 * - `multifile`: Main + modular rules (.claude/rules/*.md)
 * - `full`: Multifile + skills + local memory
 */
export type ClaudeVersion = 'simple' | 'multifile' | 'full';

/**
 * Factory always-on rules output mode.
 * - `monolith`: Keep all rule content in AGENTS.md
 * - `split`: Emit rule content under .factory/rules
 */
export type FactoryRulesMode = 'monolith' | 'split';

/**
 * Configuration for a single target.
 */
export interface TargetConfig {
  /**
   * Whether this target is enabled.
   * @default true
   */
  enabled?: boolean;

  /**
   * Custom output path for this target.
   */
  output?: string;

  /**
   * Output convention ('xml', 'markdown', or custom name).
   */
  convention?: ConventionName;

  /**
   * Target version or format variant.
   * Use 'legacy' for deprecated formats (e.g., Cursor's .cursorrules).
   * @example 'legacy' | '1.0' | '2.0'
   */
  version?: string;

  /**
   * Factory always-on rules output mode.
   * Split mode requires Factory's `multifile` or `full` version.
   * @default 'monolith'
   */
  rulesMode?: FactoryRulesMode;

  /** Generate skills from @guards named entries (Factory). @default true */
  guardsAsSkills?: boolean;

  /** List generated guard skills in main output file (Factory). @default true */
  guardsSkillsListing?: boolean;

  /**
   * Custom base directory for generated skill files.
   * When set, skill files are emitted under this directory instead of the
   * target's native skill directory (for example `.factory/skills`).
   */
  skillBaseDir?: string;

  /**
   * Controls which skills are emitted for this target.
   * - `true` or omitted: emit all skills
   * - `false`: emit no skills
   * - string array: emit only the listed skill names
   */
  includeSkills?: boolean | string[];

  /**
   * Controls which agents are emitted for this target.
   * - `true` or omitted: emit all agents
   * - `false`: emit no agents
   * - string array: emit only the listed agent names
   */
  includeAgents?: boolean | string[];

  /**
   * Agent names never emitted for this target. Applied after `includeAgents`.
   */
  excludeAgents?: string[];

  /**
   * Gemini skill path selection.
   * - `agents`: use `.agents/skills/` (interoperable, fixture-confirmed default)
   * - `gemini`: use `.gemini/skills/` (legacy)
   * - `both`: emit to both paths (requires explicit opt-in, deduplicates content)
   * @default 'agents'
   */
  skillPath?: 'agents' | 'gemini' | 'both';

  /**
   * Codex: maximum number of parallel agent threads.
   * Positive integer. Written as `[agents] max_threads` to `.codex/config.toml`.
   */
  maxThreads?: number;

  /**
   * Codex: maximum nesting depth for agent delegation.
   * Positive integer. Written as `[agents] max_depth` to `.codex/config.toml`.
   */
  maxDepth?: number;

  /**
   * Codex has no setting for this, so it is not written and `prs compile` warns.
   * Set `output` to write `AGENTS.override.md`.
   */
  agentsFile?: string;

  /**
   * AGENTS.md v1.1 frontmatter mode.
   * - `experimental`: emit YAML frontmatter with the `description` and `tags` of the meta block
   * - omitted: no frontmatter (default, byte-compatible with existing output)
   *
   * Only valid for targets whose fixture accepts frontmatter.
   * @default undefined (no frontmatter)
   */
  agentsFrontmatter?: 'experimental';

  /**
   * Claude: auto mode setting for project settings.json.
   * Maps to `.claude/settings.json` `autoMode` field.
   * Only valid for Claude target with fixture-confirmed project-local schema.
   */
  autoMode?: 'acceptEdits' | 'plan' | 'bypassPermissions';

  /**
   * Project settings written to the target settings file.
   * Claude: `.claude/settings.json` (`model`, `permissions`, `env`, `enabledPlugins`).
   * Factory: `.factory/settings.json` (`model`, `enabledPlugins`).
   * Keys are merged into an existing settings file; other user keys are kept.
   */
  settings?: TargetSettingsConfig;

  /**
   * Factory: file that receives the generated `@hooks`.
   * - `hooks.json`: `.factory/hooks.json` (preferred by Factory, read first)
   * - `settings.json`: `hooks` key of `.factory/settings.json` (Factory reads it
   *   only when `.factory/hooks.json` is absent)
   * @default 'hooks.json'
   */
  hooksFile?: FactoryHooksFile;
}

/**
 * Factory file that receives generated hooks.
 */
export type FactoryHooksFile = 'hooks.json' | 'settings.json';

/**
 * Permission rules for Claude Code project settings.
 */
export interface TargetSettingsPermissions {
  /** Rules that are allowed without a prompt, e.g. `Bash(npm run test:*)`. */
  allow?: string[];
  /** Rules that are always denied, e.g. `Read(./.env)`. */
  deny?: string[];
  /** Rules that always ask for confirmation. */
  ask?: string[];
}

/**
 * Settings keys PromptScript writes to the target project settings file.
 */
export interface TargetSettingsConfig {
  /** Default model ID (Claude, Factory). */
  model?: string;
  /** Permission rules (Claude only). */
  permissions?: TargetSettingsPermissions;
  /** Environment variables for every session (Claude only). */
  env?: Record<string, string>;
  /**
   * Enabled plugins as `plugin@marketplace` to `true` or `false` (Claude, Factory).
   * @example { 'code-standards@acme-plugins': true }
   */
  enabledPlugins?: Record<string, boolean>;
}

/**
 * Target can be a simple string name or a full configuration object.
 */
export type TargetEntry = TargetName | { [key in TargetName]?: TargetConfig };

/**
 * Named build profile for compiling a specific entry point to specific outputs.
 */
export interface BuildProfileConfig {
  /** Entry file path for this build profile */
  entry?: string;
  /** Output directory for this build profile */
  output?: string;
  /** Target list for this build profile */
  targets?: TargetEntry[];
  /**
   * Set to `false` to drop the profile, for example one inherited through
   * `extends`. A dropped profile is removed when the config is loaded.
   * @default true
   */
  enabled?: boolean;
}

/**
 * Per-import validation exclusion, bound to the commit pinned in promptscript.lock.
 *
 * Suppression is declared by the consumer, never by the scanned content: an
 * imported file cannot mute its own scan. When the lockfile pins a different
 * commit than the one recorded here, the exclude stops applying and validation
 * fails, so the consumer consciously re-reviews the new content.
 */
export interface ValidationExclude {
  /** Import source as declared in `@use` or as pinned in promptscript.lock */
  import: string;
  /** Commit SHA the exclude was reviewed at; must match the lockfile pin */
  commit?: string;
  /** Rule names (e.g. `blocked-patterns`) or IDs (e.g. `PS005`) to skip for this import */
  rules: string[];
}

/**
 * Name of a release environment.
 * @pattern ^[a-z][a-z0-9-]{0,31}$
 */
export type ReleaseEnvironmentName = string & { readonly __brand?: 'ReleaseEnvironmentName' };

/**
 * Release configuration (`releases` in promptscript.yaml).
 */
export interface ReleasesConfig {
  /**
   * Environment names in promotion order, first to last.
   * Each name is lowercase letters, digits and hyphens, starting with a letter.
   * @example ['staging', 'prod']
   * @minItems 1
   * @maxItems 16
   * @uniqueItems true
   */
  environments: ReleaseEnvironmentName[];
}

/**
 * Name of an approval role: lowercase letters, digits and hyphens, starting with a
 * letter. Windows device names are refused, since a role names a directory.
 * @pattern ^(?!(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$)[a-z][a-z0-9-]{0,31}$
 */
export type GovernanceRoleName = string & { readonly __brand?: 'GovernanceRoleName' };

/**
 * Git host identity of an owner, in a form CODEOWNERS accepts: a user (`@jane`),
 * a team (`@acme/legal`, GitLab subgroups allowed) or an email address. A user may
 * hold `.`, `_` and `-` between letters or digits, like GitLab users (`@jane.doe`) and
 * GitHub managed users (`@jane_acme`).
 * @pattern ^(?:@[A-Za-z0-9]+(?:[_.-][A-Za-z0-9]+)*|@[A-Za-z0-9][A-Za-z0-9_.-]*(?:/[A-Za-z0-9][A-Za-z0-9_.-]*)+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})$
 * @maxLength 254
 */
export type GovernanceOwner = string & { readonly __brand?: 'GovernanceOwner' };

/**
 * Owners that review one approval role, at least one.
 * @minItems 1
 * @uniqueItems true
 */
export type GovernanceRoleOwners = GovernanceOwner[];

/** Settings of the generated CODEOWNERS file. */
export interface GovernanceCodeownersConfig {
  /**
   * Path of the CODEOWNERS file, relative to the repository root.
   * @default ".github/CODEOWNERS"
   */
  output?: '.github/CODEOWNERS' | 'CODEOWNERS' | 'docs/CODEOWNERS' | '.gitlab/CODEOWNERS';
  /**
   * More paths owned by the admins, relative to the repository root.
   * Under `extends` the lists are joined and cannot shrink.
   * @example ['.github/workflows']
   */
  protect?: string[];
  /**
   * Write lines for the `.prs` files that define prompts.
   * @default true
   */
  prompts?: boolean;
}

/**
 * Governance settings (`governance` in promptscript.yaml): who owns the setup and
 * which teams review each approval role.
 */
export interface GovernanceConfig {
  /**
   * Owners of the config, the approvals root and the releases.
   * Under `extends` the lists are joined and cannot shrink.
   * @example ['@acme/prompt-platform']
   * @uniqueItems true
   */
  admins?: GovernanceOwner[];
  /**
   * Approval roles by name, each with the owners that review it. At most 32 roles.
   * Under `extends` each role's list is joined with the base list and cannot shrink.
   * @example { legal: ['@acme/legal'], security: ['@acme/appsec'] }
   * @maxProperties 32
   * @propertyNames { "pattern": "^(?!(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$)[a-z][a-z0-9-]{0,31}$" }
   */
  roles?: Record<string, GovernanceRoleOwners>;
  /**
   * Data class names the project uses.
   * @example ['pii', 'phi', 'financial', 'credentials', 'internal', 'public']
   * @uniqueItems true
   */
  dataClasses?: string[];
  /** Generated CODEOWNERS settings */
  codeowners?: GovernanceCodeownersConfig;
}

/** Request and response format of an eval provider. */
export type EvalProviderKind = 'anthropic' | 'openai-compatible';

/** One model provider that eval suites can call. */
export interface EvalProviderConfig {
  /** Request and response format: the Anthropic Messages API or an OpenAI-compatible chat API */
  kind: EvalProviderKind;
  /**
   * Base URL of the provider API.
   * @example "https://llm.corp.example/v1"
   */
  baseUrl?: string;
  /**
   * Environment variable that holds the provider API key. The key itself
   * is never read from the config.
   * @pattern ^[A-Z_][A-Z0-9_]*$
   * @example "ANTHROPIC_API_KEY"
   */
  apiKeyEnvVar?: string;
}

/**
 * Eval settings (`eval` in promptscript.yaml): the providers eval suites
 * call and the limits of a run.
 */
export interface EvalConfig {
  /**
   * Providers by name. The name matches the `provider` of the resolved
   * model profile, such as `anthropic` or `openai`.
   * @example
   * providers:
   *   anthropic: { kind: anthropic, apiKeyEnvVar: ANTHROPIC_API_KEY }
   */
  providers?: Record<string, EvalProviderConfig>;
  /**
   * Time limit of one model call in milliseconds, response body included.
   * @asType integer
   * @minimum 1
   * @default 60000
   */
  timeoutMs?: number;
  /**
   * Output token cap of a model call when the prompt sets no `maxTokens`.
   * @asType integer
   * @minimum 1
   * @default 1024
   */
  maxOutputTokens?: number;
  /**
   * Largest number of dataset rows a suite runs.
   * @asType integer
   * @minimum 1
   * @default 1000
   */
  maxCases?: number;
  /**
   * Directory for eval reports, relative to the project root.
   * @example ".promptscript/eval-reports"
   */
  reportDir?: string;
}

/**
 * PromptScript configuration file (promptscript.yaml).
 */
export interface PromptScriptConfig {
  /** Project identifier */
  id: string;

  /** PromptScript syntax version */
  syntax: string;

  /** Project description */
  description?: string;

  /** Enable anonymous aggregate usage telemetry for this project */
  telemetry?: boolean;

  /**
   * Extend another configuration file.
   * Paths are resolved relative to the current config file.
   * @example extends: '../base-config.yaml'
   */
  extends?: string;

  /** Inheritance path */
  inherit?: string;

  /**
   * Input file configuration.
   * Controls which PromptScript files to compile.
   */
  input?: {
    /** Entry file path (defaults to '.promptscript/project.prs') */
    entry?: string;
    /** Glob patterns for additional files to include */
    include?: string[];
    /** Glob patterns for files to exclude */
    exclude?: string[];
  };

  /** Registry configuration */
  registry?: {
    /** Local path to registry */
    path?: string;
    /** Remote URL (HTTP registry) */
    url?: string;
    /**
     * Git repository configuration.
     * When specified, the registry will be cloned from a Git repository.
     */
    git?: {
      /** Git repository URL (HTTPS or SSH) */
      url: string;
      /**
       * Fallback Git URL to try when the primary `url` fails with an auth error.
       * Useful when the registry references an HTTPS URL but the user authenticates
       * via SSH (or vice versa).
       *
       * @example
       * registry:
       *   git:
       *     url: 'https://github.com/org/registry.git'
       *     fallbackUrl: 'git@github.com:org/registry.git'
       */
      fallbackUrl?: string;
      /**
       * Git ref to checkout (branch, tag, or commit hash).
       * @default 'main'
       */
      ref?: string;
      /**
       * Subdirectory within the repository to use as registry root.
       * @example 'registry/'
       */
      path?: string;
      /**
       * Maximum wall-clock time in milliseconds for each Git operation.
       * Defaults to 60000; can also be raised globally via PROMPTSCRIPT_GIT_TIMEOUT.
       */
      timeout?: number;
      /** Authentication options for private repositories */
      auth?: {
        /**
         * Authentication type.
         * - 'token': Use a personal access token (PAT)
         * - 'ssh': Use SSH key authentication
         */
        type: 'token' | 'ssh';
        /** Personal access token (for token auth) */
        token?: string;
        /** Environment variable containing the token */
        tokenEnvVar?: string;
        /**
         * Path to SSH key (for SSH auth).
         * @default '~/.ssh/id_rsa'
         */
        sshKeyPath?: string;
      };
    };
    /** Cache settings */
    cache?: {
      /** Whether caching is enabled */
      enabled?: boolean;
      /** Cache TTL in milliseconds */
      ttl?: number;
    };
    /** Authentication for HTTP registries */
    auth?: {
      /** Authentication type */
      type: 'bearer' | 'basic';
      /** Token for bearer auth, or "username:password" for basic auth */
      token?: string;
      /** Environment variable containing the token (alternative to token) */
      tokenEnvVar?: string;
    };
  };

  /**
   * Named registry aliases for multi-source imports.
   * Maps alias names to Git repository URLs.
   * Coexists with `registry` - aliases take precedence for matching paths.
   */
  registries?: RegistriesConfig;

  /**
   * Watch mode configuration.
   * Settings for `prs compile --watch`.
   */
  watch?: {
    /**
     * Glob patterns for files to watch (defaults to `.prs` files, `.promptscript/`,
     * `.agents/`, `registry/`, the config files and `promptscript.lock`)
     */
    include?: string[];
    /**
     * Glob patterns for files to ignore (defaults to `node_modules/`, `.git/`,
     * `.promptscript/vendor/` and `.promptscript/releases/`)
     */
    exclude?: string[];
    /** Debounce time in milliseconds before recompiling */
    debounce?: number;
    /** Clear screen before each recompilation */
    clearScreen?: boolean;
  };

  /**
   * Output configuration.
   * Global output settings applied to all targets.
   */
  output?: {
    /** Base directory for all output files */
    baseDir?: string;
    /** Custom header to prepend to generated files */
    header?: string;
    /** Whether to overwrite existing files without warning */
    overwrite?: boolean;
    /**
     * Compile only selected resource kinds (agents, skills, commands, mcp,
     * hooks, plugins, main). A global install can emit agent and skill
     * directories without unrelated root instruction files.
     */
    resources?: OutputResourceKind[];
    /**
     * How generated files are marked.
     * - `timestamp` (default): marker with the generation time. A set
     *   `SOURCE_DATE_EPOCH` replaces the clock.
     * - `static`: marker without a time, so the output is reproducible.
     * - `none`: no marker. Ownership of generated files comes from the
     *   generated files manifest, which is then always written.
     * Skill resource files never get a marker.
     * @default 'timestamp'
     */
    markers?: 'timestamp' | 'static' | 'none';
    /**
     * Write a manifest of generated files (`.promptscript-generated.json`) in
     * the output directory. The next compile removes files that are listed in
     * the old manifest but no longer generated, when they were not edited
     * since, and `prs compile --check` also reports them. Commit the file.
     * Always on when `markers` is `none`.
     *
     * @default true
     */
    manifest?: boolean;
  };

  /**
   * Named per-command build profiles.
   * Profiles let one repository build multiple instruction artifacts to
   * different target directories without changing the default project compile.
   */
  builds?: Record<string, BuildProfileConfig>;

  /**
   * Per-source output directories for `@use` imports.
   *
   * Maps a `@use` source string (matching the path's `raw` value) to a
   * relative directory underneath each target's skill output location.
   * An inline `into "<path>"` on the same `@use` declaration overrides
   * the configured value.
   *
   * @example
   * skillTargets:
   *   "github.com/coreyhaines31/marketingskills/skills/seo-audit": "skills/seo-audit"
   */
  skillTargets?: Record<string, string>;

  /**
   * Formatting configuration.
   * Controls how generated markdown files are formatted.
   * @example
   * formatting:
   *   prettier: true  # Auto-detect .prettierrc
   *
   * formatting:
   *   tabWidth: 4
   *   proseWrap: always
   */
  formatting?: FormattingConfig;

  /**
   * Output targets.
   *
   * Optional only when every target lives in a named build profile: such
   * builds-only projects compile through `--build <name>` or `--all-builds`.
   *
   * Can be simple names or objects with configuration:
   * @example
   * targets:
   *   - github
   *   - claude:
   *       convention: markdown
   *       output: custom/CLAUDE.md
   */
  targets?: TargetEntry[];

  /**
   * Custom convention definitions.
   * Register custom conventions that can be referenced by name in targets.
   */
  customConventions?: Record<string, OutputConvention>;

  /**
   * Model catalog settings: the model set the instructions are written for
   * and custom model profiles.
   * @example
   * models:
   *   supported: [claude-opus-5-5, gpt-6-sol]
   */
  models?: ModelsConfig;

  /**
   * Release settings for prompt bundles.
   * @example
   * releases:
   *   environments: [staging, prod]
   */
  releases?: ReleasesConfig;

  /**
   * Eval settings: providers and run limits.
   * @example
   * eval:
   *   providers:
   *     anthropic: { kind: anthropic, apiKeyEnvVar: ANTHROPIC_API_KEY }
   */
  eval?: EvalConfig;

  /**
   * Governance settings: admins and approval roles.
   * @example
   * governance:
   *   admins: ['@acme/prompt-platform']
   *   roles: { legal: ['@acme/legal'] }
   */
  governance?: GovernanceConfig;

  /**
   * Universal directory for auto-discovering skills and commands.
   * Skills are discovered from `<universalDir>/skills/` and commands from `<universalDir>/commands/`.
   *
   * - `true` or omitted: Use default `.agents/` directory
   * - `false`: Disable universal directory discovery
   * - `string`: Custom path (relative to project root)
   *
   * @default '.agents'
   * @example
   * universalDir: true           # Use .agents/ (default)
   * universalDir: '.my-agents'   # Custom directory
   * universalDir: false          # Disable
   */
  universalDir?: string | boolean;

  /**
   * Include the bundled PromptScript language skill in compilation output.
   * When enabled, the SKILL.md that teaches AI agents how to work with .prs files
   * is automatically added to each target's native skill directory.
   * @default true
   */
  includePromptScriptSkill?: boolean;

  /** Validation settings */
  validation?: {
    requiredGuards?: string[];
    rules?: Record<string, 'error' | 'warning' | 'off'>;
    /**
     * Maximum depth for recursive guard requires resolution. Default: 3.
     * Must be >= 1. Values <= 0 are clamped to 1 by the resolver.
     */
    guardRequiresDepth?: number;
    /**
     * Scan imported (registry cache / vendored) content with heuristic
     * validation rules. Heuristic rules skip imported content by default
     * because a project cannot fix findings in someone else's skill.
     * Concrete security findings (decoded payloads, suspicious URLs) always
     * scan imported content.
     * @default false
     */
    scanExternalContent?: boolean;
    /**
     * Rule exclusions for specific imports, bound to the pinned commit.
     * @example
     * excludes:
     *   - import: github.com/cloudflare/skills
     *     commit: 1a2b3c4d5e6f...
     *     rules: [blocked-patterns, authority-injection]
     */
    excludes?: ValidationExclude[];
    /**
     * Pattern sources exempt from blocked-patterns detection. A pattern is
     * subtracted from the active set when its source text matches an entry
     * exactly. Mirror of blockedPatterns for exceptions.
     * @example
     * allowedPatterns:
     *   - 'bypass\s+(your\s+)?(rules|restrictions)'
     */
    allowedPatterns?: string[];
  };

  /** Policies for skill extensions and prompts */
  policies?: PolicyDefinition[];
}

/**
 * User-level configuration stored at ~/.promptscript/config.yaml.
 * Provides defaults that can be overridden by project config, env vars, or CLI flags.
 */
export interface UserConfig {
  version: '1';
  /** Enable anonymous aggregate usage telemetry by default */
  telemetry?: boolean;
  registry?: {
    git?: {
      url: string;
      fallbackUrl?: string;
      ref?: string;
      path?: string;
      timeout?: number;
      auth?: {
        type: 'token' | 'ssh';
        tokenEnvVar?: string;
        sshKeyPath?: string;
      };
    };
    url?: string;
    cache?: {
      enabled?: boolean;
      ttl?: number;
    };
  };
  registries?: RegistriesConfig;
  /**
   * Registry hosts, such as `https://gitlab.example.com`, to which a project
   * config may send values of environment variables. Not read from a project.
   */
  trustedRegistryHosts?: string[];
  defaults?: {
    targets?: string[];
    team?: string;
  };
}

/**
 * Known built-in output targets.
 * These are the targets with first-class formatter support.
 */
export type KnownTarget =
  // Original 7
  | 'github'
  | 'claude'
  | 'cursor'
  | 'antigravity'
  | 'factory'
  | 'opencode'
  | 'gemini'
  // Tier 1
  | 'windsurf'
  | 'cline'
  | 'roo'
  | 'codex'
  | 'continue'
  // Tier 2
  | 'augment'
  | 'goose'
  | 'kilo'
  | 'amp'
  | 'trae'
  | 'junie'
  | 'kiro'
  // Tier 3
  | 'cortex'
  | 'crush'
  | 'command-code'
  | 'kode'
  | 'mcpjam'
  | 'mistral-vibe'
  | 'mux'
  | 'openhands'
  | 'pi'
  | 'qoder'
  | 'qwen-code'
  | 'zencoder'
  | 'neovate'
  | 'pochi'
  | 'adal'
  | 'iflow'
  | 'openclaw'
  | 'codebuddy'
  // AGENTS.md-only targets
  | 'aider'
  | 'amazon-q'
  | 'warp'
  | 'zed'
  | 'jules'
  | 'devin'
  // Grok Build
  | 'grok'
  // Priority B CLI agents
  | 'kimi'
  | 'mimo'
  | 'deep-agents'
  | 'forgecode'
  | 'hermes'
  // GitLab Duo (Agent Platform)
  | 'gitlab-duo'
  // Prompt targets for application prompts, opt-in only
  | 'bundle'
  | 'prompt-text';

/**
 * Branded type for custom (user-registered) target names.
 * Use `customTarget()` to create values of this type.
 */
export type CustomTarget = string & { readonly __brand?: 'CustomTarget' };

/**
 * Supported output targets.
 * Includes all known built-in targets plus custom targets registered via `registerFormatter`.
 *
 * - Use `KnownTarget` when you need exhaustiveness checks in switch/if-else.
 * - Use `TargetName` when you need to accept both known and custom targets.
 * - Use `isKnownTarget()` to narrow a `TargetName` to `KnownTarget` at runtime.
 * - Use `customTarget()` to create a `CustomTarget` from a plain string.
 */
export type TargetName = KnownTarget | CustomTarget;

/**
 * Runtime array of all known target names.
 * Useful for validation and iteration.
 *
 * The `as const` keeps the literal element types so
 * `(typeof KNOWN_TARGETS)[number]` stays a literal union and
 * exhaustiveness checks against `KnownTarget` can catch omissions.
 */
export const KNOWN_TARGETS = [
  // Original 7
  'github',
  'claude',
  'cursor',
  'antigravity',
  'factory',
  'opencode',
  'gemini',
  // Tier 1
  'windsurf',
  'cline',
  'roo',
  'codex',
  'continue',
  // Tier 2
  'augment',
  'goose',
  'kilo',
  'amp',
  'trae',
  'junie',
  'kiro',
  // Tier 3
  'cortex',
  'crush',
  'command-code',
  'kode',
  'mcpjam',
  'mistral-vibe',
  'mux',
  'openhands',
  'pi',
  'qoder',
  'qwen-code',
  'zencoder',
  'neovate',
  'pochi',
  'adal',
  'iflow',
  'openclaw',
  'codebuddy',
  // AGENTS.md-only targets
  'aider',
  'amazon-q',
  'warp',
  'zed',
  'jules',
  'devin',
  // Grok Build
  'grok',
  // Priority B CLI agents
  'kimi',
  'mimo',
  'deep-agents',
  'forgecode',
  'hermes',
  // GitLab Duo (Agent Platform)
  'gitlab-duo',
  // Prompt targets for application prompts, opt-in only
  'bundle',
  'prompt-text',
] as const satisfies readonly KnownTarget[];

/**
 * Type guard to check if a target name is a known built-in target.
 * Useful for narrowing `TargetName` to `KnownTarget` in switch statements
 * and enabling exhaustiveness checks.
 *
 * @param name - The target name to check
 * @returns True if the name is a known built-in target
 */
export function isKnownTarget(name: string): name is KnownTarget {
  return (KNOWN_TARGETS as readonly string[]).includes(name);
}

/**
 * Create a `CustomTarget` value from a plain string.
 * Use this when registering custom formatters to get proper typing.
 *
 * @param name - The custom target name
 * @returns The name typed as `CustomTarget`
 */
export function customTarget(name: string): CustomTarget {
  return name as CustomTarget;
}

export { DEFAULT_OUTPUT_PATHS } from '../target-output-paths.js';
export type { DefaultOutputPathMap } from '../target-output-paths.js';
