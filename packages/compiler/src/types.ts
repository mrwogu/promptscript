import type {
  AgentConflict,
  AgentProvenance,
  CanonicalProgram,
  FactoryRulesMode,
  Logger,
  MarkerMode,
  ModelsConfig,
  OutputConvention,
  OutputArtifact,
  OutputPlan,
  PrettierMarkdownOptions,
  Program,
  PromptComposition,
  ProvenanceTrace,
  SourceLocation,
  SharedFileRank,
} from '@promptscript/core';
import type { ResolverOptions } from '@promptscript/resolver';
import type { ValidatorConfig, ValidationMessage } from '@promptscript/validator';

/**
 * Output from a formatter.
 */
export interface FormatterOutput extends OutputArtifact {
  /** Output file path */
  path: string;
  /** Target formatter that produced this output. */
  target?: string;
  /** Source entry used to produce this output. */
  source?: string;
  /** Target compatibility warnings produced during formatting */
  warnings?: Array<{
    code: string;
    message: string;
    suggestion?: string;
    location?: SourceLocation;
  }>;
  /** Additional files to generate (e.g., .cursor/commands/, .github/prompts/) */
  additionalFiles?: FormatterOutput[];
  /** Blocks composed into prompts, for the prompt targets. Not part of any written file. */
  composition?: PromptComposition[];
}

/**
 * Options for formatting.
 */
export interface FormatOptions {
  /** Output convention to use */
  convention?: OutputConvention | string;
  /** Custom output path */
  outputPath?: string;
  /**
   * Target version or format variant.
   * Use 'legacy' for deprecated formats.
   * @example 'legacy' | '1.0' | '2.0'
   */
  version?: string;
  /**
   * Prettier formatting options for markdown output.
   */
  prettier?: PrettierMarkdownOptions;

  /** Full target configuration, passed through from promptscript.yaml. */
  targetConfig?: TargetConfig;

  /** Model catalog settings from promptscript.yaml, used to map agent models. */
  models?: ModelsConfig;

  /**
   * Provenance of the resolved program, with every file rewritten so no machine path remains.
   * Passed only to the prompt targets.
   */
  provenance?: ProvenanceTrace;

  /**
   * Build profile that owns generated hook markers. Omitted for a top-level compile.
   *
   * @internal
   */
  buildName?: string;
}

/**
 * Interface for formatters that convert AST to target format.
 */
export interface Formatter {
  /** Formatter name (e.g., "github", "claude", "cursor") */
  readonly name: string;
  /** Output path pattern */
  readonly outputPath: string;
  /** Human-readable description */
  readonly description: string;
  /** Which file wins when targets with different content share one path. Default 2. */
  readonly sharedFileRank?: SharedFileRank;
  /** Default convention for this formatter */
  readonly defaultConvention: string;
  /** Format the AST to target format */
  format(ast: Program, options?: FormatOptions): FormatterOutput;
  /** Optional canonical entry point for migrated formatters. */
  formatCanonical?(ast: CanonicalProgram, options?: FormatOptions): FormatterOutput;
  /** Base path for skills (e.g., '.claude/skills'), or null if no skill support */
  getSkillBasePath(): string | null;
  /** Skill file name (e.g., 'SKILL.md' or 'skill.md'), or null if no skill support */
  getSkillFileName(): string | null;
  /** How this formatter handles skill references: 'directory', 'inline', or 'none' */
  referencesMode(): 'directory' | 'inline' | 'none';
  /**
   * Optional hook to transform the raw content of a pass-through skill file
   * (e.g. the bundled PromptScript SKILL.md) before it is written. Formatters
   * whose target tools enforce frontmatter schemas can override this to strip
   * unsupported fields.
   */
  transformInjectedSkillContent?(content: string): string;
}

/**
 * Legacy formatter contract retained for compatibility with existing targets.
 */
export type LegacyFormatter = Omit<Formatter, 'formatCanonical'>;

/**
 * Canonical formatter contract for immutable pipeline consumers.
 */
export interface CanonicalFormatter extends Formatter {
  formatCanonical(ast: CanonicalProgram, options?: FormatOptions): FormatterOutput;
}

/**
 * Formatter class constructor type.
 *
 * @internal
 */
export type FormatterConstructor = new () => Formatter;

/**
 * Configuration for a single target.
 */
export interface TargetConfig {
  /** Whether this target is enabled */
  enabled?: boolean;
  /** Custom output path */
  output?: string;
  /** Output convention ('xml', 'markdown', or custom name) */
  convention?: string;
  /**
   * Target version or format variant.
   * Use 'legacy' for deprecated formats.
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

  /** Custom base directory for generated skill files. */
  skillBaseDir?: string;

  /** Controls which skills are emitted for this target. */
  includeSkills?: boolean | string[];

  /** Controls which agents are emitted for this target. */
  includeAgents?: boolean | string[];

  /** Agent names never emitted for this target. */
  excludeAgents?: string[];
}

/**
 * Options for the compiler.
 */
export interface CompilerOptions {
  /** Resolver configuration */
  resolver: ResolverOptions;
  /** Validator configuration */
  validator?: ValidatorConfig;
  /** Formatters to use (names, instances, or configs) */
  formatters: (Formatter | string | { name: string; config?: TargetConfig })[];
  /** Custom convention definitions */
  customConventions?: Record<string, OutputConvention>;
  /** Prettier formatting options for markdown output */
  prettier?: PrettierMarkdownOptions;
  /**
   * Model catalog settings (`models` in promptscript.yaml). Formatters use
   * them to map agent models; the validator uses them for PS041. When
   * `validator.models` is set, both use that instead.
   */
  models?: ModelsConfig;
  /** Logger for verbose/debug output */
  logger?: Logger;
  /**
   * Content of the PromptScript SKILL.md to inject into compilation output.
   * When provided (and config doesn't disable it), this content is added
   * to each formatter's native skill directory.
   */
  skillContent?: string;
  /** Skip reference integrity hash verification */
  ignoreHashes?: boolean;
  /**
   * How generated markdown files are marked (`output.markers` in
   * promptscript.yaml).
   * @default 'timestamp'
   */
  markers?: MarkerMode;
  /**
   * Keep generated markdown as written: formatters skip their Prettier-style
   * normalization (`formatting.postFormat: false` in promptscript.yaml).
   */
  verbatimMarkdown?: boolean;
  /**
   * Build profile that owns generated hook markers. Omitted for a top-level compile.
   *
   * @internal
   */
  buildName?: string;
}

/**
 * Compilation error with additional metadata.
 */
export interface CompileError {
  /** Error name/type */
  name: string;
  /** Error code or rule ID */
  code: string;
  /** Error message */
  message: string;
  /** Code of the underlying error, such as the parser code behind a resolve error */
  causeCode?: string;
  /** Suggested fix, when the validator rule that reported the error has one */
  suggestion?: string;
  /** Source location */
  location?: {
    file?: string;
    line?: number;
    column?: number;
  };
  /** Agent provenance when resolution reports a name conflict */
  provenance?: AgentProvenance[];
  /** All agent conflicts included in the diagnostic */
  conflicts?: AgentConflict[];
  /** First agent name included in the diagnostic */
  agentName?: string;
  /** Format error for display */
  format?: () => string;
}

/**
 * Statistics about the compilation process.
 */
export interface CompileStats {
  /** Time spent resolving (ms) */
  resolveTime: number;
  /** Time spent validating (ms) */
  validateTime: number;
  /** Time spent formatting (ms) */
  formatTime: number;
  /** Total compilation time (ms) */
  totalTime: number;
}

/**
 * Result of a compilation.
 */
export interface CompileResult {
  /** Whether compilation succeeded */
  success: boolean;
  /** Formatter outputs keyed by normalized output path */
  outputs: Map<string, FormatterOutput>;
  /**
   * Shared filesystem-independent output plan.
   *
   * Optional for compatibility with manually constructed compile results.
   */
  outputPlan?: OutputPlan;
  /** Errors encountered during compilation */
  errors: CompileError[];
  /** Warnings from validation */
  warnings: ValidationMessage[];
  /** Compilation statistics */
  stats: CompileStats;
  /** Blocks each prompt composed into its system message, when a prompt target ran */
  composition?: PromptComposition[];
}

/**
 * Callback invoked when watch mode detects changes and recompiles.
 */
export type WatchCallback = (result: CompileResult, changedFiles: string[]) => void;

/**
 * Options for watch mode.
 */
export interface WatchOptions {
  /** Glob patterns for primary files. Resolved dependencies are watched automatically. */
  include?: string[];
  /** Glob patterns to exclude. Defaults to node_modules. */
  exclude?: string[];
  /** Debounce delay in milliseconds. Defaults to 300. */
  debounce?: number;
  /** Callback invoked on each recompilation */
  onCompile?: WatchCallback;
  /** Callback invoked on errors */
  onError?: (error: Error) => void;
}

/**
 * Handle returned by watch() to control the watcher.
 */
export interface Watcher {
  /** Stop watching and clean up */
  close(): Promise<void>;
}
