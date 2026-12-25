import { blockText, joinValues, labelled } from '../node-text.js';
import { skillTools, splitToolList, isTextContent, isParserNode } from '@promptscript/core';
import type { FactoryHooksFile, Program, Value } from '@promptscript/core';
import { posix } from 'node:path';
import { isMap, isNode, isScalar, parse, parseDocument } from 'yaml';
import type { ConventionRenderer } from '../convention-renderer.js';
import {
  MarkdownInstructionFormatter,
  type MarkdownAgentConfig,
  type MarkdownCommandConfig,
  type MarkdownSkillConfig,
  type SectionNameKey,
} from '../markdown-instruction-formatter.js';
import type { FormatOptions, FormatterOutput, FormatterWarning } from '../types.js';
import { nameList, textField } from '../text-field.js';
import {
  applyHookTargetOverrides,
  extractHooks,
  generateFactoryHooks,
  getHookCompatibilityWarnings,
} from '../hook-adapters.js';
import {
  findMcpServersBlock,
  extractMcpServers,
  serializeMcpServersToJsonString,
} from '../mcp-helpers.js';
import { findPluginsBlock, extractPlugins, serializePluginsToJson } from '../plugin-helpers.js';
import { pickTargetSettings } from '../settings-helpers.js';
import { resolveSourceSectionTitle } from '../section-title-resolver.js';
import { toTargetModel } from '../model-mapping.js';
import { applyAgentTargeting, appendEmptyToolListWarnings } from '../agent-targeting.js';

const FACTORY_MANAGED_FILES: Record<FactoryHooksFile, string[]> = {
  'hooks.json': ['.factory/hooks.json'],
  'settings.json': ['.factory/hooks.json', '.factory/settings.json'],
};

function resolveFactoryHooksFile(value: unknown): FactoryHooksFile {
  if (value === undefined) return 'hooks.json';
  if (value === 'hooks.json' || value === 'settings.json') return value;
  throw new Error(
    `Invalid Factory hooksFile ${JSON.stringify(value)}. Expected 'hooks.json' or 'settings.json'.`
  );
}

/**
 * Supported Factory AI format versions.
 */
export type FactoryVersion = 'simple' | 'multifile' | 'full';

/**
 * Factory AI formatter version information.
 */
export const FACTORY_VERSIONS = {
  simple: {
    name: 'simple',
    description: 'Single AGENTS.md file',
    outputPath: 'AGENTS.md',
  },
  multifile: {
    name: 'multifile',
    description: 'AGENTS.md + .factory/skills/<name>/SKILL.md',
    outputPath: 'AGENTS.md',
  },
  full: {
    name: 'full',
    description: 'Multifile + droids + additional supporting files',
    outputPath: 'AGENTS.md',
  },
} as const;

/**
 * Handoff definition for Factory AI multi-agent workflows.
 */
interface FactoryHandoff {
  /** Display label */
  label: string;
  /** Target agent identifier */
  agent: string;
  /** Prompt to send to target agent */
  prompt: string;
  /** Whether to send immediately */
  send?: boolean;
}

/**
 * Extended command config with Factory-specific fields.
 */
interface FactoryCommandConfig extends MarkdownCommandConfig {
  /** Agent to execute the command */
  agent?: string;
  /** Handoff definitions for multi-agent workflows */
  handoffs?: FactoryHandoff[];
  /** Allowed tools for this command */
  tools?: string[];
}

/**
 * Extended skill config with Factory-specific fields.
 */
interface FactorySkillConfig extends MarkdownSkillConfig {
  /** Whether user can invoke via slash command */
  userInvocable: boolean;
  /** Whether to disable automatic AI invocation */
  disableModelInvocation: boolean;
  /** Allowed tools */
  allowedTools?: string[];
}

/**
 * Valid reasoning effort levels for Factory AI droids.
 */
type FactoryReasoningEffort = 'low' | 'medium' | 'high';

/**
 * Configuration for a Factory AI droid (subagent).
 */
interface FactoryDroidConfig extends MarkdownAgentConfig {
  /** Model to use (e.g., 'inherit', 'claude-sonnet-4-5-20250929') */
  model?: string;
  /** Reasoning effort level */
  reasoningEffort?: FactoryReasoningEffort;
  /** Model for Specification Mode planning (mixed models) */
  specModel?: string;
  /** Reasoning effort for Specification Mode model */
  specReasoningEffort?: FactoryReasoningEffort;
  /** Tool access: category name or array of tool IDs */
  tools?: string | string[];
  /** MCP server names this droid can access */
  mcpServers?: string[];
}

/**
 * Always-on rule file emitted for Factory split rules mode.
 */
interface FactoryRuleFile {
  /** Human-readable label used in the AGENTS.md index */
  label: string;
  /** Safe path relative to the project root */
  path: string;
  /** Markdown file content */
  content: string;
}

/**
 * Formatter for Factory AI instructions.
 *
 * Factory AI uses AGENTS.md as its main configuration file and
 * .factory/skills/<name>/SKILL.md for reusable skills.
 *
 * Supports three versions:
 * - **simple**: Single `AGENTS.md` file
 * - **multifile**: AGENTS.md + `.factory/skills/<name>/SKILL.md` for each skill
 * - **full** (default): Multifile + additional supporting files for skills
 *
 * @example
 * ```yaml
 * targets:
 *   - factory  # uses full mode (default)
 *   - factory:
 *       version: multifile
 *   - factory:
 *       version: full
 * ```
 *
 * @see https://docs.factory.ai/cli/configuration
 */
export class FactoryFormatter extends MarkdownInstructionFormatter {
  constructor() {
    super({
      name: 'factory',
      outputPath: 'AGENTS.md',
      description: 'Factory AI AGENTS.md (Markdown)',
      defaultConvention: 'markdown',
      mainFileHeader: '# AGENTS.md',
      dotDir: '.factory',
      skillFileName: 'SKILL.md',
      hasAgents: true,
      hasCommands: true,
      hasSkills: true,
      skillsInMultifile: true,
      sectionNames: {
        codeStandards: 'Conventions & Patterns',
        gitCommits: 'Git Workflows',
        configFiles: 'Configuration',
        postWork: 'Build & Test',
        restrictions: "Don'ts",
      },
      restrictionsTransform: (s: string) => s.replace(/^Never\s+/i, "Don't "),
    });
  }

  /**
   * Get supported versions for this formatter.
   */
  static getSupportedVersions(): typeof FACTORY_VERSIONS {
    return FACTORY_VERSIONS;
  }

  override referencesMode(): 'directory' | 'inline' | 'none' {
    return 'directory';
  }

  protected override codeStandards(ast: Program, renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    const entries = new Map(
      this.standardsExtractor
        .codeSectionEntries(standards.content)
        .map((entry) => [entry.key, entry])
    );
    const subsections: string[] = [];

    for (const key of Object.keys(this.getProps(standards.content))) {
      const entry = entries.get(key);
      if (!entry) continue;
      if (entry.items.length === 0) continue;

      subsections.push(renderer.renderSection(entry.title, renderer.renderList(entry.items), 2));
    }

    const content = [this.standardsText(ast), ...subsections].filter(Boolean).join('\n\n');
    if (!content) return null;

    return (
      renderer.renderSection(this.getRenderedSectionName(ast, 'codeStandards', renderer), content) +
      '\n'
    );
  }

  override format(input: Program, options?: FormatOptions): FormatterOutput {
    const ast = applyAgentTargeting(input, this.name, options?.targetConfig);
    if (
      options?.version !== undefined &&
      !Object.prototype.hasOwnProperty.call(FACTORY_VERSIONS, options.version)
    ) {
      throw new Error(
        `Unsupported Factory version '${options.version}'. Expected 'simple', 'multifile', or 'full'.`
      );
    }

    const version = this.resolveVersion(options?.version);
    const configuredRulesMode: unknown = options?.targetConfig?.rulesMode;
    if (
      configuredRulesMode !== undefined &&
      configuredRulesMode !== 'monolith' &&
      configuredRulesMode !== 'split'
    ) {
      throw new Error(
        `Invalid Factory rulesMode '${String(configuredRulesMode)}'. Expected 'monolith' or 'split'.`
      );
    }
    const rulesMode = configuredRulesMode ?? 'monolith';

    if (rulesMode === 'split' && this.createRenderer(options).getConvention().name !== 'markdown') {
      throw new Error(
        "Factory rulesMode 'split' requires the Markdown convention. Change the Factory target convention or use rulesMode 'monolith'."
      );
    }

    if (rulesMode === 'split' && !this.isProjectRelativeOutputPath(this.getOutputPath(options))) {
      throw new Error(
        "Factory rulesMode 'split' requires a project-relative outputPath without parent traversal so AGENTS.md can link to generated rules."
      );
    }

    if (rulesMode === 'split' && version === 'simple') {
      throw new Error(
        "Factory rulesMode 'split' requires version 'multifile' or 'full'. Change the Factory target version or use rulesMode 'monolith'."
      );
    }

    const hooksFile = resolveFactoryHooksFile(options?.targetConfig?.hooksFile);

    const output = super.format(ast, options);
    const hooksBlock = ast.blocks.find((block) => block.name === 'hooks');
    const hooks = hooksBlock ? extractHooks(hooksBlock) : [];
    const effectiveHooks = applyHookTargetOverrides(hooks, 'factory');
    const hookWarnings =
      hooksBlock && version !== 'simple' && effectiveHooks.some((hook) => hook.enabled !== false)
        ? getHookCompatibilityWarnings(hooks, 'factory').map((warning) => ({
            ...warning,
            location: hooksBlock.loc,
          }))
        : [];
    const warnings = [...hookWarnings, ...this.settingsWarnings(version, options)];

    const result: FormatterOutput = {
      ...output,
      ...(warnings.length > 0 ? { warnings: [...(output.warnings ?? []), ...warnings] } : {}),
      managedOutputDirectories: ['.factory/rules'],
      managedOutputFiles: FACTORY_MANAGED_FILES[hooksFile],
    };
    return version === 'full' ? appendEmptyToolListWarnings(result, ast, this.name) : result;
  }

  private settingsWarnings(version: string, options?: FormatOptions): FormatterWarning[] {
    return version === 'simple' ? [] : this.pickFactorySettings(options).warnings;
  }

  // ============================================================
  // Command File Generation (Factory-specific)
  // ============================================================

  protected override extractCommands(ast: Program): FactoryCommandConfig[] {
    const shortcuts = this.findBlock(ast, 'shortcuts');
    if (!shortcuts) return [];

    const commands: FactoryCommandConfig[] = [];
    const props = this.getProps(shortcuts.content);

    for (const [name, value] of Object.entries(props)) {
      const commandName = name.replace(/^\/+/, '');
      if (!this.isSafeName(commandName)) continue;

      if (value && typeof value === 'object' && !Array.isArray(value)) {
        // TextContent from auto-discovered command files or triple-quoted strings
        if (isTextContent(value)) {
          const content = this.valueToString(value);
          if (content.includes('\n')) {
            commands.push({
              name: commandName,
              description: commandName,
              content,
            });
          }
          continue;
        }

        const obj = value as Record<string, Value>;

        // Generate command file if it has prompt: true or multiline content
        if (obj['prompt'] === true || obj['content']) {
          const handoffs = this.extractHandoffs(obj['handoffs']).map((handoff) => ({
            ...handoff,
            agent: this.getNativeAgentName(ast, handoff.agent),
          }));
          commands.push({
            name: commandName,
            description: obj['description'] ? this.descriptionText(obj['description']) : name,
            argumentHint: obj['argumentHint'] ? this.valueToString(obj['argumentHint']) : undefined,
            content: obj['content'] ? this.valueToString(obj['content']) : '',
            agent: obj['agent']
              ? this.getNativeAgentName(ast, this.valueToString(obj['agent']))
              : undefined,
            handoffs: handoffs.length > 0 ? handoffs : undefined,
            tools:
              obj['tools'] && Array.isArray(obj['tools'])
                ? obj['tools'].map((t) => this.valueToString(t))
                : undefined,
          });
        }
      }
    }

    return commands;
  }

  protected override generateCommandFile(config: MarkdownCommandConfig): FormatterOutput {
    const factoryConfig = config as FactoryCommandConfig;
    const lines: string[] = [];

    // YAML frontmatter
    lines.push('---');
    lines.push(`description: ${this.yamlString(factoryConfig.description)}`);
    if (factoryConfig.argumentHint) {
      lines.push(`argument-hint: ${this.yamlString(factoryConfig.argumentHint)}`);
    }
    if (factoryConfig.agent) {
      lines.push(`agent: ${this.yamlPlain(factoryConfig.agent)}`);
    }
    if (factoryConfig.tools && factoryConfig.tools.length > 0) {
      const toolsArray = factoryConfig.tools.map((t) => this.yamlSingleQuoted(t)).join(', ');
      lines.push(`tools: [${toolsArray}]`);
    }
    if (factoryConfig.handoffs && factoryConfig.handoffs.length > 0) {
      lines.push('handoffs: ');
      for (const handoff of factoryConfig.handoffs) {
        lines.push(`  - label: ${this.yamlString(handoff.label)}`);
        lines.push(`    agent: ${this.yamlPlain(handoff.agent)}`);
        if (handoff.prompt) {
          lines.push(`    prompt: ${this.yamlString(handoff.prompt)}`);
        }
        if (handoff.send) {
          lines.push('    send: true');
        }
      }
    }
    lines.push('---');
    lines.push('');

    if (factoryConfig.content) {
      const dedentedContent = this.dedent(factoryConfig.content);
      lines.push(dedentedContent);
    }

    return {
      path: `.factory/commands/${factoryConfig.name}.md`,
      content: lines.join('\n') + '\n',
    };
  }

  // ============================================================
  // Skill File Generation (Factory-specific)
  // ============================================================

  protected override extractSkills(ast: Program, options?: FormatOptions): FactorySkillConfig[] {
    const skillsBlock = this.findBlock(ast, 'skills');
    if (!skillsBlock) return [];

    const skills: FactorySkillConfig[] = [];
    const props = this.getProps(skillsBlock.content);

    for (const [name, value] of Object.entries(props)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (!this.isSafeSkillName(name)) continue;
        if (!this.shouldIncludeSkill(name, options)) continue;
        const obj = value as Record<string, Value>;
        skills.push({
          name,
          description: obj['description'] ? this.descriptionText(obj['description']) : name,
          userInvocable: obj['userInvocable'] !== false,
          disableModelInvocation: obj['disableModelInvocation'] === true,
          content: obj['content'] ? this.valueToString(obj['content']) : '',
          allowedTools: skillTools(obj['allowedTools']),
          resources:
            obj['resources'] && Array.isArray(obj['resources'])
              ? (obj['resources'] as Array<Record<string, Value>>).map((r) => ({
                  relativePath: r['relativePath'] as string,
                  content: r['content'] as string,
                  executable: typeof r['executable'] === 'boolean' ? r['executable'] : undefined,
                }))
              : undefined,
          rawFrontmatter:
            typeof obj['__rawFrontmatter'] === 'string' ? obj['__rawFrontmatter'] : undefined,
          examples: this.extractSkillExamples(obj),
          outputDir: typeof obj['__outputDir'] === 'string' ? obj['__outputDir'] : undefined,
        });
      }
    }

    return skills;
  }

  private allowedToolsLines({ allowedTools = [] }: FactorySkillConfig): string[] {
    const tools = allowedTools.map((tool) => this.yamlDoubleQuoted(tool)).join(', ');
    return tools === '' ? [] : [`allowed-tools: [${tools}]`];
  }

  protected override generateSkillFile(
    config: MarkdownSkillConfig,
    options?: FormatOptions
  ): FormatterOutput {
    const factoryConfig = config as FactorySkillConfig;
    const lines: string[] = [];

    // Factory uses hyphens in skill names (e.g. speckit-plan, not speckit.plan)
    const skillName = factoryConfig.name.replace(/\./g, '-');

    // YAML frontmatter — filter raw frontmatter to only Factory-supported fields
    lines.push('---');
    if (factoryConfig.rawFrontmatter) {
      const filteredFrontmatter = this.filterFactoryFrontmatter(factoryConfig.rawFrontmatter);
      lines.push(
        this.mergeRequiredSkillFrontmatter(
          filteredFrontmatter.join('\n'),
          skillName,
          factoryConfig.description
        ),
        ...this.allowedToolsLines(factoryConfig)
      );
    } else {
      lines.push(
        `name: ${this.yamlString(skillName)}`,
        `description: ${this.yamlString(factoryConfig.description)}`
      );

      // Only emit non-default values (user-invocable defaults to true)
      if (factoryConfig.userInvocable === false) {
        lines.push('user-invocable: false');
      }

      // Only emit non-default values (disable-model-invocation defaults to false)
      if (factoryConfig.disableModelInvocation === true) {
        lines.push('disable-model-invocation: true');
      }

      lines.push(...this.allowedToolsLines(factoryConfig));
    }

    lines.push('---');
    lines.push('');

    // Skill content is a standalone file - preserve verbatim without Prettier normalization
    const body = this.withSkillExamples(
      factoryConfig.content ? this.dedent(factoryConfig.content) : '',
      factoryConfig.examples
    );
    if (body) {
      lines.push(body);
    }

    const skillDirPath = this.resolveSkillDir(
      '.factory/skills',
      factoryConfig.name,
      factoryConfig.outputDir,
      options
    );
    const resourceFiles = this.sanitizeResourceFiles(factoryConfig.resources, skillDirPath);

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
  // Droid File Generation (Factory-specific)
  // ============================================================

  protected override extractAgents(ast: Program, options?: FormatOptions): FactoryDroidConfig[] {
    const agentsBlock = this.findBlock(ast, 'agents');
    if (!agentsBlock) return [];

    const droids: FactoryDroidConfig[] = [];
    const props = this.getProps(agentsBlock.content);

    for (const [name, value] of Object.entries(props)) {
      if (!this.isSafeAgentName(name)) continue;
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const droid = this.parseDroid(ast, name, value as Record<string, Value>, options);
      if (droid) droids.push(droid);
    }

    return droids;
  }

  /**
   * Build one droid config, or undefined when it has no description.
   */
  private parseDroid(
    ast: Program,
    name: string,
    obj: Record<string, Value>,
    options?: FormatOptions
  ): FactoryDroidConfig | undefined {
    const description = obj['description'] ? this.descriptionText(obj['description']) : '';
    if (!description) return undefined; // description is required

    return {
      name: this.getNativeAgentName(ast, name),
      description,
      content: obj['content'] ? this.valueToString(obj['content']) : '',
      model: this.droidModel(obj['model'], options),
      reasoningEffort: this.parseReasoningEffort(obj['reasoningEffort']),
      specModel: this.droidModel(obj['specModel'], options),
      specReasoningEffort: this.parseReasoningEffort(obj['specReasoningEffort']),
      tools: this.parseDroidTools(obj['tools']),
      mcpServers: this.parseMcpServerNames(obj['mcpServers']),
    };
  }

  /**
   * Map a model reference to a Factory model ID through the model catalog.
   * Names missing from the catalog pass through unchanged.
   */
  private droidModel(value: Value | undefined, options?: FormatOptions): string | undefined {
    if (!value) return undefined;
    return toTargetModel(this.valueToString(value), this.name, options?.models);
  }

  protected override generateAgentFile(config: MarkdownAgentConfig): FormatterOutput {
    const droidConfig = config as FactoryDroidConfig;
    const lines: string[] = [];

    // YAML frontmatter
    lines.push('---');
    lines.push(`name: ${this.yamlPlain(droidConfig.name)}`);

    if (droidConfig.description) {
      lines.push(`description: ${this.yamlString(droidConfig.description)}`);
    }

    if (droidConfig.model) {
      lines.push(`model: ${this.yamlString(droidConfig.model)}`);
    }

    if (droidConfig.reasoningEffort) {
      lines.push(`reasoningEffort: ${droidConfig.reasoningEffort}`);
    }

    if (droidConfig.specModel) {
      lines.push(`specModel: ${this.yamlString(droidConfig.specModel)}`);
    }

    if (droidConfig.specReasoningEffort) {
      lines.push(`specReasoningEffort: ${droidConfig.specReasoningEffort}`);
    }

    if (droidConfig.tools) {
      if (typeof droidConfig.tools === 'string') {
        lines.push(`tools: ${droidConfig.tools}`);
      } else if (Array.isArray(droidConfig.tools) && droidConfig.tools.length > 0) {
        const toolsArray = droidConfig.tools.map((t) => this.yamlDoubleQuoted(t)).join(', ');
        lines.push(`tools: [${toolsArray}]`);
      }
    }

    if (droidConfig.mcpServers && droidConfig.mcpServers.length > 0) {
      const mcpArray = droidConfig.mcpServers.map((s) => this.yamlDoubleQuoted(s)).join(', ');
      lines.push(`mcpServers: [${mcpArray}]`);
    }

    lines.push('---');
    lines.push('');

    if (droidConfig.content) {
      const dedentedContent = this.dedent(droidConfig.content);
      lines.push(dedentedContent);
    }

    return {
      path: `.factory/droids/${droidConfig.name}.md`,
      content: lines.join('\n') + '\n',
    };
  }

  // ============================================================
  // Guard Skills Extraction (Factory-specific)
  // ============================================================

  /**
   * Extract FactorySkillConfig entries from @guards named entries that have applyTo arrays.
   * Skips unsafe names and names that collide with existing skill names.
   */
  private extractGuardSkills(ast: Program, existingSkillNames: Set<string>): FactorySkillConfig[] {
    const guardsBlock = this.findBlock(ast, 'guards');
    if (!guardsBlock) return [];

    const skills: FactorySkillConfig[] = [];
    const props = this.getProps(guardsBlock.content);

    for (const [rawName, value] of Object.entries(props)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;

      const obj = value as Record<string, Value>;

      // Only process named entries that have an applyTo array
      if (!obj['applyTo'] || !Array.isArray(obj['applyTo'])) continue;

      // Normalize dots to hyphens
      const name = rawName.replace(/\./g, '-');

      if (!this.isSafeSkillName(name)) continue;
      if (existingSkillNames.has(name)) continue;

      const applyTo = (obj['applyTo'] as Value[]).map((g) => this.valueToString(g));
      const baseDesc = obj['description'] ? this.descriptionText(obj['description']) : name;
      const enrichedDesc =
        applyTo.length > 0 ? `${baseDesc} (applies to: ${applyTo.join(', ')})` : baseDesc;

      skills.push({
        name,
        description: enrichedDesc,
        userInvocable: true,
        disableModelInvocation: false,
        content: obj['content'] ? this.valueToString(obj['content']) : '',
      });
    }

    return skills;
  }

  /**
   * Extract guard skills unless guardsAsSkills is explicitly false.
   */
  private maybeExtractGuardSkills(
    ast: Program,
    regularSkills: FactorySkillConfig[],
    options: FormatOptions | undefined
  ): FactorySkillConfig[] {
    if (options?.targetConfig?.guardsAsSkills === false) return [];
    const existingNames = new Set(regularSkills.map((s) => s.name));
    return this.extractGuardSkills(ast, existingNames).filter((skill) =>
      this.shouldIncludeSkill(skill.name, options)
    );
  }

  /**
   * Append a "Path-specific Skills" listing section to sections when guard skills exist
   * and guardsSkillsListing is not explicitly false.
   */
  private maybeAddGuardSkillsListing(
    guardSkills: FactorySkillConfig[],
    sections: string[],
    options: FormatOptions | undefined
  ): void {
    if (guardSkills.length === 0) return;
    if (options?.targetConfig?.guardsSkillsListing === false) return;

    const lines = guardSkills.map((s) => `- **${s.name}**: ${s.description}`);
    sections.push(`## Path-specific Skills\n\n${lines.join('\n')}\n`);
  }

  // ============================================================
  // Always-on Rule File Generation (Factory-specific)
  // ============================================================

  /**
   * Generate deterministic always-on rule files in source property order.
   */
  private generateRuleFiles(ast: Program, options?: FormatOptions): FactoryRuleFile[] {
    if (options?.targetConfig?.rulesMode !== 'split') return [];

    const renderer = this.createRenderer(options);
    const files: FactoryRuleFile[] = [];
    const standards = this.findBlock(ast, 'standards');

    if (standards) {
      const usedSlugs = new Set<string>();
      for (const [topic, value] of Object.entries(this.getProps(standards.content))) {
        const items = this.extractRuleItems(value);
        if (items.length === 0) continue;

        const semantic = this.getSemanticRuleInfo(topic);
        const label = semantic
          ? this.getSectionName(ast, semantic.sectionName, semantic.label)
          : this.humanizeLabel(topic);
        const path =
          semantic?.path ??
          `.factory/rules/standards/${this.createStableRuleSlug(topic, usedSlugs)}.md`;
        const content = `# ${label}\n\n${renderer.escapeText(renderer.renderList(items))}\n`;
        files.push({ label, path, content });
      }

      // Free-form text has no topic, so it gets a rule file of its own.
      // Its headings nest as h2 under the "# Standards" title.
      const text = this.standardsText(ast, 2);
      if (text) {
        files.push({
          label: 'Standards',
          path: '.factory/rules/standards.md',
          content: `# ${resolveSourceSectionTitle(ast, 'code-standards') ?? 'Standards'}\n\n${text}\n`,
        });
      }
    }

    const knowledge = this.splitKnowledge(ast, renderer);
    if (knowledge) {
      files.push({
        label: 'Knowledge',
        path: '.factory/rules/knowledge.md',
        content: `# ${this.getSectionName(ast, 'knowledge')}\n\n${knowledge}\n`,
      });
    }

    const restrictions = this.restrictions(ast, renderer);
    if (restrictions) {
      files.push({
        label: 'Restrictions',
        path: '.factory/rules/restrictions.md',
        content: this.promoteSectionHeading(restrictions, this.getSectionName(ast, 'restrictions')),
      });
    }

    const examples = this.examples(ast, renderer);
    if (examples) {
      files.push({
        label: 'Examples',
        path: '.factory/rules/examples.md',
        content: this.promoteSectionHeading(examples, this.getSectionName(ast, 'examples')),
      });
    }

    return files;
  }

  /** The fields of `@knowledge`, then its text. The fields go first, so no heading takes them. */
  private splitKnowledge(ast: Program, renderer: ConventionRenderer): string {
    const text = this.knowledgeContent(ast, renderer, false);
    const fields = this.knowledgeFields(ast, null);
    const list = fields && renderer.escapeText(renderer.renderList(fields.items));
    return [list, text?.trim()].filter(Boolean).join('\n\n');
  }

  private addSplitRulesIndex(
    sections: string[],
    ruleFiles: FactoryRuleFile[],
    options?: FormatOptions
  ): void {
    if (ruleFiles.length === 0) return;

    const outputPath = this.getOutputPath(options).replace(/\\/g, '/');
    const outputDirectory = posix.dirname(outputPath);
    const links = ruleFiles.map((rule) => {
      const relativePath = posix.relative(outputDirectory, rule.path);
      return `- [${rule.label}](${relativePath})`;
    });
    const intro =
      'Always-on rules live in `.factory/rules/`. Review the relevant rule file before editing related code:';
    sections.push(`## Rules\n\n${intro}\n\n${links.join('\n')}\n`);
  }

  private isProjectRelativeOutputPath(outputPath: string): boolean {
    const normalized = outputPath.replace(/\\/g, '/');
    return (
      normalized.length > 0 &&
      !posix.isAbsolute(normalized) &&
      !/^[a-z]:/i.test(normalized) &&
      !normalized.split('/').some((segment) => segment === '..')
    );
  }

  private addLeanSections(ast: Program, sections: string[], options?: FormatOptions): void {
    const renderer = this.createRenderer(options);
    this.addSection(sections, this.project(ast, renderer));
    this.addSection(sections, this.techStack(ast, renderer));
    this.addSection(sections, this.architecture(ast, renderer));
    this.addSection(sections, this.context(ast, renderer));
    this.addSection(sections, this.commands(ast, renderer));
    this.addSection(sections, this.postWork(ast, renderer));
  }

  private getSemanticRuleInfo(
    topic: string
  ): { label: string; path: string; sectionName: SectionNameKey } | undefined {
    const semanticRules: Record<
      string,
      { label: string; path: string; sectionName: SectionNameKey }
    > = {
      git: {
        label: 'Git Workflows',
        path: '.factory/rules/git-workflows.md',
        sectionName: 'gitCommits',
      },
      config: {
        label: 'Configuration',
        path: '.factory/rules/configuration.md',
        sectionName: 'configFiles',
      },
      documentation: {
        label: 'Documentation',
        path: '.factory/rules/documentation.md',
        sectionName: 'documentation',
      },
      diagrams: {
        label: 'Diagrams',
        path: '.factory/rules/diagrams.md',
        sectionName: 'diagrams',
      },
    };
    return semanticRules[topic];
  }

  private extractRuleItems(value: Value): string[] {
    if (value === null || value === undefined || value === false) return [];
    if (Array.isArray(value)) {
      return value.map((item) => this.ruleValueToString(item)).filter((item) => item.length > 0);
    }
    if (typeof value === 'object' && !isParserNode(value)) {
      const items: string[] = [];
      for (const [key, nestedValue] of Object.entries(value as Record<string, Value>)) {
        if (nestedValue === null || nestedValue === undefined || nestedValue === false) continue;
        const label = this.humanizeLabel(key);
        if (nestedValue === true) {
          items.push(label);
          continue;
        }
        const rendered = this.ruleValueToString(nestedValue);
        if (rendered) items.push(labelled(label, rendered));
      }
      return items;
    }

    const rendered = this.ruleValueToString(value);
    return rendered ? [rendered] : [];
  }

  private ruleValueToString(value: Value): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return blockText(value);
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) {
      return joinValues(
        value.map((item) => this.ruleValueToString(item)).filter((item) => item.length > 0)
      );
    }
    if (isParserNode(value)) {
      return this.valueToString(value);
    }
    return joinValues(
      Object.entries(value as Record<string, Value>)
        .map(([key, nestedValue]) => {
          const rendered = this.ruleValueToString(nestedValue);
          return rendered ? labelled(this.humanizeLabel(key), rendered) : '';
        })
        .filter((item) => item.length > 0)
    );
  }

  private createStableRuleSlug(topic: string, usedSlugs: Set<string>): string {
    let base =
      topic
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'topic';

    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) {
      base = `rule-${base}`;
    }

    let slug = base;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${base}-${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(slug);
    return slug;
  }

  private promoteSectionHeading(section: string, label: string): string {
    const heading = `## ${label}`;
    const trimmed = section.trim();
    const content = trimmed.startsWith(heading)
      ? `# ${label}${trimmed.slice(heading.length)}`
      : `# ${label}\n\n${trimmed}`;
    return `${content}\n`;
  }

  // ============================================================
  // Multifile & Full Mode Overrides (adds guard skill extraction)
  // ============================================================

  protected override formatMultifile(ast: Program, options?: FormatOptions): FormatterOutput {
    const renderer = this.createRenderer(options);
    const additionalFiles: FormatterOutput[] = [];

    if (this.config.hasCommands) {
      const commands = this.extractCommands(ast);
      for (const command of commands) {
        additionalFiles.push(this.generateCommandFile(command));
      }
    }

    const regularSkills: FactorySkillConfig[] = [];
    if (this.config.hasSkills && this.config.skillsInMultifile) {
      const skills = this.extractSkills(ast, options);
      for (const skill of skills) {
        additionalFiles.push(this.generateSkillFile(skill, options));
        regularSkills.push(skill as FactorySkillConfig);
      }
    }

    const guardSkills = this.maybeExtractGuardSkills(ast, regularSkills, options);
    for (const skill of guardSkills) {
      additionalFiles.push(this.generateSkillFile(skill, options));
    }

    const ruleFiles = this.generateRuleFiles(ast, options);
    additionalFiles.push(...ruleFiles);

    // Main file content
    const sections: string[] = [];
    if (renderer.getConvention().name === 'markdown') {
      sections.push(`${this.config.mainFileHeader}\n`);
    }
    if (options?.targetConfig?.rulesMode === 'split') {
      this.addLeanSections(ast, sections, options);
      this.addSplitRulesIndex(sections, ruleFiles, options);
    } else {
      this.addCommonSections(ast, renderer, sections);
    }
    this.maybeAddGuardSkillsListing(guardSkills, sections, options);

    // Generate MCP config and hook settings
    additionalFiles.push(...this.generateFactoryConfigFiles(ast, options));

    return {
      path: this.getOutputPath(options),
      content: sections.join('\n'),
      additionalFiles: additionalFiles.length > 0 ? additionalFiles : undefined,
      managedOutputDirectories: ['.factory/rules'],
    };
  }

  protected override formatFull(ast: Program, options?: FormatOptions): FormatterOutput {
    const renderer = this.createRenderer(options);
    const additionalFiles: FormatterOutput[] = [];

    if (this.config.hasCommands) {
      const commands = this.extractCommands(ast);
      for (const command of commands) {
        additionalFiles.push(this.generateCommandFile(command));
      }
    }

    const regularSkills: FactorySkillConfig[] = [];
    if (this.config.hasSkills) {
      const skills = this.extractSkills(ast, options);
      for (const skill of skills) {
        additionalFiles.push(this.generateSkillFile(skill, options));
        regularSkills.push(skill as FactorySkillConfig);
      }
    }

    const guardSkills = this.maybeExtractGuardSkills(ast, regularSkills, options);
    for (const skill of guardSkills) {
      additionalFiles.push(this.generateSkillFile(skill, options));
    }

    if (this.config.hasAgents) {
      const agents = this.extractAgents(ast, options);
      for (const agent of agents) {
        additionalFiles.push(this.generateAgentFile(agent));
      }
    }

    const ruleFiles = this.generateRuleFiles(ast, options);
    additionalFiles.push(...ruleFiles);

    // Main file content
    const sections: string[] = [];
    if (renderer.getConvention().name === 'markdown') {
      sections.push(`${this.config.mainFileHeader}\n`);
    }
    if (options?.targetConfig?.rulesMode === 'split') {
      this.addLeanSections(ast, sections, options);
      this.addSplitRulesIndex(sections, ruleFiles, options);
    } else {
      this.addCommonSections(ast, renderer, sections);
    }
    this.maybeAddGuardSkillsListing(guardSkills, sections, options);

    // Generate MCP config and hook settings
    additionalFiles.push(...this.generateFactoryConfigFiles(ast, options));

    return {
      path: this.getOutputPath(options),
      content: sections.join('\n'),
      additionalFiles: additionalFiles.length > 0 ? additionalFiles : undefined,
      managedOutputDirectories: ['.factory/rules'],
    };
  }

  private pickFactorySettings(options?: FormatOptions): ReturnType<typeof pickTargetSettings> {
    return pickTargetSettings(
      options?.targetConfig?.settings,
      ['model', 'enabledPlugins'],
      'factory',
      '.factory/settings.json'
    );
  }

  /**
   * Generate MCP config and hook settings files for Factory.
   * Returns additional FormatterOutput entries to merge into the output.
   */
  private generateFactoryConfigFiles(ast: Program, options?: FormatOptions): FormatterOutput[] {
    const files: FormatterOutput[] = [];
    const settings = this.pickFactorySettings(options).settings;
    const hooksInSettings = options?.targetConfig?.hooksFile === 'settings.json';

    // Generate .factory/mcp.json from @mcpServers block
    const mcpServersBlock = findMcpServersBlock(ast);
    if (mcpServersBlock) {
      const servers = extractMcpServers(mcpServersBlock);
      if (servers.length > 0) {
        files.push({
          path: '.factory/mcp.json',
          content: serializeMcpServersToJsonString(servers),
        });
      }
    }

    // Factory reads .factory/hooks.json first and falls back to the
    // settings.json `hooks` key only when hooks.json is absent.
    const factoryHooks = this.generateHooksFromAst(ast);
    if (factoryHooks && hooksInSettings) {
      settings['hooks'] = factoryHooks;
    } else if (factoryHooks) {
      files.push({
        path: '.factory/hooks.json',
        // hooks.json is keyed directly by event name; only settings.json wraps it in `hooks`.
        content: JSON.stringify(factoryHooks, null, 2) + '\n',
      });
    }

    if (Object.keys(settings).length > 0) {
      files.push({
        path: '.factory/settings.json',
        content: JSON.stringify(settings, null, 2) + '\n',
      });
    }

    // Generate .factory/plugins.json from @plugins block
    const pluginsBlock = findPluginsBlock(ast);
    if (pluginsBlock) {
      const plugins = extractPlugins(pluginsBlock);
      if (plugins.length > 0) {
        files.push({
          path: '.factory/plugins.json',
          content: serializePluginsToJson(plugins),
        });
      }
    }

    return files;
  }

  private generateHooksFromAst(ast: Program): Record<string, unknown[]> | undefined {
    const hooksBlock = ast.blocks.find((b) => b.name === 'hooks');
    if (!hooksBlock) return undefined;
    const hooks = extractHooks(hooksBlock);
    if (hooks.length === 0) return undefined;
    const factoryHooks = generateFactoryHooks(hooks);
    return Object.keys(factoryHooks).length > 0 ? factoryHooks : undefined;
  }

  private parseReasoningEffort(value: Value | undefined): FactoryReasoningEffort | undefined {
    if (!value) return undefined;
    const str = this.valueToString(value);
    const valid: FactoryReasoningEffort[] = ['low', 'medium', 'high'];
    return valid.includes(str as FactoryReasoningEffort)
      ? (str as FactoryReasoningEffort)
      : undefined;
  }

  private parseDroidTools(value: Value | undefined): string | string[] | undefined {
    if (!value) return undefined;
    const text = textField(value);
    // A list written on several lines is not one YAML value.
    if (text !== undefined)
      return /(?:^-)|[\r\n]/.test(text) ? splitToolList(text) : this.yamlString(text);
    if (Array.isArray(value)) {
      const arr = value.map((v) => this.valueToString(v)).filter((s) => s.length > 0);
      return arr.length > 0 ? arr : undefined;
    }
    return this.valueToString(value);
  }

  /**
   * Parse mcpServers field from agent config.
   * Accepts array of strings or object with server names as keys.
   */
  private parseMcpServerNames(value: Value | undefined): string[] | undefined {
    // A plain string is not a list of servers here. A text block is.
    const names = typeof value === 'string' ? [] : nameList(value);
    return names.length > 0 ? names : undefined;
  }

  // ============================================================
  // Handoff Extraction (Factory-specific)
  // ============================================================

  private extractHandoffs(value: Value | undefined): FactoryHandoff[] {
    if (!value || !Array.isArray(value)) return [];

    const handoffs: FactoryHandoff[] = [];
    for (const item of value) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const obj = item as Record<string, Value>;
        const label = obj['label'] ? this.valueToString(obj['label']) : '';
        const agent = obj['agent'] ? this.valueToString(obj['agent']) : '';
        const prompt = obj['prompt'] ? this.valueToString(obj['prompt']) : '';

        if (label && agent) {
          handoffs.push({
            label,
            agent,
            prompt,
            send: obj['send'] === true ? true : undefined,
          });
        }
      }
    }

    return handoffs;
  }

  // ============================================================
  // Frontmatter Filtering (Factory-specific)
  // ============================================================

  /**
   * The frontmatter fields of a skill which decide how Factory uses it. They are kept as they are.
   *
   * @see https://docs.factory.com/harness/skills
   */
  private static readonly FACTORY_SKILL_FRONTMATTER_FIELDS = new Set([
    'name',
    'description',
    'user-invocable',
    'disable-model-invocation',
  ]);

  /**
   * The other documented fields, which are only information. They are kept when the value has the
   * documented shape: a map for `metadata`, one text for the others. A list in `compatibility`,
   * which other tools take, is not documented for Factory.
   */
  private static readonly FACTORY_SKILL_INFO_FIELDS = new Set([
    'license',
    'compatibility',
    'version',
    'metadata',
  ]);

  /** Droid needs a boolean. `"false"` in quotes says what it means, other values do not. */
  private enabledLine(value: unknown): string[] {
    const text = String(value).trim().toLowerCase();
    return text === 'true' || text === 'false' ? [`enabled: ${text}`] : [];
  }

  /**
   * The source of a value without quotes which a YAML reader can take as a number, a boolean or a
   * date, in a field which Factory documents as text. The source keeps `1.10` as it is.
   */
  private unquotedNonText(name: string, value: unknown): string | undefined {
    if (!FactoryFormatter.FACTORY_SKILL_INFO_FIELDS.has(name)) return undefined;
    if (!isScalar(value) || value.type !== 'PLAIN' || value.source === undefined) return undefined;
    // YAML 1.1 also has dates and yes/no, and some readers still take them.
    const isText =
      typeof value.value === 'string' &&
      typeof parse(value.source, { version: '1.1' }) === 'string';
    return isText ? undefined : value.source;
  }

  private isFactorySkillField(name: string, value: unknown): boolean {
    if (FactoryFormatter.FACTORY_SKILL_FRONTMATTER_FIELDS.has(name)) return true;
    if (!FactoryFormatter.FACTORY_SKILL_INFO_FIELDS.has(name)) return false;
    return name === 'metadata' ? isMap(value) : isScalar(value) && value.value !== null;
  }

  /**
   * Filter raw YAML frontmatter to only include fields that Factory AI
   * documents for skill SKILL.md files. Fields such as `argument-hint` and
   * `model`, and comments, are left out. The `allowed-tools` of a skill are
   * written from its merged tools, as for a skill without a SKILL.md.
   *
   * The frontmatter is parsed as YAML and each kept key is copied from the
   * source text as it is, so quoting and folded lines do not change.
   *
   * @param rawFrontmatter - Raw YAML frontmatter string (between --- markers)
   * @returns Array of filtered frontmatter lines
   */
  private filterFactoryFrontmatter(rawFrontmatter: string): string[] {
    const document = parseDocument(rawFrontmatter);
    if (document.errors.length > 0) {
      return this.filterFactoryFrontmatterLines(rawFrontmatter);
    }
    if (document.contents === null) return [];
    if (!isMap(document.contents)) {
      return this.filterFactoryFrontmatterLines(rawFrontmatter);
    }

    const filtered: string[] = [];
    for (const pair of document.contents.items) {
      if (!isScalar(pair.key) || !pair.key.range) continue;
      const name = String(pair.key.value);
      if (name === 'enabled') {
        filtered.push(...this.enabledLine(isScalar(pair.value) ? pair.value.value : undefined));
        continue;
      }
      if (!this.isFactorySkillField(name, pair.value)) continue;
      const start = pair.key.range[0];
      // range[1] is the end of the value itself, before any trailing comment
      const end = isNode(pair.value) && pair.value.range ? pair.value.range[1] : pair.key.range[1];
      const source = rawFrontmatter.slice(start, end).trimEnd();
      const text = this.unquotedNonText(name, pair.value);
      filtered.push(...(text === undefined ? source.split('\n') : [`${name}: "${text}"`]));
    }
    return filtered;
  }

  /**
   * Line based filter, used only when the frontmatter is not valid YAML. It does not know the
   * shape of a value, so it keeps only the fields which decide how Factory uses the skill.
   */
  private filterFactoryFrontmatterLines(rawFrontmatter: string): string[] {
    // A top-level key starts at column 0. Everything indented below it, blank
    // lines included, belongs to that key: nested maps, lists, and the lines
    // of a folded or literal scalar such as `Produces: x` inside a description.
    const filtered: string[] = [];
    // Blank lines are kept only inside a value, for example a literal block.
    let pendingBlank: string[] = [];
    let keep = true;

    for (const line of rawFrontmatter.split('\n')) {
      if (line.trim() === '') {
        pendingBlank.push(line);
        continue;
      }
      const atColumnZero = !/^\s/.test(line);
      if (atColumnZero) {
        pendingBlank = [];
        if (line.startsWith('#')) continue;
        const enabled = /^enabled\s*:(.*)$/.exec(line);
        if (enabled) {
          keep = false;
          const value = enabled[1]!.split(' #')[0]!.trim();
          filtered.push(...this.enabledLine(value.replace(/^(["'])(.*)\1$/, '$2')));
          continue;
        }
        const keyMatch = /^([a-zA-Z][a-zA-Z0-9_-]*)\s*:/.exec(line);
        keep =
          keyMatch !== null && FactoryFormatter.FACTORY_SKILL_FRONTMATTER_FIELDS.has(keyMatch[1]!);
      }
      if (keep) {
        filtered.push(...pendingBlank, line);
      }
      pendingBlank = [];
    }

    return filtered;
  }

  /**
   * Filter the frontmatter of an externally-supplied SKILL.md file (such as
   * the bundled PromptScript skill injected by the compiler) so it only
   * contains fields Factory AI recognises. The body is preserved verbatim.
   * Files without a YAML frontmatter block are returned unchanged.
   */
  override transformInjectedSkillContent(content: string): string {
    if (!content.startsWith('---')) return content;

    const closing = content.indexOf('\n---', 3);
    if (closing === -1) return content;

    const rawFrontmatter = content.slice(4, closing);
    const body = content.slice(closing + 4); // skip closing ---
    const filteredLines = this.filterFactoryFrontmatter(rawFrontmatter);
    const filteredFrontmatter = filteredLines.join('\n');

    return `---\n${filteredFrontmatter}\n---${body}`;
  }
}
