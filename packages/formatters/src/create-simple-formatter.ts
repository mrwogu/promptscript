import type { SharedFileRank } from '@promptscript/core';
import { MarkdownInstructionFormatter } from './markdown-instruction-formatter.js';

/**
 * Version info for a single version entry.
 */
export interface VersionEntry {
  readonly name: string;
  readonly description: string;
  readonly outputPath: string;
}

/**
 * Standard three-version map returned by `getSupportedVersions()`.
 */
export interface SimpleFormatterVersions {
  readonly [key: string]: VersionEntry;
  readonly simple: VersionEntry;
  readonly multifile: VersionEntry;
  readonly full: VersionEntry;
}

/**
 * Options for creating a simple markdown formatter via the factory.
 *
 * These options are the only things that vary across the
 * tier-1/2/3 formatters that have no method overrides.
 */
export interface SimpleFormatterOptions {
  /** Formatter identifier (e.g. 'windsurf', 'kode') */
  name: string;
  /** Default output file path (e.g. '.windsurf/rules/project.md') */
  outputPath: string;
  /** Human-readable description (e.g. 'Windsurf rules (Markdown)') */
  description: string;
  /** Header rendered at top of main file (e.g. '# Project Rules') */
  mainFileHeader: string;
  /** Dot directory for skills/commands/agents (e.g. '.windsurf') */
  dotDir: string;
  /** Whether this formatter supports agents (default: false) */
  hasAgents?: boolean;
  /** Whether this formatter supports commands (default: false) */
  hasCommands?: boolean;
  /** Whether this formatter supports skills (default: true) */
  hasSkills?: boolean;
  /** Whether multifile mode emits skill files (default: false, skills stay full-mode-only) */
  skillsInMultifile?: boolean;
  /** Skill file name (default: 'SKILL.md') */
  skillFileName?: string;
  /** Skill directory override (default: `<dotDir>/skills`) */
  skillsDir?: string;
  /** MCP config file path. If set, @mcpServers block is emitted to this path. */
  mcpConfigPath?: string;
  /** MCP config format (default: 'json') */
  mcpConfigFormat?: 'json' | 'toml';
  /** PromptScript blocks that this target omits with compatibility warnings. */
  unsupportedBlocks?: readonly string[];
  /** Which file wins on a path shared with another target, see `Formatter` */
  sharedFileRank?: SharedFileRank;
}

/**
 * Return type from the factory: the class itself (with static
 * `getSupportedVersions()`) plus the pre-built VERSIONS constant.
 */
export interface SimpleFormatterResult {
  /** Concrete formatter class (instantiable via `new`) */
  Formatter: {
    new (): MarkdownInstructionFormatter;
    getSupportedVersions(): SimpleFormatterVersions;
  };
  /** Pre-built version map, exported as `<NAME>_VERSIONS` */
  VERSIONS: SimpleFormatterVersions;
}

/**
 * Resolved factory inputs that drive version descriptions.
 */
interface VersionInputs {
  /** Default output file path (e.g. 'AGENTS.md') */
  readonly outputPath: string;
  /** Dot directory for skills/commands/agents (e.g. '.agents') */
  readonly dotDir: string;
  /** Whether the formatter supports skills */
  readonly hasSkills: boolean;
  /** Whether the formatter supports agents */
  readonly hasAgents: boolean;
  /** Whether the formatter supports commands */
  readonly hasCommands: boolean;
  /** Whether multifile mode emits skill files */
  readonly skillsInMultifile: boolean;
  /** Skill file name (e.g. 'SKILL.md') */
  readonly skillFileName: string;
  /** MCP config file path, if emitted */
  readonly mcpConfigPath?: string;
  /** Skill directory override, if any */
  readonly skillsDir?: string;
}

/**
 * Build version descriptions from the output path and dot directory.
 *
 * Descriptions must mirror what `MarkdownInstructionFormatter` actually
 * emits: skill files appear in multifile output only when
 * `skillsInMultifile` is enabled, otherwise they are full-mode-only.
 */
function buildVersions(inputs: VersionInputs): SimpleFormatterVersions {
  const { outputPath, dotDir, hasSkills, hasAgents, hasCommands } = inputs;
  const { skillFileName, skillsInMultifile, mcpConfigPath, skillsDir } = inputs;

  // Determine whether the outputPath looks like a file inside a dotDir
  // (e.g. '.windsurf/rules/project.md') or a standalone file (e.g. 'AGENTS.md').
  const isNested = outputPath.startsWith(dotDir + '/');
  const simpleDesc = `Single ${outputPath} file`;
  const defaultSkillsDir = `${dotDir}/skills`;
  const resolvedSkillsDir = skillsDir ?? defaultSkillsDir;
  const skillPath = `${resolvedSkillsDir}/<name>/${skillFileName}`;
  const commandPath = `${dotDir}/commands/<name>.md`;
  const agentPath = `${dotDir}/agents/<name>.md`;

  // Skills not advertised for multifile remain reachable via full mode.
  const skillsFullModeOnly = hasSkills && !skillsInMultifile;

  const describeAdditionalFiles = (
    version: 'multifile' | 'full',
    paths: readonly string[],
    fullModeSkillsOnly: boolean
  ): string => {
    if (paths.length === 0 && fullModeSkillsOnly) {
      return `Single ${outputPath} file (skills via full mode)`;
    }
    if (paths.length === 0) return `Single ${outputPath} file`;

    const prefix = !isNested && version === 'full' && hasSkills ? 'Multifile' : outputPath;
    const suffix = fullModeSkillsOnly ? ' (skills via full mode)' : '';
    return `${prefix} + ${paths.join(' + ')}${suffix}`;
  };

  const multifilePaths: string[] = [];
  if (hasSkills && skillsInMultifile) multifilePaths.push(skillPath);
  if (hasCommands) multifilePaths.push(commandPath);
  if (mcpConfigPath) multifilePaths.push(mcpConfigPath);

  const fullPaths: string[] = [];
  if (hasSkills) fullPaths.push(skillPath);
  if (hasCommands) fullPaths.push(commandPath);
  if (hasAgents) fullPaths.push(agentPath);
  if (mcpConfigPath) fullPaths.push(mcpConfigPath);

  const multifileDesc = describeAdditionalFiles('multifile', multifilePaths, skillsFullModeOnly);
  const fullDesc = describeAdditionalFiles('full', fullPaths, false);

  return {
    simple: { name: 'simple', description: simpleDesc, outputPath },
    multifile: { name: 'multifile', description: multifileDesc, outputPath },
    full: { name: 'full', description: fullDesc, outputPath },
  } as const;
}

/**
 * Factory that creates a concrete `MarkdownInstructionFormatter` subclass
 * and its companion `VERSIONS` constant from a small set of parameters.
 *
 * Every formatter produced by this factory has identical runtime behaviour
 * to the hand-written classes it replaces --- no method overrides, just
 * different constructor config.
 *
 * @example
 * ```ts
 * export const { Formatter: WindsurfFormatter, VERSIONS: WINDSURF_VERSIONS } =
 *   createSimpleMarkdownFormatter({
 *     name: 'windsurf',
 *     outputPath: '.windsurf/rules/project.md',
 *     description: 'Windsurf rules (Markdown)',
 *     mainFileHeader: '# Project Rules',
 *     dotDir: '.windsurf',
 *   });
 * export type WindsurfVersion = 'simple' | 'multifile' | 'full';
 * ```
 */
export function createSimpleMarkdownFormatter(opts: SimpleFormatterOptions): SimpleFormatterResult {
  const {
    name,
    outputPath,
    description,
    mainFileHeader,
    dotDir,
    hasAgents = false,
    hasCommands = false,
    hasSkills = true,
    skillsInMultifile = false,
    skillFileName = 'SKILL.md',
    mcpConfigPath,
    mcpConfigFormat,
    unsupportedBlocks,
    sharedFileRank = 2,
    skillsDir,
  } = opts;

  const versions = buildVersions({
    outputPath,
    dotDir,
    hasSkills,
    hasAgents,
    hasCommands,
    skillsInMultifile,
    skillFileName,
    ...(mcpConfigPath ? { mcpConfigPath } : {}),
    ...(skillsDir ? { skillsDir } : {}),
  });

  // Create a named class so `formatter.constructor.name` is meaningful.
  class SimpleFormatter extends MarkdownInstructionFormatter {
    readonly sharedFileRank = sharedFileRank;

    constructor() {
      super({
        name,
        outputPath,
        description,
        defaultConvention: 'markdown',
        mainFileHeader,
        dotDir,
        skillFileName,
        hasAgents,
        hasCommands,
        hasSkills,
        skillsInMultifile,
        ...(skillsDir ? { skillsDir } : {}),
        ...(mcpConfigPath ? { mcpConfigPath } : {}),
        ...(mcpConfigFormat ? { mcpConfigFormat } : {}),
        ...(unsupportedBlocks ? { unsupportedBlocks } : {}),
      });
    }

    static getSupportedVersions(): SimpleFormatterVersions {
      return versions;
    }
  }

  // Give the class a meaningful runtime name for debugging / logging.
  Object.defineProperty(SimpleFormatter, 'name', { value: `${name}Formatter` });

  return {
    Formatter: SimpleFormatter,
    VERSIONS: versions,
  };
}
