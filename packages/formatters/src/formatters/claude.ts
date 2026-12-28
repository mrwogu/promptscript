import { parseDocument } from 'yaml';
import { bulletList } from '../list-item.js';
import type { BlockContent, ClaudeVersion, Program, Value } from '@promptscript/core';
import { trimText } from '../code-fences.js';
import { skillTools, splitToolList, isTextContent } from '@promptscript/core';
import { BaseFormatter } from '../base-formatter.js';
import type { ConventionRenderer } from '../convention-renderer.js';
import type { FormatOptions, FormatterOutput, FormatterWarning, SkillExample } from '../types.js';
import {
  extractHooks,
  generateClaudeHooks,
  getHookCompatibilityWarnings,
} from '../hook-adapters.js';
import { appendTargetHookCapabilityWarnings } from '../hook-capability-warnings.js';
import { textField, textList } from '../text-field.js';
import { pickTargetSettings } from '../settings-helpers.js';
import {
  appendAgentCapabilityWarnings,
  getAgentMcpCapabilityWarnings,
  getAgentTimeoutWarnings,
  type AgentMcpServers,
} from '../agent-capability-warnings.js';
import { appendAgentSpawnToolWarnings, appendEmptyToolListWarnings } from '../agent-targeting.js';
import {
  appendModelCompatibilityWarnings,
  findRawFrontmatterModel,
  toTargetModel,
} from '../model-mapping.js';
import {
  findMcpServersBlock,
  type McpServerDefinition,
  definedMcpServers,
  extractMcpServers,
  serializeMcpFile,
  serializeMcpServersToYamlInline,
  parseAgentMcpEntries,
  type AgentMcpEntry,
  CLAUDE_MIN_TIMEOUT_MS,
} from '../mcp-helpers.js';
import { blockFrontmatter } from '../raw-frontmatter.js';
import {
  claudeMcpAccess,
  type DeniedMcpServer,
  type DroppedMcpTools,
  type SharedMcpName,
} from '../claude-mcp-access.js';
import type { UnclearMcpTools } from '../claude-mcp-names.js';
import { resolveSectionTitle, resolveSourceSectionTitle } from '../section-title-resolver.js';
import { joinValues, labelled } from '../node-text.js';

/**
 * SKILL.md frontmatter keys that only PromptScript reads. `params` is
 * resolved at compile time, so the generated skill does not carry it.
 */
const PROMPTSCRIPT_ONLY_SKILL_KEYS: ReadonlySet<string> = new Set(['params']);

/**
 * Claude formatter version information.
 */
export const CLAUDE_VERSIONS = {
  simple: {
    name: 'simple',
    description: 'Single file output (CLAUDE.md)',
    outputPath: 'CLAUDE.md',
  },
  multifile: {
    name: 'multifile',
    description: 'Main + modular rules (.claude/rules/*.md) + commands (.claude/commands/*.md)',
    outputPath: 'CLAUDE.md',
  },
  full: {
    name: 'full',
    description:
      'Multifile + skills (.claude/skills/) + agents (.claude/agents/) + commands (.claude/commands/) + local memory',
    outputPath: 'CLAUDE.md',
  },
} as const;

/**
 * Configuration for a rule file.
 */
interface RuleConfig {
  /** Rule file name (without extension) */
  name: string;
  /** Glob patterns this rule applies to */
  paths: string[];
  /** Description for the rule */
  description: string;
  /** Rule content */
  content: string;
  /** Resolved guard dependencies (injected by resolver) */
  __resolvedRequires?: Array<{ name: string; content: string }>;
}

/**
 * Configuration for a Claude skill.
 */
interface ClaudeSkillConfig {
  /** Skill name */
  name: string;
  /** Description */
  description: string;
  /** Context forking mode */
  context?: 'fork' | 'inherit';
  /** Agent type */
  agent?: string;
  /** The agent as a `.prs` file writes it, when the project has none with this name */
  unknownAgent?: string;
  /** Allowed tools */
  allowedTools?: string[];
  /** Whether user can invoke this skill */
  userInvocable?: boolean;
  /** Prevent Claude from auto-invoking this skill; keeps it user-only */
  disableModelInvocation?: boolean;
  /** Hint shown in autocomplete UI when invoking with arguments */
  argumentHint?: string;
  /** Model to use for this skill (e.g. sonnet, opus, haiku, or full model ID) */
  model?: string;
  /** Skill content/instructions */
  content: string;
  /** Resource files to copy alongside SKILL.md */
  resources?: Array<{
    relativePath: string;
    content: string;
    executable?: boolean;
    modeAdvisory?: boolean;
  }>;
  /** Raw frontmatter from source SKILL.md for pass-through */
  rawFrontmatter?: string;
  /** Optional relative output directory underneath .claude/ */
  outputDir?: string;
  /** Examples from the `examples` property of the skill */
  examples?: SkillExample[];
}

/**
 * Configuration for a Claude command file.
 */
interface ClaudeCommandConfig {
  /** Command name (without leading slash) */
  name: string;
  /** Description */
  description: string;
  /** Hint shown in autocomplete when the command takes arguments */
  argumentHint?: string;
  /** Tools the command may use without asking */
  allowedTools?: string[];
  /** Model for this command */
  model?: string;
  /** Command content/instructions */
  content: string;
}

/**
 * Valid permission modes for Claude agents.
 */
type ClaudeAgentPermissionMode =
  'default' | 'acceptEdits' | 'dontAsk' | 'bypassPermissions' | 'plan';

/**
 * Configuration for a Claude subagent.
 *
 * @see https://code.claude.com/docs/en/sub-agents
 */
interface ClaudeAgentConfig {
  /** Agent name (lowercase, hyphens) - required */
  name: string;
  /** When Claude should delegate to this subagent - required */
  description: string;
  /** Tools the subagent can use (inherits all if omitted) */
  tools?: string[];
  /** Tools to deny (removed from inherited or specified list) */
  disallowedTools?: string[];
  /** Model alias (sonnet, opus, haiku), full model ID, or inherit */
  model?: string;
  /** Permission mode for the subagent */
  permissionMode?: ClaudeAgentPermissionMode;
  /** Skills to preload into the subagent's context at startup */
  skills?: string[];
  /** Maximum number of agentic turns before stopping */
  maxTurns?: number;
  /** Memory scope: user, project, or local */
  memory?: 'user' | 'project' | 'local';
  /** MCP servers this agent has access to, by name or with an inline config */
  mcpServers: AgentMcpEntry[];
  /** Keys of the entries which the file does not hold */
  omittedMcp: NonNullable<AgentMcpServers['omitted']>;
  /** Servers whose tools are all denied although only some were limited */
  deniedMcp: DeniedMcpServer[];
  droppedMcp: DroppedMcpTools[];
  /** Denied names which also match another server */
  sharedMcp: SharedMcpName[];
  /** Tools which are lost as their names can be of two servers */
  unclearMcp: UnclearMcpTools[];
  /** Whether the agent runs as a background process */
  background?: boolean;
  /** Isolation mode for the agent */
  isolation?: 'worktree';
  /** System prompt content */
  content: string;
}

/** An inline config can name the timeout as Claude does. `timeoutMs` wins. */
function withNativeTimeout(entry: AgentMcpEntry): AgentMcpEntry {
  const { server, nativeTimeout, otherKeys } = entry;
  if (!server || nativeTimeout === undefined || server.timeoutMs !== undefined) return entry;
  return {
    ...entry,
    server: { ...server, timeoutMs: nativeTimeout },
    otherKeys: otherKeys.filter((key) => key !== 'timeout'),
  };
}

/**
 * Formatter for Claude Code instructions.
 *
 * Supports three versions:
 * - **simple**: Single `CLAUDE.md` file
 * - **multifile**: Main + `.claude/rules/*.md` with path-specific rules
 * - **full** (default): Multifile + `.claude/skills/<name>/SKILL.md` + `CLAUDE.local.md`
 *
 * @example
 * ```yaml
 * targets:
 *   - claude  # uses full mode (default)
 *   - claude:
 *       version: multifile
 *   - claude:
 *       version: full
 * ```
 *
 * @see https://claude.com/docs/code/memory
 */
export class ClaudeFormatter extends BaseFormatter {
  readonly name = 'claude';
  readonly outputPath = 'CLAUDE.md';
  readonly description = 'Claude Code instructions (concise Markdown)';
  readonly defaultConvention = 'markdown';

  /**
   * @param modelTarget - Target whose model names agent and skill files use.
   *   Grok writes its agent and skill files through this formatter, so its
   *   `models.profiles` names must apply to them.
   */
  constructor(private readonly modelTarget: 'claude' | 'grok' = 'claude') {
    super();
  }

  /**
   * Get supported versions for this formatter.
   */
  static getSupportedVersions(): typeof CLAUDE_VERSIONS {
    return CLAUDE_VERSIONS;
  }

  override getSkillBasePath(): string | null {
    return '.claude/skills';
  }

  override getSkillFileName(): string | null {
    return 'SKILL.md';
  }

  override referencesMode(): 'directory' | 'inline' | 'none' {
    return 'directory';
  }

  format(input: Program, options?: FormatOptions): FormatterOutput {
    this.startFormat(options);
    const ast = this.targetedAst(input, options, this.modelTarget);
    const version = this.resolveVersion(options?.version);
    let output: FormatterOutput;

    if (version === 'full') {
      output = this.formatFull(ast, options);
    } else if (version === 'multifile') {
      output = this.formatMultifile(ast, options);
    } else {
      output = this.formatSimple(ast, options);
    }

    output = appendTargetHookCapabilityWarnings(output, ast, this.name, version);
    output = appendAgentCapabilityWarnings(output, ast, this.name, version);
    output = appendModelCompatibilityWarnings(output, ast, this.name, version, options?.models);
    if (version === 'full') {
      output = appendAgentSpawnToolWarnings(output, ast, this.name);
      output = appendEmptyToolListWarnings(output, ast, this.name);
    }
    output = {
      ...output,
      managedOutputFiles: [
        ...new Set([...(output.managedOutputFiles ?? []), '.claude/settings.json']),
      ],
    };
    const hooksBlock = ast.blocks.find((block) => block.name === 'hooks');
    if (!hooksBlock || version !== 'full') return output;

    const warnings = getHookCompatibilityWarnings(extractHooks(hooksBlock), 'claude').map(
      (warning) => ({ ...warning, location: hooksBlock.loc })
    );
    return warnings.length > 0
      ? { ...output, warnings: [...(output.warnings ?? []), ...warnings] }
      : output;
  }

  /**
   * Timeouts which the agent files leave out, for Grok, which writes the same files.
   *
   * @internal
   */
  agentTimeoutWarnings(ast: Program, options?: FormatOptions): FormatterWarning[] {
    const agents = this.extractAgents(ast, options).map(({ name, mcpServers }) => ({
      agentName: name,
      servers: mcpServers.flatMap((entry) => entry.server ?? []),
    }));
    return getAgentTimeoutWarnings(ast, agents);
  }

  /**
   * Resolve version string to ClaudeVersion.
   */
  private resolveVersion(version?: string): ClaudeVersion {
    if (version === 'simple') return 'simple';
    if (version === 'multifile') return 'multifile';
    return 'full';
  }

  // ============================================================
  // Simple Mode (single file)
  // ============================================================

  private formatSimple(ast: Program, options?: FormatOptions): FormatterOutput {
    const renderer = this.createRenderer(options);
    const sections: string[] = [];

    if (renderer.getConvention().name === 'markdown') {
      sections.push(this.modelTarget === 'grok' ? '# AGENTS.md\n' : '# CLAUDE.md\n');
    }

    this.addCommonSections(ast, renderer, sections);

    return {
      path: this.getOutputPath(options),
      content: sections.join('\n'),
    };
  }

  // ============================================================
  // Multifile Mode
  // ============================================================

  private formatMultifile(ast: Program, options?: FormatOptions): FormatterOutput {
    const renderer = this.createRenderer(options);
    const additionalFiles: FormatterOutput[] = [];

    // Generate rule files based on @guards
    const rules = this.extractRules(ast);
    for (const rule of rules) {
      additionalFiles.push(this.generateRuleFile(rule));
    }

    // Generate command files
    const commands = this.extractCommands(ast, options);
    for (const command of commands) {
      additionalFiles.push(this.generateCommandFile(command));
    }

    // Main file content
    const sections: string[] = [];
    if (renderer.getConvention().name === 'markdown') {
      sections.push('# CLAUDE.md\n');
    }
    this.addCommonSections(ast, renderer, sections);

    return {
      path: this.getOutputPath(options),
      content: sections.join('\n'),
      additionalFiles: additionalFiles.length > 0 ? additionalFiles : undefined,
    };
  }

  // ============================================================
  // Full Mode
  // ============================================================

  private formatFull(ast: Program, options?: FormatOptions): FormatterOutput {
    const renderer = this.createRenderer(options);
    const additionalFiles: FormatterOutput[] = [];

    // Generate rule files based on @guards
    const rules = this.extractRules(ast);
    for (const rule of rules) {
      additionalFiles.push(this.generateRuleFile(rule));
    }

    // Generate skill files
    const skills = this.extractClaudeSkills(ast, options);
    for (const skill of skills) {
      additionalFiles.push(this.generateClaudeSkillFile(skill, options));
    }

    // Generate agent files
    const agents = this.extractAgents(ast, options);
    for (const agent of agents) {
      additionalFiles.push(this.generateAgentFile(agent, options));
    }
    const mcpWarnings = getAgentMcpCapabilityWarnings(
      ast,
      agents.map(
        ({ name, mcpServers, omittedMcp, deniedMcp, droppedMcp, sharedMcp, unclearMcp }) => ({
          agentName: name,
          servers: mcpServers.flatMap((entry) => entry.server ?? []),
          omitted: omittedMcp,
          denied: deniedMcp,
          dropped: droppedMcp,
          shared: sharedMcp,
          unclear: unclearMcp,
        })
      ),
      this.name,
      ['headers']
    );

    // Generate workflow files
    const workflows = this.extractWorkflows(ast);
    for (const workflow of workflows) {
      additionalFiles.push(this.generateWorkflowFile(workflow));
    }

    // Generate command files
    const commands = this.extractCommands(ast, options);
    for (const command of commands) {
      additionalFiles.push(this.generateCommandFile(command));
    }

    // Generate CLAUDE.local.md
    const localFile = this.generateLocalFile(ast);
    if (localFile) {
      additionalFiles.push(localFile);
    }

    // Generate hook settings from @hooks block
    const hooksBlock = ast.blocks.find((b) => b.name === 'hooks');
    const autoMode = options?.targetConfig?.autoMode;
    const configured = pickTargetSettings(
      options?.targetConfig?.settings,
      ['model', 'permissions', 'env', 'enabledPlugins'],
      'claude',
      '.claude/settings.json'
    );
    const settings: Record<string, unknown> = {};

    if (hooksBlock) {
      const hooks = extractHooks(hooksBlock);
      if (hooks.length > 0) {
        settings['hooks'] = generateClaudeHooks(hooks);
      }
    }

    if (autoMode) {
      settings['autoMode'] = autoMode;
    }

    Object.assign(settings, configured.settings);

    if (Object.keys(settings).length > 0) {
      additionalFiles.push({
        path: '.claude/settings.json',
        content: JSON.stringify(settings, null, 2) + '\n',
      });
    }

    // Generate .mcp.json from @mcpServers block
    const mcpServersBlock = findMcpServersBlock(ast);
    if (mcpServersBlock) {
      const servers = extractMcpServers(mcpServersBlock);
      if (servers.length > 0) {
        additionalFiles.push({
          path: '.mcp.json',
          content: serializeMcpFile(this.name, servers),
        });
      }
    }

    // Main file content
    const sections: string[] = [];
    if (renderer.getConvention().name === 'markdown') {
      sections.push('# CLAUDE.md\n');
    }
    this.addCommonSections(ast, renderer, sections);

    // Add @CLAUDE.local.md import so Claude Code actually loads it
    if (localFile) {
      sections.push('@CLAUDE.local.md\n');
    }

    return {
      path: this.getOutputPath(options),
      content: sections.join('\n'),
      additionalFiles: additionalFiles.length > 0 ? additionalFiles : undefined,
      ...(configured.warnings.length + mcpWarnings.length > 0
        ? { warnings: [...configured.warnings, ...mcpWarnings] }
        : {}),
    };
  }

  // ============================================================
  // Rule File Generation
  // ============================================================

  /**
   * Extract rule configurations from @guards block.
   */
  private extractRules(ast: Program): RuleConfig[] {
    const guards = this.findBlock(ast, 'guards');
    if (!guards) return [];

    const rules: RuleConfig[] = [];
    const props = this.getProps(guards.content);

    // Handle globs property (array of patterns)
    const globPatterns = props['globs'];
    if (Array.isArray(globPatterns)) {
      // Group patterns by category
      const patterns = textList(globPatterns);
      const tsPatterns = patterns.filter((p) => p.includes('.ts') || p.includes('.tsx'));
      const testPatterns = patterns.filter(
        (p) => p.includes('test') || p.includes('spec') || p.includes('__tests__')
      );

      if (tsPatterns.length > 0) {
        rules.push({
          name: 'code-style',
          paths: tsPatterns,
          description: 'TypeScript code style rules',
          content: this.getCodeStyleRuleContent(ast),
        });
      }

      if (testPatterns.length > 0) {
        rules.push({
          name: 'testing',
          paths: testPatterns,
          description: 'Testing rules and patterns',
          content: this.getTestingRuleContent(ast),
        });
      }
    }

    // Handle named rule blocks within guards
    for (const [key, value] of Object.entries(props)) {
      if (key === 'globs') continue;

      if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (!this.isSafeSkillName(key)) continue;
        const obj = value as Record<string, Value>;
        const paths = obj['paths'] ?? obj['applyTo'];
        const description = obj['description'];
        const content = obj['content'];

        if (paths && Array.isArray(paths)) {
          const resolved = obj['__resolvedRequires'];
          rules.push({
            name: key,
            paths: paths.map((p) => this.valueToString(p)),
            description: description ? this.descriptionText(description) : `${key} rules`,
            content: content ? this.valueToString(content) : '',
            __resolvedRequires: Array.isArray(resolved)
              ? (resolved as Array<{ name: string; content: string }>)
              : undefined,
          });
        }
      }
    }

    return rules;
  }

  /**
   * Generate a .claude/rules/*.md file.
   */
  private generateRuleFile(config: RuleConfig): FormatterOutput {
    const lines: string[] = [];

    // YAML frontmatter with paths only (description is not documented for rules files)
    lines.push('---');
    lines.push(`paths:`);
    for (const pattern of config.paths) {
      lines.push(`  - ${this.yamlDoubleQuoted(pattern)}`);
    }
    lines.push('---');
    lines.push('');
    lines.push(`# ${config.description}`);
    lines.push('');
    if (config.content) {
      // Dedent content and normalize for Prettier compatibility
      const dedentedContent = this.dedent(config.content);
      const normalizedContent = this.normalizeMarkdownForPrettier(dedentedContent);
      lines.push(normalizedContent);
    }

    // Append required context from resolved guard dependencies
    const resolvedReqs = Array.isArray(config.__resolvedRequires)
      ? (config.__resolvedRequires as unknown[]).filter(
          (d): d is { name: string; content: string } =>
            d != null &&
            typeof d === 'object' &&
            typeof (d as Record<string, unknown>)['name'] === 'string' &&
            typeof (d as Record<string, unknown>)['content'] === 'string'
        )
      : [];
    if (resolvedReqs.length > 0) {
      lines.push('');
      lines.push('## Required Context');
      lines.push('');
      for (const dep of resolvedReqs) {
        // Sanitize dep.name: strip heading markers, newlines, and YAML frontmatter separators
        const safeName = dep.name
          .replace(/^#+\s*/g, '')
          .replace(/[\r\n]/g, ' ')
          .replace(/---/g, '—');
        lines.push(`### ${safeName}`);
        lines.push('');
        // Sanitize dep.content: dedent and strip leading --- that could be mistaken for frontmatter
        const safeContent = this.dedent(dep.content).replace(/^---/gm, '\\---');
        lines.push(safeContent);
        lines.push('');
      }
    }

    return {
      path: `.claude/rules/${config.name}.md`,
      content: lines.join('\n'),
    };
  }

  /**
   * Collect standards items for the given categories as markdown bullets.
   *
   * The shared standards extractor understands the canonical array shape
   * (`typescript: ["Strict mode enabled"]`), which the curated object readers
   * below cannot see. Without this the rule files come out as bare headings.
   */
  private getStandardsRuleContent(content: BlockContent, categories: string[]): string {
    const { codeStandards } = this.standardsExtractor.extract(content);
    const items: string[] = [];

    for (const category of categories) {
      const entry = codeStandards.get(category);
      if (entry) items.push(...entry.items);
    }

    return bulletList(items);
  }

  /**
   * Get code style rule content from AST.
   */
  private getCodeStyleRuleContent(ast: Program): string {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return '';

    const props = this.getProps(standards.content);
    const items: string[] = [];

    // TypeScript standards
    const ts = props['typescript'];
    if (ts && typeof ts === 'object' && !Array.isArray(ts)) {
      const tsObj = ts as Record<string, Value>;
      if (tsObj['strictMode']) items.push('Strict TypeScript, no `any` types');
      if (tsObj['exports']) items.push('Named exports only');
    }

    // Naming standards
    const naming = props['naming'];
    if (naming && typeof naming === 'object' && !Array.isArray(naming)) {
      const n = naming as Record<string, Value>;
      if (n['files']) items.push(labelled('Files', this.valueToString(n['files'])));
    }

    if (items.length > 0) return bulletList(items);
    return this.getStandardsRuleContent(standards.content, ['typescript', 'naming']);
  }

  /**
   * Get testing rule content from AST.
   */
  private getTestingRuleContent(ast: Program): string {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return '';

    const props = this.getProps(standards.content);
    const items: string[] = [];

    const testing = props['testing'];
    if (testing && typeof testing === 'object' && !Array.isArray(testing)) {
      const t = testing as Record<string, Value>;
      if (t['framework']) items.push(`- Use ${this.valueToString(t['framework'])} for testing`);
      if (t['coverage']) items.push(`- Target >${this.valueToString(t['coverage'])}% coverage`);
      if (t['pattern']) items.push(`- Follow ${this.valueToString(t['pattern'])} pattern`);
    }

    if (items.length > 0) return items.join('\n');

    const extracted = this.getStandardsRuleContent(standards.content, ['testing']);
    return extracted.length > 0 ? extracted : 'Follow project testing conventions.';
  }

  // ============================================================
  // Skill File Generation
  // ============================================================

  /**
   * Extract skill configurations from @skills block.
   */
  private extractClaudeSkills(ast: Program, options?: FormatOptions): ClaudeSkillConfig[] {
    const skillsBlock = this.findBlock(ast, 'skills');
    if (!skillsBlock) return [];

    const skills: ClaudeSkillConfig[] = [];
    const props = this.getProps(skillsBlock.content);
    const nativeNames = this.getNativeAgentNameMap(ast);

    for (const [name, value] of Object.entries(props)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (!this.shouldIncludeSkill(name, options)) continue;
        if (!this.isSafeSkillName(name)) continue;
        const obj = value as Record<string, Value>;
        const skillContext = textField(obj['context']);
        const agent = obj['agent'] ? this.valueToString(obj['agent']) : undefined;
        skills.push({
          name,
          description: obj['description'] ? this.descriptionText(obj['description']) : name,
          context: skillContext === 'fork' || skillContext === 'inherit' ? skillContext : undefined,
          agent: agent && (nativeNames.get(agent) ?? agent.replaceAll('.', '-')),
          unknownAgent: agent && !nativeNames.has(agent) ? agent : undefined,
          allowedTools: skillTools(obj['allowedTools']),
          userInvocable:
            typeof obj['userInvocable'] === 'boolean' ? obj['userInvocable'] : undefined,
          disableModelInvocation: obj['disableModelInvocation'] === true,
          argumentHint: obj['argumentHint'] ? this.valueToString(obj['argumentHint']) : undefined,
          model: this.claudeModel(obj['model'], options),
          content: obj['content'] ? this.valueToString(obj['content']) : '',
          resources:
            obj['resources'] && Array.isArray(obj['resources'])
              ? (obj['resources'] as Array<Record<string, Value>>).map((r) => ({
                  relativePath: r['relativePath'] as string,
                  content: r['content'] as string,
                  executable: typeof r['executable'] === 'boolean' ? r['executable'] : undefined,
                  ...(r['modeAdvisory'] === true ? { modeAdvisory: true } : {}),
                }))
              : undefined,
          rawFrontmatter: blockFrontmatter(obj['__rawFrontmatter']),
          examples: this.extractSkillExamples(obj),
          outputDir: typeof obj['__outputDir'] === 'string' ? obj['__outputDir'] : undefined,
        });
      }
    }

    return skills;
  }

  /**
   * Apply the model field to raw SKILL.md frontmatter.
   *
   * A `.prs` model wins over the frontmatter one; without it, the
   * frontmatter value is mapped through the model catalog for this target.
   * Unmappable values drop the whole property, block scalars included,
   * and PS4004 reports why; frontmatter without a model line gains one
   * from `.prs`. Empty values are left untouched.
   */
  private applyRawFrontmatterModel(
    rawFrontmatter: string,
    prsModel: string | undefined,
    options?: FormatOptions
  ): string {
    const field = findRawFrontmatterModel(rawFrontmatter);
    if (field === undefined) {
      return prsModel === undefined
        ? rawFrontmatter
        : `${rawFrontmatter}\nmodel: ${this.yamlString(prsModel)}`;
    }
    if (field.value === undefined) return rawFrontmatter;
    const lines = rawFrontmatter.split(/\r?\n/);
    const mapped = prsModel ?? this.claudeModel(field.value, options);
    if (mapped === undefined) {
      lines.splice(field.keyIndex, field.lineCount);
    } else {
      lines.splice(field.keyIndex, field.lineCount, `model: ${this.yamlString(mapped)}`);
    }
    return lines.join('\n');
  }

  /**
   * Write the native name of the agent which a `.prs` file sets, as for a skill
   * without a SKILL.md. An agent which the project does not have stays
   * as it is written.
   */
  private applyRawFrontmatterAgent(
    rawFrontmatter: string,
    { agent, unknownAgent }: ClaudeSkillConfig
  ): string {
    if (!agent) return rawFrontmatter;
    const written = parseDocument(rawFrontmatter).get('agent');
    if (written === agent || (unknownAgent && written === unknownAgent)) return rawFrontmatter;
    const others = this.removeRawFrontmatterKeys(rawFrontmatter, new Set(['agent']));
    return `${others}\nagent: ${this.yamlPlain(agent)}`;
  }

  /**
   * Generate a .claude/skills/<name>/SKILL.md file.
   */
  private generateClaudeSkillFile(
    config: ClaudeSkillConfig,
    options?: FormatOptions
  ): FormatterOutput {
    const lines: string[] = [];

    // YAML frontmatter (use quotes compatible with Prettier)
    lines.push('---');
    if (config.rawFrontmatter) {
      const frontmatter = this.removeRawFrontmatterKeys(
        config.rawFrontmatter,
        PROMPTSCRIPT_ONLY_SKILL_KEYS
      );
      const withModel = this.applyRawFrontmatterModel(frontmatter, config.model, options);
      lines.push(this.applyRawFrontmatterAgent(withModel, config));
    } else {
      const name = this.yamlSingleQuoted(config.name);
      lines.push(`name: ${name}`, `description: ${this.yamlPreferredQuoted(config.description)}`);
      if (config.context) {
        lines.push(`context: ${config.context}`);
      }
      if (config.agent) {
        lines.push(`agent: ${this.yamlPlain(config.agent)}`);
      }
      if (config.allowedTools && config.allowedTools.length > 0) {
        lines.push('allowed-tools:');
        for (const tool of config.allowedTools) {
          lines.push(`  - ${this.yamlPlain(tool)}`);
        }
      }
      if (config.userInvocable !== undefined) {
        lines.push(`user-invocable: ${config.userInvocable}`);
      }
      if (config.disableModelInvocation) {
        lines.push('disable-model-invocation: true');
      }
      if (config.argumentHint) {
        lines.push(`argument-hint: ${this.yamlPreferredQuoted(config.argumentHint)}`);
      }
      if (config.model) {
        lines.push(`model: ${this.yamlString(config.model)}`);
      }
    }
    lines.push('---');
    lines.push('');
    // Dedent (from line 2, line 1 may be trimmed), then normalize for Prettier
    const body = this.withSkillExamples(
      config.content ? this.formatBody(config.content, options) : '',
      config.examples
    );
    if (body) {
      lines.push(body);
    }

    const skillDirPath = this.resolveSkillDir(
      '.claude/skills',
      config.name,
      config.outputDir,
      options
    );
    const resourceFiles = this.sanitizeResourceFiles(config.resources, skillDirPath);

    const resourcesWithProvenance = resourceFiles.map((f) => {
      if (f.path.includes('/references/')) {
        return {
          ...f,
          content: `${this.referenceProvenance(f.path)}\n\n${f.content}`,
        };
      }
      return f;
    });

    return {
      path: `${skillDirPath}/SKILL.md`,
      content: lines.join('\n') + '\n',
      additionalFiles: resourcesWithProvenance.length > 0 ? resourcesWithProvenance : undefined,
    };
  }

  // ============================================================
  // Command File Generation
  // ============================================================

  /**
   * Extract command configurations from @shortcuts block.
   * Commands are shortcuts with `prompt: true` or multiline `content`.
   */
  private extractCommands(ast: Program, options?: FormatOptions): ClaudeCommandConfig[] {
    const shortcuts = this.findBlock(ast, 'shortcuts');
    if (!shortcuts) return [];

    const commands: ClaudeCommandConfig[] = [];
    const props = this.getProps(shortcuts.content);

    for (const [name, value] of Object.entries(props)) {
      const commandName = name.replace(/^\/+/, '');
      if (!this.isSafeName(commandName)) continue;
      const command = this.commandFromShortcut(name, commandName, value, options);
      if (command) commands.push(command);
    }

    return commands;
  }

  /**
   * Build one command from a shortcut value, or undefined when the shortcut
   * is not a command (a one line text or an object without prompt/content).
   */
  private commandFromShortcut(
    name: string,
    commandName: string,
    value: Value,
    options?: FormatOptions
  ): ClaudeCommandConfig | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;

    // TextContent from auto-discovered command files or triple-quoted strings
    if (isTextContent(value)) {
      const content = this.valueToString(value);
      return content.includes('\n')
        ? { name: commandName, description: commandName, content }
        : undefined;
    }

    const obj = value as Record<string, Value>;
    // Generate command file if it has prompt: true or multiline content
    if (obj['prompt'] !== true && !obj['content']) return undefined;
    return {
      name: commandName,
      description: obj['description'] ? this.descriptionText(obj['description']) : name,
      argumentHint: obj['argumentHint'] ? this.valueToString(obj['argumentHint']) : undefined,
      allowedTools: this.parseStringArray(obj['allowedTools']),
      model: this.claudeModel(obj['model'], options),
      content: obj['content'] ? this.valueToString(obj['content']) : '',
    };
  }

  /**
   * Generate a .claude/commands/<name>.md file.
   */
  private generateCommandFile(config: ClaudeCommandConfig): FormatterOutput {
    const lines: string[] = [];

    lines.push('---');
    // Single quotes by default. Double quotes (escaped) when the text has an
    // apostrophe, a double quote, a backslash or a control character other than a tab.
    const description = /['"\\]|(?!\t)\p{Cc}/u.test(config.description)
      ? this.yamlDoubleQuoted(config.description)
      : `'${config.description}'`;
    lines.push(`description: ${description}`);
    if (config.argumentHint) {
      lines.push(`argument-hint: ${this.yamlString(config.argumentHint)}`);
    }
    if (config.allowedTools && config.allowedTools.length > 0) {
      lines.push(`allowed-tools: ${this.yamlString(config.allowedTools.join(', '))}`);
    }
    if (config.model) {
      lines.push(`model: ${this.yamlString(config.model)}`);
    }
    lines.push('---');
    lines.push('');

    if (config.content) {
      // Command content is a standalone file - dedent but no Prettier normalization
      const dedentedContent = this.dedent(config.content);
      lines.push(dedentedContent);
    }

    return {
      path: `.claude/commands/${config.name}.md`,
      content: lines.join('\n') + '\n',
    };
  }

  // ============================================================
  // Agent File Generation
  // ============================================================

  /**
   * Extract agent configurations from @agents block.
   */
  private extractAgents(ast: Program, options?: FormatOptions): ClaudeAgentConfig[] {
    const agentsBlock = this.findBlock(ast, 'agents');
    if (!agentsBlock) return [];

    const agents: ClaudeAgentConfig[] = [];
    const props = this.getProps(agentsBlock.content);
    const nativeNames = this.getNativeAgentNameMap(ast);
    const mcpBlock = findMcpServersBlock(ast);
    const servers = mcpBlock ? definedMcpServers(mcpBlock) : [];

    for (const [name, value] of Object.entries(props)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (!this.isSafeAgentName(name)) continue;
        const obj = value as Record<string, Value>;
        const agent = this.parseAgentConfig(nativeNames.get(name) ?? name, obj, servers, options);
        if (agent) {
          agents.push(agent);
        }
      }
    }

    return agents;
  }

  /**
   * Parse a single agent configuration from object properties.
   */
  private parseAgentConfig(
    name: string,
    obj: Record<string, Value>,
    servers: readonly McpServerDefinition[],
    options?: FormatOptions
  ): ClaudeAgentConfig | null {
    const description = obj['description'] ? this.descriptionText(obj['description']) : '';
    if (!description) return null; // description is required

    const mcpEntries = parseAgentMcpEntries(obj['mcpServers']).map(withNativeTimeout);
    const mcp = claudeMcpAccess(
      mcpEntries,
      this.parseStringArray(obj['tools']),
      this.parseStringArray(obj['disallowedTools']),
      servers
    );

    return {
      name,
      description,
      tools: mcp.tools,
      disallowedTools: mcp.disallowedTools,
      model: this.claudeModel(obj['model'], options),
      permissionMode: this.parsePermissionMode(obj['permissionMode']),
      skills: this.parseStringArray(obj['skills']),
      maxTurns:
        obj['maxTurns'] !== undefined && typeof obj['maxTurns'] === 'number'
          ? obj['maxTurns']
          : undefined,
      memory: this.parseMemory(obj['memory']),
      mcpServers: mcp.servers,
      omittedMcp: mcpEntries.flatMap((entry) =>
        entry.otherKeys.map((field) => ({ server: entry.name, field }))
      ),
      deniedMcp: mcp.denied,
      droppedMcp: mcp.dropped,
      sharedMcp: mcp.shared,
      unclearMcp: mcp.unclear,
      background: obj['background'] === true ? true : undefined,
      isolation: textField(obj['isolation']) === 'worktree' ? 'worktree' : undefined,
      content: obj['content'] ? this.valueToString(obj['content']) : '',
    };
  }

  /**
   * Parse an array of strings from a Value.
   */
  private parseStringArray(value: Value | undefined): string[] | undefined {
    const text = textField(value);
    if (text !== undefined) {
      const arr = splitToolList(text);
      return arr.length > 0 ? arr : undefined;
    }
    if (!value || !Array.isArray(value)) return undefined;
    const arr = value.map((v) => this.valueToString(v)).filter((s) => s.length > 0);
    return arr.length > 0 ? arr : undefined;
  }

  /**
   * Map a model reference to a Claude Code model value through the model
   * catalog. Floating aliases, inherit, and names missing from the catalog
   * stay as written; models from other providers are omitted (PS4004).
   */
  private claudeModel(value: Value | undefined, options?: FormatOptions): string | undefined {
    if (!value) return undefined;
    return toTargetModel(this.valueToString(value), this.modelTarget, options?.models);
  }

  /**
   * Parse permission mode value.
   */
  private parsePermissionMode(value: Value | undefined): ClaudeAgentPermissionMode | undefined {
    if (!value) return undefined;
    const str = this.valueToString(value);
    const validModes: ClaudeAgentPermissionMode[] = [
      'default',
      'acceptEdits',
      'dontAsk',
      'bypassPermissions',
      'plan',
    ];
    return validModes.includes(str as ClaudeAgentPermissionMode)
      ? (str as ClaudeAgentPermissionMode)
      : undefined;
  }

  /**
   * Parse memory scope value.
   */
  private parseMemory(value: Value | undefined): 'user' | 'project' | 'local' | undefined {
    if (!value) return undefined;
    const str = this.valueToString(value);
    const validScopes = ['user', 'project', 'local'] as const;
    return validScopes.includes(str as 'user' | 'project' | 'local')
      ? (str as 'user' | 'project' | 'local')
      : undefined;
  }

  /**
   * Dedent a skill or agent body and normalize it for Prettier, unless
   * `verbatimMarkdown` keeps it as written.
   */
  private formatBody(content: string, options?: FormatOptions): string {
    const dedentedContent = this.dedent(content);
    return options?.verbatimMarkdown
      ? dedentedContent
      : this.normalizeMarkdownForPrettier(dedentedContent);
  }

  /** Push `key: ['a', 'b']` when the list has values. */
  private pushQuotedList(lines: string[], key: string, values: string[] | undefined): void {
    if (!values || values.length === 0) return;
    const quoted = values.map((value) => this.yamlSingleQuoted(value)).join(', ');
    lines.push(`${key}: [${quoted}]`);
  }

  /** Names stay a flow list; an inline config needs a block list. */
  private pushMcpServers(lines: string[], entries: AgentMcpEntry[]): void {
    if (entries.every((entry) => !entry.server)) {
      const names = entries.map((entry) => entry.name);
      this.pushQuotedList(lines, 'mcpServers', names);
      return;
    }

    const items = entries.map(({ name, server }) => {
      if (!server) return `  - ${this.yamlSingleQuoted(name)}`;
      const item = `  - ${serializeMcpServersToYamlInline([server], '    ', 'stdio').slice(4)}`;
      const { timeoutMs = 0 } = server;
      return timeoutMs < CLAUDE_MIN_TIMEOUT_MS ? item : `${item}\n      timeout: ${timeoutMs}`;
    });
    lines.push('mcpServers:', ...items);
  }

  /**
   * Generate a .claude/agents/<name>.md file.
   *
   * @see https://code.claude.com/docs/en/sub-agents
   */
  private generateAgentFile(config: ClaudeAgentConfig, options?: FormatOptions): FormatterOutput {
    const lines: string[] = [];

    // YAML frontmatter
    lines.push(
      '---',
      `name: ${this.yamlPlain(config.name)}`,
      `description: ${this.yamlString(config.description)}`
    );

    this.pushQuotedList(lines, 'tools', config.tools);
    this.pushQuotedList(lines, 'disallowedTools', config.disallowedTools);

    if (config.model) {
      lines.push(`model: ${this.yamlString(config.model)}`);
    }

    if (config.permissionMode) {
      lines.push(`permissionMode: ${config.permissionMode}`);
    }

    if (config.skills && config.skills.length > 0) {
      lines.push('skills:');
      for (const skill of config.skills) {
        const plain = /^[A-Za-z_](?:[\w ./:@-]*[\w./@-])?$/.test(skill) && !skill.includes(': ');
        lines.push(`  - ${plain ? this.yamlPlain(skill) : this.yamlDoubleQuoted(skill)}`);
      }
    }

    if (config.maxTurns !== undefined) {
      lines.push(`maxTurns: ${config.maxTurns}`);
    }

    if (config.memory) {
      lines.push(`memory: ${config.memory}`);
    }

    this.pushMcpServers(lines, config.mcpServers);

    if (config.background === true) {
      lines.push('background: true');
    }

    if (config.isolation) {
      lines.push(`isolation: ${config.isolation}`);
    }

    lines.push('---');
    lines.push('');

    if (config.content) {
      // Dedent content and normalize for Prettier compatibility
      lines.push(this.formatBody(config.content, options));
    }

    return {
      path: `.claude/agents/${config.name}.md`,
      content: lines.join('\n') + '\n',
    };
  }

  // ============================================================
  // Workflow File Generation
  // ============================================================

  /**
   * Extract workflow definitions from @workflows block.
   */
  private extractWorkflows(ast: Program): { name: string; description: string; content: string }[] {
    const workflowsBlock = this.findBlock(ast, 'workflows');
    if (!workflowsBlock) return [];

    const workflows: { name: string; description: string; content: string }[] = [];
    const props = this.getProps(workflowsBlock.content);

    for (const [name, value] of Object.entries(props)) {
      if (!name || !/^[a-zA-Z0-9._-]+$/.test(name)) continue;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const obj = value as Record<string, Value>;
        const description = obj['description'] ? this.descriptionText(obj['description']) : '';
        const content = obj['content'] ? this.valueToString(obj['content']) : '';
        if (!description && !content) continue;
        workflows.push({ name, description, content });
      }
    }

    return workflows;
  }

  /**
   * Generate a workflow Markdown file.
   */
  private generateWorkflowFile(config: {
    name: string;
    description: string;
    content: string;
  }): FormatterOutput {
    const lines: string[] = [];

    lines.push(`# ${config.name}`);
    lines.push('');

    if (config.description) {
      lines.push(`> ${config.description}`);
      lines.push('');
    }

    if (config.content) {
      const dedentedContent = this.dedent(config.content);
      const normalizedContent = this.normalizeMarkdownForPrettier(dedentedContent);
      lines.push(normalizedContent);
    }

    return {
      path: `.claude/workflows/${config.name}.md`,
      content: lines.join('\n') + '\n',
    };
  }

  // ============================================================
  // Local Memory File Generation
  // ============================================================

  /**
   * Generate CLAUDE.local.md from @local block.
   */
  private generateLocalFile(ast: Program): FormatterOutput | null {
    const localBlock = this.findBlock(ast, 'local');
    if (!localBlock) return null;

    const content = this.extractText(localBlock.content);
    if (!content) return null;

    const lines: string[] = [];
    lines.push('# CLAUDE.local.md');
    lines.push('');
    lines.push('> Private instructions (not committed to git)');
    lines.push('');
    lines.push(content);

    return {
      path: 'CLAUDE.local.md',
      content: lines.join('\n'),
    };
  }

  // ============================================================
  // Common Section Methods
  // ============================================================

  private addCommonSections(ast: Program, renderer: ConventionRenderer, sections: string[]): void {
    this.addSection(sections, this.project(ast, renderer));
    this.addSection(sections, this.techStack(ast, renderer));
    this.addSection(sections, this.architecture(ast, renderer));
    this.addSection(sections, this.contextSection(ast, renderer));
    this.addSection(sections, this.codeStandards(ast, renderer));
    this.addSection(sections, this.gitCommits(ast, renderer));
    this.addSection(sections, this.configFiles(ast, renderer));
    this.addSection(sections, this.commands(ast, renderer));
    this.addSection(sections, this.postWork(ast, renderer));
    this.addSection(sections, this.documentation(ast, renderer));
    this.addSection(sections, this.diagrams(ast, renderer));
    const knowledge = this.knowledgeContent(ast, renderer);
    sections.push(...this.renderKnowledgeSections(ast, knowledge, renderer));
    this.addSection(sections, this.donts(ast, renderer));
    this.addSection(sections, this.examples(ast, renderer));
  }

  private addSection(sections: string[], content: string | null): void {
    if (content) sections.push(content);
  }

  private sectionTitle(
    ast: Program,
    renderer: ConventionRenderer,
    sectionId: string,
    defaultTitle?: string
  ): string {
    return resolveSectionTitle(ast, sectionId, {
      ...(defaultTitle ? { defaultTitle } : {}),
      sourceOverrides: renderer.getConvention().name !== 'xml',
    });
  }

  private project(ast: Program, renderer: ConventionRenderer): string | null {
    const normalizedText = this.projectMarkdown(ast);
    if (!normalizedText) return null;
    return (
      renderer.renderSection(this.sectionTitle(ast, renderer, 'project'), normalizedText) + '\n'
    );
  }

  private techStack(ast: Program, renderer: ConventionRenderer): string | null {
    const context = this.findBlock(ast, 'context');
    if (context) {
      const items = this.extractTechStackFromContext(context);
      if (items.length > 0) {
        return (
          renderer.renderSection(
            this.sectionTitle(ast, renderer, 'tech-stack'),
            joinValues(items)
          ) + '\n'
        );
      }
    }

    const standards = this.findBlock(ast, 'standards');
    if (standards) {
      const items = this.extractTechStackFromStandards(standards);
      if (items.length > 0) {
        return (
          renderer.renderSection(
            this.sectionTitle(ast, renderer, 'tech-stack'),
            joinValues(items)
          ) + '\n'
        );
      }
    }

    return null;
  }

  private extractTechStackFromContext(context: ReturnType<typeof this.findBlock>): string[] {
    if (!context) return [];
    return this.extractContextTechStackItems(this.getProps(context.content));
  }

  private extractTechStackFromStandards(standards: ReturnType<typeof this.findBlock>): string[] {
    if (!standards) return [];
    const code = this.getProp(standards.content, 'code');
    if (!code || typeof code !== 'object' || Array.isArray(code)) return [];

    const codeObj = code as Record<string, Value>;
    const items: string[] = [];

    for (const key of ['languages', 'frameworks', 'testing']) {
      const val = codeObj[key];
      if (val) items.push(...(Array.isArray(val) ? val : [val]).map(String));
    }

    return items;
  }

  private architecture(ast: Program, renderer: ConventionRenderer): string | null {
    const context = this.findBlock(ast, 'context');
    if (!context) return null;

    const text = this.extractText(context.content);
    const archMatch = this.extractSectionWithCodeBlock(text, '## Architecture');
    if (!archMatch) {
      const property = this.contextArchitectureProperty(ast);
      if (!property) return null;
      return (
        renderer.renderSection(this.sectionTitle(ast, renderer, 'architecture'), property) + '\n'
      );
    }

    return (
      renderer.renderSection(
        this.sectionTitle(ast, renderer, 'architecture'),
        this.sectionBody(archMatch, '## Architecture', (part) =>
          this.normalizeMarkdownForPrettier(part)
        )
      ) + '\n'
    );
  }

  private contextSection(ast: Program, renderer: ConventionRenderer): string | null {
    const contextBlock = this.findBlock(ast, 'context');
    if (!contextBlock) return null;

    const textIsConsumedByProject = this.contextTextConsumedByProject(ast);
    const propertyItems = this.contextPropertyItems(ast);

    let body = '';
    if (!textIsConsumedByProject) {
      const text = this.extractText(contextBlock.content);
      // Remove the "## Architecture" section with code block (rendered by architecture())
      const archMatch = this.extractSectionWithCodeBlock(text, '## Architecture');
      const remainingText = archMatch ? trimText(text.replace(archMatch, '')) : trimText(text);
      if (remainingText) {
        // Shift headings below the formatter's h2 sections, keeping their relative levels
        const downgradedText = this.shiftContextHeadings(remainingText);
        body = trimText(this.normalizeMarkdownForPrettier(downgradedText));
      }
    }

    if (propertyItems.length > 0) {
      const list = renderer.renderList(propertyItems);
      body = body ? `${body}\n\n${list}` : list;
    }

    if (!body) return null;
    return renderer.renderSection(this.sectionTitle(ast, renderer, 'context'), body) + '\n';
  }

  private codeStandards(ast: Program, renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    const content = this.codeStandardsBody(ast, standards.content, renderer);
    if (!content) return null;
    return (
      renderer.renderSection(this.sectionTitle(ast, renderer, 'code-standards'), content) + '\n'
    );
  }

  private gitCommits(ast: Program, renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    const git = this.getProp(standards.content, 'git');
    if (!git || typeof git !== 'object' || Array.isArray(git)) return null;

    const items = this.gitFieldItems(git as Record<string, Value>);

    if (items.length === 0) return null;
    const content = renderer.renderList(items);
    return renderer.renderSection(this.sectionTitle(ast, renderer, 'git-commits'), content) + '\n';
  }

  private configFiles(ast: Program, renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    const config = this.getProp(standards.content, 'config');
    if (!config || typeof config !== 'object' || Array.isArray(config)) return null;

    const c = config as Record<string, Value>;
    const items: string[] = [];

    if (c['eslint']) items.push(labelled('ESLint', this.standardsExtractor.stringify(c['eslint'])));
    if (c['viteRoot'])
      items.push(labelled('Vite root', this.standardsExtractor.stringify(c['viteRoot'])));

    this.appendGenericStandardItems(items, c, new Set(['eslint', 'viteRoot']));

    if (items.length === 0) return null;
    const content = renderer.renderList(items);
    return (
      renderer.renderSection(this.sectionTitle(ast, renderer, 'configuration-files'), content) +
      '\n'
    );
  }

  private commands(ast: Program, renderer: ConventionRenderer): string | null {
    const shortcuts = this.findBlock(ast, 'shortcuts');
    const knowledge = this.findBlock(ast, 'knowledge');

    const commandLines: string[] = [];

    if (shortcuts) {
      const props = this.getProps(shortcuts.content);
      for (const [cmd, desc] of Object.entries(props)) {
        const shortDesc = this.shortcutSummary(desc);
        // Trim to avoid trailing spaces when description is empty
        commandLines.push(`${cmd.padEnd(10)} - ${shortDesc}`.trimEnd());
      }
    }

    const contentParts: string[] = [];
    if (commandLines.length > 0) {
      contentParts.push(renderer.renderCodeBlock(commandLines.join('\n')));
    }

    if (knowledge) {
      const text = this.extractText(knowledge.content);
      const match = this.knowledgeSection(text, '## Development Commands');
      if (match) {
        contentParts.push(
          this.sectionBody(match, '## Development Commands', (text) =>
            this.normalizeMarkdownForPrettier(text)
          )
        );
      }
    }

    if (contentParts.length === 0) return null;

    const content = contentParts.join('\n\n');
    return renderer.renderSection(this.sectionTitle(ast, renderer, 'commands'), content) + '\n';
  }

  private postWork(ast: Program, renderer: ConventionRenderer): string | null {
    const knowledge = this.findBlock(ast, 'knowledge');
    if (!knowledge) return null;

    const text = this.extractText(knowledge.content);
    const match = this.knowledgeSection(text, '## Post-Work Verification');
    if (!match) return null;
    return (
      renderer.renderSection(
        this.sectionTitle(ast, renderer, 'post-work'),
        this.sectionBody(match, '## Post-Work Verification', (part) =>
          this.normalizeMarkdownForPrettier(part)
        )
      ) + '\n'
    );
  }

  private documentation(ast: Program, renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    const docs = this.getProp(standards.content, 'documentation');
    if (!docs || typeof docs !== 'object' || Array.isArray(docs)) return null;

    const d = docs as Record<string, Value>;
    const items: string[] = [];

    const verifyBefore = this.documentationItem(d['verifyBefore'], 'Review docs before changes');
    if (verifyBefore) items.push(verifyBefore);
    const verifyAfter = this.documentationItem(d['verifyAfter'], 'Update docs after changes');
    if (verifyAfter) items.push(verifyAfter);
    const codeExamples = this.documentationItem(d['codeExamples'], 'Keep code examples accurate');
    if (codeExamples) items.push(codeExamples);

    this.appendGenericStandardItems(
      items,
      d,
      new Set(['verifyBefore', 'verifyAfter', 'codeExamples'])
    );

    if (items.length === 0) return null;
    const content = renderer.renderList(items);
    return (
      renderer.renderSection(this.sectionTitle(ast, renderer, 'documentation'), content) + '\n'
    );
  }

  private diagrams(ast: Program, renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    const diag = this.getProp(standards.content, 'diagrams');
    if (!diag || typeof diag !== 'object' || Array.isArray(diag)) return null;

    const items = this.diagramFieldItems(diag as Record<string, Value>);

    if (items.length === 0) return null;
    const content = renderer.renderList(items);
    return renderer.renderSection(this.sectionTitle(ast, renderer, 'diagrams'), content) + '\n';
  }

  /**
   * Render remaining @knowledge content not already consumed by
   * commands() (## Development Commands) or postWork() (## Post-Work Verification).
   */
  private knowledgeContent(ast: Program, renderer: ConventionRenderer): string | null {
    const content = this.knowledgeRemainder(ast);
    if (!content) return null;

    const title =
      renderer.getConvention().name === 'xml'
        ? undefined
        : resolveSourceSectionTitle(ast, 'knowledge');
    return title ? renderer.renderSection(title, content) + '\n' : content + '\n';
  }

  private donts(ast: Program, renderer: ConventionRenderer): string | null {
    const block = this.findBlock(ast, 'restrictions');
    if (!block) return null;

    const items = this.restrictionItems(block, (text) => text.replace(/^Never[ \t]+/i, "Don't "));
    if (items.length === 0) return null;
    const content = renderer.renderList(items);
    return (
      renderer.renderSection(this.sectionTitle(ast, renderer, 'restrictions', "Don'ts"), content) +
      '\n'
    );
  }

  private examples(ast: Program, renderer: ConventionRenderer): string | null {
    return this.renderExamplesSection(ast, renderer, this.sectionTitle(ast, renderer, 'examples'));
  }
}
