import type { Block, Program, Value } from '@promptscript/core';
import { BaseFormatter } from '../base-formatter.js';
import { GlobCategorizer } from '../extractors/glob-categorizer.js';
import type { FormatOptions, FormatterOutput } from '../types.js';
import {
  applyHookTargetOverrides,
  extractHooks,
  generateCursorHooks,
  getHookCompatibilityWarnings,
} from '../hook-adapters.js';
import { appendTargetHookCapabilityWarnings } from '../hook-capability-warnings.js';
import { appendAgentCapabilityWarnings } from '../agent-capability-warnings.js';
import { appendModelCompatibilityWarnings, toTargetModel } from '../model-mapping.js';
import {
  findMcpServersBlock,
  extractMcpServers,
  serializeMcpServersToJsonString,
} from '../mcp-helpers.js';
import { findPluginsBlock, extractPlugins, serializePluginsToJson } from '../plugin-helpers.js';
import { resolveSectionTitle, resolveSourceSectionTitle } from '../section-title-resolver.js';
import { applyAgentTargeting } from '../agent-targeting.js';

/**
 * Supported Cursor format versions.
 *
 * - `modern`: MDC format with YAML frontmatter (`.cursor/rules/project.mdc`)
 * - `multifile`: Multiple MDC files with glob-based targeting
 * - `legacy`: Plain text (`.cursorrules`) — deprecated
 * - `agents-md`: Plain markdown at `AGENTS.md` (Cursor 2.4+)
 *
 * @note The `frontmatter` alias has been removed from this type. It is still
 * accepted by the formatter as a silent fallback to `modern` for backward
 * compatibility, but it no longer appears in autocomplete.
 */
export type CursorVersion = 'modern' | 'legacy' | 'multifile' | 'agents-md' | 'full';

/**
 * Cursor reads skills from the interoperable `.agents/skills` layout it shares
 * with the other AGENTS.md ecosystem targets.
 */
const CURSOR_SKILL_BASE_PATH = '.agents/skills';

/**
 * Cursor formatter version information.
 */
export const CURSOR_VERSIONS = {
  modern: {
    name: 'modern',
    description:
      'MDC format with YAML frontmatter (.cursor/rules/project.mdc) + slash commands (.cursor/commands/)',
    outputPath: '.cursor/rules/project.mdc',
    cursorVersion: '0.45+',
    introduced: '2024-12',
  },
  'agents-md': {
    name: 'agents-md',
    description: 'Plain markdown at AGENTS.md (Cursor 2.4+) — no frontmatter required',
    outputPath: 'AGENTS.md',
    cursorVersion: '2.4+',
    introduced: '2025-06',
  },
  full: {
    name: 'full',
    description:
      'MDC + skills (.agents/skills/<name>/SKILL.md) + subagents (.cursor/agents/<name>.md)',
    outputPath: '.cursor/rules/project.mdc',
    cursorVersion: '2.5+',
    introduced: '2025-06',
  },
  multifile: {
    name: 'multifile',
    description: 'Multiple MDC files with glob-based targeting + slash commands',
    outputPath: '.cursor/rules/project.mdc',
    cursorVersion: '0.45+',
    introduced: '2024-12',
  },
  legacy: {
    name: 'legacy',
    description: 'Plain text format (.cursorrules) - DEPRECATED',
    outputPath: '.cursorrules',
    cursorVersion: '< 0.45',
    deprecated: true,
    deprecatedSince: '2024-12',
  },
} as const;

/**
 * Configuration for glob-based rule files.
 */
interface GlobConfig {
  /** Name used for the output file */
  name: string;
  /** Glob patterns to match */
  patterns: string[];
  /** Custom content for named entries (overrides auto-generated content) */
  content?: string;
  /** Description for frontmatter */
  description: string;
}

/**
 * Formatter for Cursor rules and commands.
 *
 * Supports four versions:
 * - **modern** (default): `.cursor/rules/project.mdc` with YAML frontmatter
 *   + `.cursor/commands/*.md` for multi-line shortcuts
 * - **multifile**: Multiple MDC files with glob-based targeting + commands
 * - **legacy**: `.cursorrules` plain text (deprecated, no commands)
 * - **agents-md**: Plain markdown at `AGENTS.md` (Cursor 2.4+) — no frontmatter
 *
 * ## Slash Commands (Cursor 1.6+)
 *
 * Multi-line `@shortcuts` are automatically converted to executable
 * slash commands in `.cursor/commands/`:
 *
 * ```promptscript
 * @shortcuts {
 *   // Single-line → stays in rules as documentation
 *   "/review": "Review code quality"
 *
 *   // Multi-line → becomes .cursor/commands/test.md
 *   "/test": \"""
 *     Write unit tests using:
 *     - Vitest as the test runner
 *     - AAA pattern
 *   \"""
 * }
 * ```
 *
 * @example
 * ```yaml
 * # Modern format (default)
 * targets:
 *   - cursor
 *
 * # Legacy format for older Cursor versions
 * targets:
 *   - cursor:
 *       version: legacy
 * ```
 *
 * @see https://cursor.com/docs/context/rules
 * @see https://cursor.com/changelog/1-6
 */
export class CursorFormatter extends BaseFormatter {
  readonly name = 'cursor';
  readonly outputPath = CURSOR_VERSIONS.modern.outputPath;
  readonly description = 'Cursor rules (MDC with frontmatter)';
  readonly defaultConvention = 'markdown';

  /**
   * Get supported versions for this formatter.
   */
  static getSupportedVersions(): typeof CURSOR_VERSIONS {
    return CURSOR_VERSIONS;
  }

  override referencesMode(): 'directory' | 'inline' | 'none' {
    return 'inline';
  }

  override getDotDir(): string | null {
    return '.cursor';
  }

  override getSkillBasePath(): string | null {
    return CURSOR_SKILL_BASE_PATH;
  }

  override getSkillFileName(): string | null {
    return 'SKILL.md';
  }

  format(input: Program, options?: FormatOptions): FormatterOutput {
    this.startFormat(options);
    const ast = this.resolveTextValues(
      applyAgentTargeting(input, this.name, options?.targetConfig)
    );
    // Validate convention - Cursor only supports markdown
    const convention = options?.convention ?? this.defaultConvention;
    if (convention !== 'markdown') {
      const conventionName = typeof convention === 'string' ? convention : 'custom';
      throw new Error(
        `Cursor formatter does not support '${conventionName}' convention. ` +
          `Only 'markdown' convention is supported for Cursor targets.`
      );
    }

    const version = this.resolveVersion(options?.version);

    let output: FormatterOutput;
    if (version === 'legacy') {
      output = this.formatLegacy(ast, options);
    } else if (version === 'multifile') {
      output = this.formatMultifile(ast, options);
    } else if (version === 'agents-md') {
      output = this.formatAgentsMd(ast, options);
    } else if (version === 'full') {
      // Full mode emits hooks and reports per-hook compatibility warnings.
      output = this.formatFull(ast, options);
    } else {
      output = this.formatModern(ast, options);
    }

    if (version !== 'full') {
      const hooksBlock = this.findBlock(ast, 'hooks');
      const hooks = hooksBlock ? extractHooks(hooksBlock) : [];
      const effectiveHooks = applyHookTargetOverrides(hooks, 'cursor');
      if (hooksBlock && effectiveHooks.some((hook) => hook.enabled !== false)) {
        // The Cursor-specific PS4002 below already reports the omission, so
        // skip the generic hook capability warning to avoid a duplicate.
        // Agent field loss still deserves PS4003 on this path.
        const withAgentWarnings = appendAgentCapabilityWarnings(output, ast, this.name, version);
        return {
          ...withAgentWarnings,
          warnings: [
            ...(withAgentWarnings.warnings ?? []),
            {
              code: 'PS4002',
              message: `Cursor ${version} mode cannot emit @hooks and will omit them.`,
              suggestion: "Use Cursor version 'full'.",
              location: hooksBlock.loc,
            },
          ],
          managedOutputFiles: [
            ...new Set([...(output.managedOutputFiles ?? []), '.cursor/hooks.json']),
          ],
        };
      }
    }

    output = appendTargetHookCapabilityWarnings(output, ast, this.name, version);
    output = appendAgentCapabilityWarnings(output, ast, this.name, version);
    output = appendModelCompatibilityWarnings(output, ast, this.name, version, options?.models);
    return {
      ...output,
      managedOutputFiles: [
        ...new Set([...(output.managedOutputFiles ?? []), '.cursor/hooks.json']),
      ],
    };
  }

  /**
   * Resolve version string to CursorVersion.
   *
   * The `'frontmatter'` string is accepted as a silent alias for `'modern'`
   * for backward compatibility. It no longer appears in the exported
   * `CursorVersion` type or `CURSOR_VERSIONS` map.
   */
  private resolveVersion(version?: string): CursorVersion {
    if (version === 'legacy') {
      return 'legacy';
    }
    if (version === 'multifile') {
      return 'multifile';
    }
    if (version === 'agents-md') {
      return 'agents-md';
    }
    if (version === 'full') {
      return 'full';
    }
    // 'frontmatter' is kept as a silent backward-compat alias for 'modern'
    if (version === 'frontmatter') {
      return 'modern';
    }
    return 'modern';
  }

  /**
   * Generate inline references section from @skills block.
   * Finds all skills with resources in a references/ subdirectory and
   * appends them as a ## References section.
   */
  private inlineSkillReferences(ast: Program, options?: FormatOptions): string {
    const skillsBlock = this.findBlock(ast, 'skills');
    if (!skillsBlock) return '';

    const props = this.getProps(skillsBlock.content);
    const sections: string[] = [];
    const emittedResources = new Set<string>();

    for (const [skillName, value] of Object.entries(props)) {
      if (!this.shouldIncludeSkill(skillName, options)) continue;
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const obj = value as Record<string, Value>;
      const resources = obj['resources'];
      if (!resources || !Array.isArray(resources)) continue;

      for (const r of resources) {
        if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
        const res = r as Record<string, Value>;
        const relativePath = res['relativePath'] ? this.valueToString(res['relativePath']) : '';
        const content = res['content'] ? this.valueToString(res['content']) : '';
        const normalizedPath = this.normalizeResourcePath(relativePath);
        if (!normalizedPath || !normalizedPath.split('/').includes('references')) continue;

        const resourceKey = `${skillName}:${normalizedPath}`;
        if (emittedResources.has(resourceKey)) continue;
        emittedResources.add(resourceKey);

        const fileName = normalizedPath.split('/').pop() ?? normalizedPath;
        sections.push(`### ${fileName} (from ${skillName})\n\n${content}`);
      }
    }

    if (sections.length === 0) return '';
    return '\n\n## References\n\n' + sections.join('\n\n---\n\n');
  }

  /**
   * Format for modern Cursor (0.45+) with MDC frontmatter.
   */
  private formatModern(ast: Program, options?: FormatOptions): FormatterOutput {
    const sections: string[] = [];

    // Add YAML frontmatter
    const frontmatter = this.frontmatter(ast);
    sections.push(frontmatter);

    this.addCommonSections(ast, sections);

    // Generate command files for multi-line shortcuts
    const commandFiles = this.generateCommandFiles(ast);

    const inlineRefs = this.inlineSkillReferences(ast, options);

    return {
      path: options?.outputPath ?? CURSOR_VERSIONS.modern.outputPath,
      content: sections.join('\n\n') + '\n' + inlineRefs,
      additionalFiles: commandFiles.length > 0 ? commandFiles : undefined,
    };
  }

  /**
   * Format for legacy Cursor (< 0.45) with plain .cursorrules.
   * @deprecated Use modern format for Cursor 0.45+
   */
  private formatLegacy(ast: Program, options?: FormatOptions): FormatterOutput {
    const sections: string[] = [];

    // No frontmatter for legacy format
    this.addCommonSections(ast, sections);

    const inlineRefs = this.inlineSkillReferences(ast, options);

    return {
      path: options?.outputPath ?? CURSOR_VERSIONS.legacy.outputPath,
      content: sections.join('\n\n') + '\n' + inlineRefs,
    };
  }

  /**
   * Format for Cursor 2.4+ `AGENTS.md` plain markdown output.
   *
   * `AGENTS.md` at the project root is a first-class, frontmatter-free
   * alternative to `.cursor/rules/`. Cursor reads it automatically when the
   * project is opened. No slash commands are generated for this version —
   * use `modern` if slash commands are required.
   *
   * @see https://cursor.com/changelog/2-4
   */
  private formatAgentsMd(ast: Program, options?: FormatOptions): FormatterOutput {
    const sections: string[] = [];

    // No frontmatter — plain markdown only
    this.addCommonSections(ast, sections);

    const inlineRefs = this.inlineSkillReferences(ast, options);

    return {
      path: options?.outputPath ?? CURSOR_VERSIONS['agents-md'].outputPath,
      content: sections.join('\n\n') + '\n' + inlineRefs,
    };
  }

  /**
   * Format for multifile Cursor with glob-based targeting.
   * Generates separate .mdc files for different glob patterns.
   */
  private formatMultifile(ast: Program, options?: FormatOptions): FormatterOutput {
    const additionalFiles: FormatterOutput[] = [];

    // Extract globs from @guards block
    const globs = this.extractGlobs(ast);

    const mainOutputPath = options?.outputPath ?? CURSOR_VERSIONS.modern.outputPath;

    // Generate glob-specific rule files
    for (const globConfig of globs) {
      const globFile = this.generateGlobFile(ast, globConfig, mainOutputPath);
      if (globFile) {
        additionalFiles.push(globFile);
      }
    }

    // Generate command files for multi-line shortcuts
    const commandFiles = this.generateCommandFiles(ast);
    additionalFiles.push(...commandFiles);

    // Main file with alwaysApply: true for core rules
    const mainSections: string[] = [];
    mainSections.push(this.frontmatter(ast));
    this.addCommonSections(ast, mainSections);

    const inlineRefs = this.inlineSkillReferences(ast, options);

    return {
      path: options?.outputPath ?? CURSOR_VERSIONS.modern.outputPath,
      content: mainSections.join('\n\n') + '\n' + inlineRefs,
      additionalFiles: additionalFiles.length > 0 ? additionalFiles : undefined,
    };
  }

  /**
   * Full mode: multifile + native skill files + subagent files.
   * Emits .agents/skills/<name>/SKILL.md and .cursor/agents/<name>.md.
   */
  private formatFull(ast: Program, options?: FormatOptions): FormatterOutput {
    const result = this.formatMultifile(ast, options);
    const additionalFiles = [...(result.additionalFiles ?? [])];

    // Generate native skill files (.agents/skills/<name>/SKILL.md)
    for (const skill of this.extractSkills(ast, options)) {
      const skillFile = this.generateSkillFile(skill, options);
      if (skillFile) additionalFiles.push(skillFile);
    }

    // Generate subagent files (.cursor/agents/<name>.md)
    const agentsBlock = this.findBlock(ast, 'agents');
    if (agentsBlock) {
      const props = this.getProps(agentsBlock.content);
      const nativeNames = this.getNativeAgentNameMap(ast);
      for (const [agentName, value] of Object.entries(props)) {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          if (!this.isSafeAgentName(agentName)) continue;
          const obj = value as Record<string, Value>;
          const description = obj['description'] ? this.valueToString(obj['description']) : '';
          const content = obj['content'] ? this.valueToString(obj['content']) : '';
          if (!description && !content) continue;

          const agentLines: string[] = ['---'];
          const nativeAgentName = nativeNames.get(agentName) ?? agentName;
          agentLines.push(`name: ${nativeAgentName}`);
          if (description) agentLines.push(`description: ${JSON.stringify(description)}`);
          const model = obj['model'];
          const cursorModel =
            typeof model === 'string'
              ? toTargetModel(model, this.name, options?.models)
              : undefined;
          if (cursorModel) agentLines.push(`model: ${this.yamlString(cursorModel)}`);

          // Agent-level mcpServers (references to top-level @mcpServers names)
          const agentMcp = obj['mcpServers'];
          if (agentMcp && typeof agentMcp === 'object' && !Array.isArray(agentMcp)) {
            const mcpNames = Object.keys(agentMcp as Record<string, Value>);
            if (mcpNames.length > 0) {
              agentLines.push(`mcpServers: [${mcpNames.map((n) => `"${n}"`).join(', ')}]`);
            }
          } else if (Array.isArray(agentMcp)) {
            const names = agentMcp.filter((v): v is string => typeof v === 'string');
            if (names.length > 0) {
              agentLines.push(`mcpServers: [${names.map((n) => `"${n}"`).join(', ')}]`);
            }
          }

          agentLines.push('---');
          agentLines.push('');
          if (content) agentLines.push(this.dedent(content));

          additionalFiles.push({
            path: `.cursor/agents/${nativeAgentName}.md`,
            content: agentLines.join('\n') + '\n',
          });
        }
      }
    }

    // Generate hooks (.cursor/hooks.json) from @hooks block
    const hooksBlock = this.findBlock(ast, 'hooks');
    let hookWarnings: FormatterOutput['warnings'];
    if (hooksBlock) {
      const hooks = extractHooks(hooksBlock);
      if (hooks.length > 0) {
        hookWarnings = getHookCompatibilityWarnings(hooks, 'cursor').map((warning) => ({
          ...warning,
          location: hooksBlock.loc,
        }));
        const cursorHooks = generateCursorHooks(hooks);
        const hookEvents = cursorHooks['hooks'];
        if (
          typeof hookEvents === 'object' &&
          hookEvents !== null &&
          !Array.isArray(hookEvents) &&
          Object.keys(hookEvents).length > 0
        ) {
          additionalFiles.push({
            path: '.cursor/hooks.json',
            content: JSON.stringify(cursorHooks, null, 2) + '\n',
          });
        }
      }
    }

    // Generate .cursor/mcp.json from @mcpServers block
    const mcpServersBlock = findMcpServersBlock(ast);
    if (mcpServersBlock) {
      const servers = extractMcpServers(mcpServersBlock);
      if (servers.length > 0) {
        additionalFiles.push({
          path: '.cursor/mcp.json',
          content: serializeMcpServersToJsonString(servers),
        });
      }
    }

    // Generate .cursor/plugins.json from @plugins block
    const pluginsBlock = findPluginsBlock(ast);
    if (pluginsBlock) {
      const plugins = extractPlugins(pluginsBlock);
      if (plugins.length > 0) {
        additionalFiles.push({
          path: '.cursor/plugins.json',
          content: serializePluginsToJson(plugins),
        });
      }
    }

    return {
      ...result,
      additionalFiles: additionalFiles.length > 0 ? additionalFiles : undefined,
      ...(hookWarnings && hookWarnings.length > 0
        ? { warnings: [...(result.warnings ?? []), ...hookWarnings] }
        : {}),
      managedOutputFiles: [...(result.managedOutputFiles ?? []), '.cursor/hooks.json'],
    };
  }

  /**
   * Extract glob patterns from @guards block.
   *
   * Glob patterns are categorized using the shared {@link GlobCategorizer}
   * which matches globs to `@standards` entries via extension/keyword hints.
   * Only globs that match an existing `@standards` key produce output files.
   */
  private extractGlobs(ast: Program): GlobConfig[] {
    const guards = this.findBlock(ast, 'guards');
    if (!guards) return [];

    const globs: GlobConfig[] = [];
    const props = this.getProps(guards.content);

    // Handle globs property (array of patterns) via GlobCategorizer
    const globPatterns = props['globs'];
    if (Array.isArray(globPatterns)) {
      const standards = this.findBlock(ast, 'standards');
      const categorizer = new GlobCategorizer(this.standardsExtractor);
      const categorized = categorizer.categorize(
        globPatterns.filter((p): p is string => typeof p === 'string'),
        standards?.content ?? null
      );

      for (const cat of categorized) {
        globs.push({
          name: cat.name,
          patterns: cat.patterns,
          content: cat.content,
          description: cat.description,
        });
      }
    }

    // Handle named entries with applyTo/paths patterns
    for (const [key, value] of Object.entries(props)) {
      if (key === 'globs') continue;
      if (!this.isSafeSkillName(key)) continue;
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;

      const obj = value as Record<string, Value>;
      const applyTo = obj['applyTo'] ?? obj['paths'];
      if (!applyTo || !Array.isArray(applyTo)) continue;

      globs.push({
        name: key,
        patterns: applyTo.map((p) => this.valueToString(p)),
        content: obj['content'] ? this.valueToString(obj['content']) : undefined,
        description: obj['description'] ? this.valueToString(obj['description']) : `${key} rules`,
      });
    }

    return globs;
  }

  /**
   * Generate a glob-specific rule file.
   */
  private generateGlobFile(
    _ast: Program,
    config: GlobConfig,
    mainOutputPath: string
  ): FormatterOutput | null {
    const sections: string[] = [];

    // Frontmatter with globs
    const fm = [
      '---',
      `description: ${JSON.stringify(config.description ?? '')}`,
      `globs:`,
      ...config.patterns.map((p) => `  - ${JSON.stringify(p)}`),
      '---',
    ];
    sections.push(fm.join('\n'));

    if (config.content) {
      const dedentedContent = this.dedent(config.content);
      const normalizedContent = this.normalizeMarkdownForPrettier(dedentedContent);
      sections.push(normalizedContent);
    }

    // Only return if we have content beyond frontmatter
    if (sections.length <= 1) return null;

    // A guard named after the main rules file would overwrite it, so give the
    // scoped rules their own file instead of dropping them.
    const path = `.cursor/rules/${config.name}.mdc`;
    return {
      path: path === mainOutputPath ? `.cursor/rules/${config.name}-guards.mdc` : path,
      content: sections.join('\n\n') + '\n',
    };
  }

  /**
   * Generate command files for multi-line shortcuts.
   *
   * Shortcuts with multi-line content (containing newlines) are converted
   * to individual `.cursor/commands/*.md` files that can be invoked as
   * slash commands in Cursor 1.6+.
   *
   * Single-line shortcuts remain as documentation in the rules file.
   *
   * @see https://cursor.com/changelog/1-6
   */
  private generateCommandFiles(ast: Program): FormatterOutput[] {
    const block = this.findBlock(ast, 'shortcuts');
    if (!block) return [];

    const props = this.getProps(block.content);
    const commands: FormatterOutput[] = [];

    for (const [name, value] of Object.entries(props)) {
      let content = '';
      // An object shortcut declares command intent explicitly, so its content
      // becomes a command file regardless of length.
      let declaresCommand = false;

      // Handle object shortcuts with prompt/content properties (but not TextContent AST nodes)
      if (
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        !('type' in value && (value as Record<string, unknown>)['type'] === 'TextContent')
      ) {
        const obj = value as Record<string, Value>;
        if (obj['prompt'] === true || obj['content']) {
          content = obj['content'] ? this.valueToString(obj['content']) : '';
          declaresCommand = content.trim().length > 0;
        }
      } else {
        content = this.valueToString(value);
      }

      // Multi-line string shortcuts also become command files
      if (declaresCommand || content.includes('\n')) {
        // Remove leading slash from command name
        const fileName = name.replace(/^\/+/, '');
        if (!this.isSafeName(fileName)) continue;
        commands.push({
          path: `.cursor/commands/${fileName}.md`,
          content: content.trim(),
        });
      }
    }

    return commands;
  }

  /**
   * Add common sections shared between modern and legacy formats.
   */
  private addCommonSections(ast: Program, sections: string[]): void {
    const intro = this.intro(ast);
    if (intro) sections.push(intro);

    const techStack = this.techStack(ast);
    if (techStack) sections.push(techStack);

    const architecture = this.architecture(ast);
    if (architecture) sections.push(architecture);

    const context = this.contextSection(ast);
    if (context) sections.push(context);

    const codeStyle = this.codeStyle(ast);
    if (codeStyle) sections.push(codeStyle);

    const gitCommits = this.gitCommits(ast);
    if (gitCommits) sections.push(gitCommits);

    const configFiles = this.configFiles(ast);
    if (configFiles) sections.push(configFiles);

    const commands = this.commands(ast);
    if (commands) sections.push(commands);

    const devCommands = this.devCommands(ast);
    if (devCommands) sections.push(devCommands);

    const postWork = this.postWork(ast);
    if (postWork) sections.push(postWork);

    const documentation = this.documentation(ast);
    if (documentation) sections.push(documentation);

    const diagrams = this.diagrams(ast);
    if (diagrams) sections.push(diagrams);

    const knowledge = this.knowledgeContent(ast);
    if (knowledge) sections.push(knowledge);

    const fields = this.knowledgeFields(ast, knowledge);
    if (fields) {
      const list = fields.items.map((i) => '- ' + i).join('\n');
      sections.push(fields.title ? `${fields.title}:\n${list}` : list);
    }

    const examples = this.examples(ast);
    if (examples) sections.push(examples);

    const never = this.never(ast);
    if (never) sections.push(never);
  }

  private intro(ast: Program): string {
    // First check if identity block has rich content that should be used in full
    const identity = this.findBlock(ast, 'identity');
    const projectTitle = resolveSourceSectionTitle(ast, 'project');
    if (identity) {
      const fullText = this.dedent(this.extractText(identity.content));
      if (fullText && projectTitle) {
        return `${resolveSectionTitle(ast, 'project')}:
${fullText}`;
      }
      // Authored identity always wins over the synthesized intro, otherwise the
      // persona would be dropped from the output entirely.
      if (fullText) {
        return fullText;
      }
    }

    // Fall back to @context MixedContent text (project description alongside properties)
    if (!identity) {
      const context = this.findBlock(ast, 'context');
      const contextTitle = resolveSourceSectionTitle(ast, 'context');
      if (!contextTitle && context && (context.content.type === 'MixedContent' || projectTitle)) {
        const text = this.dedent(this.extractText(context.content).trim());
        if (text) {
          return projectTitle ? `${resolveSectionTitle(ast, 'project')}:\n${text}` : text;
        }
      }
    }

    // Otherwise use extracted project info for a generated intro
    const projectInfo = this.extractProjectInfo(ast);
    const orgSuffix = projectInfo.org ? ` at ${projectInfo.org}` : '';
    return `You are working on ${projectInfo.text}${orgSuffix}.`;
  }

  /**
   * Generate YAML frontmatter for Cursor MDC format.
   *
   * **Known limitation**: `alwaysApply` is always emitted as `true`, meaning
   * this formatter can only produce "Always" rules. "Agent Requested" rules
   * (description-only, no `alwaysApply`) and "Auto Attached" rules
   * (globs-only) are not currently supported. This is a medium-priority
   * improvement tracked in docs/agent-compat/cursor-plan.md.
   *
   * @see https://cursor.com/docs/context/rules
   */
  private frontmatter(ast: Program): string {
    const description = this.extractProjectDescription(ast);
    const lines = [
      '---',
      `description: ${JSON.stringify(description)}`,
      'alwaysApply: true',
      '---',
    ];
    return lines.join('\n');
  }

  private extractProjectDescription(ast: Program): string {
    // Try to get project name from meta
    const name = this.getMetaField(ast, 'name');
    if (name) {
      return `Project rules for ${name}`;
    }

    // Try to extract from context.project
    const context = this.findBlock(ast, 'context');
    if (context) {
      const projectText = this.getProp(context.content, 'project');
      if (projectText && typeof projectText === 'string') {
        // Extract project name from description (first noun/name)
        const regex = /working on\s+(\w+)/i;
        const match = regex.exec(projectText);
        if (match) {
          return `Project rules for ${match[1]}`;
        }
      }
    }

    return 'Project-specific rules';
  }

  private extractProjectInfo(ast: Program): { text: string; org: string | null } {
    const org = this.getMetaField(ast, 'org') ?? null;

    // Try context.project first (new structure)
    const context = this.findBlock(ast, 'context');
    if (context) {
      const projectText = this.getProp(context.content, 'project');
      if (projectText && typeof projectText === 'string') {
        return { text: projectText.trim(), org };
      }
    }

    // Fall back to identity block
    const identity = this.findBlock(ast, 'identity');
    if (identity) {
      const text = this.extractText(identity.content);
      const firstLine = text.split('\n')[0]?.trim();
      if (firstLine) {
        return { text: firstLine, org };
      }
    }

    return { text: 'the project', org };
  }

  private techStack(ast: Program): string | null {
    const items = this.extractTechStackItems(ast);
    return items.length > 0
      ? `${resolveSectionTitle(ast, 'tech-stack', { defaultTitle: 'Tech stack' })}: ${items.join(', ')}`
      : null;
  }

  private extractTechStackItems(ast: Program): string[] {
    const items: string[] = [];
    const context = this.findBlock(ast, 'context');

    if (context) {
      this.extractTechFromContext(context.content, items);
    }

    // Fall back to standards.code structure
    if (items.length === 0) {
      this.extractTechFromStandards(ast, items);
    }

    return items;
  }

  private extractTechFromContext(content: Block['content'], items: string[]): void {
    // Try tech-stack key first
    const tech = this.getProp(content, 'tech-stack') ?? this.getProp(content, 'techStack');
    if (tech) items.push(...this.extractListItems(tech));

    // Also check individual fields
    const languages = this.getProp(content, 'languages');
    if (languages) this.collectValueItems(items, languages);

    const runtime = this.getProp(content, 'runtime');
    if (runtime) items.push(this.valueToString(runtime));

    const monorepo = this.getProp(content, 'monorepo');
    if (monorepo && typeof monorepo === 'object' && !Array.isArray(monorepo)) {
      const mono = monorepo as Record<string, Value>;
      if (mono['tool']) items.push(`${this.valueToString(mono['tool'])}`);
      if (mono['packageManager'])
        items.push(`${this.valueToString(mono['packageManager'])} workspaces`);
    }
  }

  private extractTechFromStandards(ast: Program, items: string[]): void {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return;

    const code = this.getProp(standards.content, 'code');
    if (code && typeof code === 'object' && !Array.isArray(code)) {
      const codeObj = code as Record<string, Value>;
      this.collectValueItems(items, codeObj['languages']);
      this.collectValueItems(items, codeObj['frameworks']);
      this.collectValueItems(items, codeObj['testing']);
    }
  }

  private architecture(ast: Program): string | null {
    const context = this.findBlock(ast, 'context');
    if (!context) return null;

    // First try explicit architecture property
    const arch = this.getProp(context.content, 'architecture');
    if (arch) {
      const text = typeof arch === 'string' ? arch : this.valueToString(arch);
      if (text.trim()) {
        return `${resolveSectionTitle(ast, 'architecture', { defaultTitle: 'Architecture' })}:\n${text.trim()}`;
      }
    }

    // Fall back to an "## Architecture" section with a code block, matching
    // the claude/markdown-instruction extraction rule. Free-form text that
    // merely mentions architecture stays in the context section, otherwise
    // the whole context body would be duplicated here.
    const text = this.extractText(context.content);
    const archMatch = this.extractSectionWithCodeBlock(text, '## Architecture');
    if (!archMatch) return null;

    const content = archMatch.replace('## Architecture', '');
    const normalizedContent = this.normalizeMarkdownForPrettier(content);
    const title = resolveSectionTitle(ast, 'architecture', { defaultTitle: 'Architecture' });
    return `## ${title}\n\n${normalizedContent.trim()}`;
  }

  private contextSection(ast: Program): string | null {
    const context = this.findBlock(ast, 'context');
    if (!context) return null;

    // The synthesized intro can already carry the project text, in which case
    // repeating it as a property item would duplicate it.
    const projectValue = this.getProp(context.content, 'project');
    const consumedByIntro =
      typeof projectValue === 'string' && this.intro(ast).includes(projectValue.trim());
    const propertyItems = this.contextPropertyItems(
      ast,
      consumedByIntro ? ['tech-stack', 'project'] : ['tech-stack']
    );

    let body = '';
    if (!this.contextTextConsumedByProject(ast)) {
      const text = this.extractText(context.content);
      const archMatch = this.extractSectionWithCodeBlock(text, '## Architecture');
      const remainingText = archMatch ? text.replace(archMatch, '').trim() : text.trim();
      if (remainingText) {
        // Shift headings below the formatter's h2 sections, keeping their relative levels
        const downgradedText = this.shiftContextHeadings(remainingText);
        body = downgradedText.trim();
      }
    }

    if (propertyItems.length > 0) {
      const list = propertyItems.map((item) => `- ${item}`).join('\n');
      body = body ? `${body}\n\n${list}` : list;
    }

    if (!body) return null;
    return `${resolveSectionTitle(ast, 'context', { defaultTitle: 'Context' })}:
${body}`;
  }

  private codeStyle(ast: Program): string | null {
    const list = this.extractCodeStyleItems(ast)
      .map((i) => '- ' + i)
      .join('\n');
    const body = [this.standardsText(ast), list].filter(Boolean).join('\n\n');
    if (!body) return null;
    return `${resolveSectionTitle(ast, 'code-standards', { defaultTitle: 'Code style' })}:\n${body}`;
  }

  private extractCodeStyleItems(ast: Program): string[] {
    // Use shared extractor for consistent handling of all @standards keys
    const standardsBlock = this.findBlock(ast, 'standards');
    if (!standardsBlock) return [];

    const entries = this.standardsExtractor.codeSectionEntries(standardsBlock.content);
    const items: string[] = [];

    // Collect all items from extracted code standards (dynamically iterates ALL keys)
    for (const entry of entries) {
      items.push(...entry.items);
    }

    return items;
  }

  private gitCommits(ast: Program): string | null {
    // Try @standards.git first
    const standardsBlock = this.findBlock(ast, 'standards');
    if (standardsBlock) {
      const git = this.getProp(standardsBlock.content, 'git');
      if (git && typeof git === 'object' && !Array.isArray(git)) {
        const items = this.extractGitItems(git as Record<string, Value>);
        if (items.length > 0) {
          return `${resolveSectionTitle(ast, 'git-commits', { defaultTitle: 'Git Commits' })}:\n${items.map((i) => '- ' + i).join('\n')}`;
        }
      }
    }

    // Fall back to context.git-commits
    const context = this.findBlock(ast, 'context');
    if (context) {
      const commits = this.getProp(context.content, 'git-commits');
      if (commits && typeof commits === 'object' && !Array.isArray(commits)) {
        const items = this.extractGitItems(commits as Record<string, Value>);
        if (items.length > 0) {
          return `${resolveSectionTitle(ast, 'git-commits', { defaultTitle: 'Git Commits' })}:\n${items.map((i) => '- ' + i).join('\n')}`;
        }
      }
    }

    return null;
  }

  private extractGitItems(obj: Record<string, Value>): string[] {
    const items: string[] = [];
    for (const [key, value] of Object.entries(obj)) {
      this.pushGenericStandardEntry(items, key, value);
    }
    return items;
  }

  /**
   * Append a `key: value` entry for a standards value, keeping cursor's
   * raw-key style. Surfaces booleans (bare key for true), arrays, and
   * nested objects via the shared standards stringify. Skips null/false.
   */
  private pushGenericStandardEntry(items: string[], key: string, value: Value): void {
    if (value === null || value === undefined || value === false) return;
    if (value === true) {
      items.push(key);
      return;
    }
    const rendered = this.standardsExtractor.stringify(value);
    if (rendered) items.push(`${key}: ${rendered}`);
  }

  private configFiles(ast: Program): string | null {
    const items = this.extractConfigItems(ast);
    if (items.length === 0) return null;
    return `${resolveSectionTitle(ast, 'configuration-files', { defaultTitle: 'Config' })}:\n${items.map((i) => '- ' + i).join('\n')}`;
  }

  private extractConfigItems(ast: Program): string[] {
    // Try @standards.config first
    const standardsBlock = this.findBlock(ast, 'standards');
    if (standardsBlock) {
      const config = this.getProp(standardsBlock.content, 'config');
      const items = this.extractConfigFromObject(config);
      if (items.length > 0) return items;
    }

    // Fall back to context.configuration-files
    const context = this.findBlock(ast, 'context');
    if (context) {
      const config = this.getProp(context.content, 'configuration-files');
      return this.extractConfigFromObjectWithList(config);
    }

    return [];
  }

  private extractConfigFromObject(config: Value | undefined): string[] {
    if (!config || typeof config !== 'object' || Array.isArray(config)) return [];
    const items: string[] = [];
    for (const [key, value] of Object.entries(config as Record<string, Value>)) {
      this.pushGenericStandardEntry(items, key, value);
    }
    return items;
  }

  private extractConfigFromObjectWithList(config: Value | undefined): string[] {
    if (!config || typeof config !== 'object' || Array.isArray(config)) return [];
    const items: string[] = [];
    for (const [key, value] of Object.entries(config as Record<string, Value>)) {
      const valueItems = this.extractListItems(value);
      if (valueItems.length > 0) {
        items.push(`${key}: ${valueItems.join('; ')}`);
      }
    }
    return items;
  }

  private commands(ast: Program): string | null {
    const block = this.findBlock(ast, 'shortcuts');
    if (!block) return null;

    const props = this.getProps(block.content);
    if (Object.keys(props).length === 0) return null;

    const lines: string[] = [];
    for (const [cmd, desc] of Object.entries(props)) {
      const shortDesc = this.shortcutSummary(desc);
      lines.push(`${cmd} - ${shortDesc}`);
    }

    return lines.length > 0
      ? `${resolveSectionTitle(ast, 'commands', { defaultTitle: 'Commands' })}:\n${lines.join('\n')}`
      : null;
  }

  private devCommands(ast: Program): string | null {
    const knowledge = this.findBlock(ast, 'knowledge');
    if (!knowledge) return null;

    const text = this.extractText(knowledge.content);
    const match = this.extractSectionWithCodeBlock(text, '## Development Commands');
    if (!match) return null;

    const content = match.replace('## Development Commands', '').trim();
    return `${resolveSectionTitle(ast, 'commands', { defaultTitle: 'Development Commands' })}:\n${content}`;
  }

  private postWork(ast: Program): string | null {
    const knowledge = this.findBlock(ast, 'knowledge');
    if (!knowledge) return null;

    const text = this.extractText(knowledge.content);
    const match = this.extractSectionWithCodeBlock(text, '## Post-Work Verification');
    if (!match) return null;

    const content = match.replace('## Post-Work Verification', '').trim();
    return `${resolveSectionTitle(ast, 'post-work', { defaultTitle: 'Post-Work Verification' })}:\n${content}`;
  }

  private documentation(ast: Program): string | null {
    const items = this.extractDocItems(ast);
    if (items.length === 0) return null;
    return `${resolveSectionTitle(ast, 'documentation', { defaultTitle: 'Documentation' })}:\n${items.map((i) => '- ' + i).join('\n')}`;
  }

  private extractDocItems(ast: Program): string[] {
    // Try @standards.documentation first
    const standardsBlock = this.findBlock(ast, 'standards');
    if (standardsBlock) {
      const docs = this.getProp(standardsBlock.content, 'documentation');
      const items = this.extractStringValuesFromObject(docs);
      if (items.length > 0) return items;
    }

    // Fall back to context.documentation-verification
    const context = this.findBlock(ast, 'context');
    if (context) {
      const docs = this.getProp(context.content, 'documentation-verification');
      if (docs) return this.extractListItems(docs);
    }

    return [];
  }

  private extractStringValuesFromObject(obj: Value | undefined): string[] {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];
    const items: string[] = [];
    for (const [key, value] of Object.entries(obj as Record<string, Value>)) {
      // Strings render as bare values (existing behavior); other types use key: value
      if (typeof value === 'string') {
        items.push(value);
      } else {
        this.pushGenericStandardEntry(items, key, value);
      }
    }
    return items;
  }

  private diagrams(ast: Program): string | null {
    const items = this.extractDiagramItems(ast);
    if (items.length === 0) return null;
    return `${resolveSectionTitle(ast, 'diagrams', { defaultTitle: 'Diagrams' })}:\n${items.map((i) => '- ' + i).join('\n')}`;
  }

  private extractDiagramItems(ast: Program): string[] {
    // Try @standards.diagrams first
    const standardsBlock = this.findBlock(ast, 'standards');
    if (standardsBlock) {
      const diag = this.getProp(standardsBlock.content, 'diagrams');
      const items = this.parseDiagramObject(diag, 'format');
      if (items.length > 0) return items;
    }

    // Fall back to context.diagrams
    const context = this.findBlock(ast, 'context');
    if (context) {
      const diag = this.getProp(context.content, 'diagrams');
      return this.parseDiagramObject(diag, 'tool');
    }

    return [];
  }

  private parseDiagramObject(diag: Value | undefined, formatKey: string): string[] {
    if (!diag || typeof diag !== 'object' || Array.isArray(diag)) return [];
    const diagObj = diag as Record<string, Value>;
    const items: string[] = [];
    if (diagObj[formatKey]) items.push(`Use ${this.valueToString(diagObj[formatKey])}`);
    if (diagObj['types'] && Array.isArray(diagObj['types'])) {
      items.push(`Types: ${diagObj['types'].map((t) => this.valueToString(t)).join(', ')}`);
    }
    for (const [key, value] of Object.entries(diagObj)) {
      if (key === formatKey || key === 'types') continue;
      this.pushGenericStandardEntry(items, key, value);
    }
    return items;
  }

  private knowledgeContent(ast: Program): string | null {
    const knowledge = this.findBlock(ast, 'knowledge');
    if (!knowledge) return null;

    const text = this.extractText(knowledge.content);
    if (!text) return null;

    const consumedHeaders = ['## Development Commands', '## Post-Work Verification'];
    let remaining = text;

    for (const header of consumedHeaders) {
      const headerIndex = remaining.indexOf(header);
      if (headerIndex === -1) continue;

      const afterHeader = remaining.indexOf('\n', headerIndex);
      if (afterHeader === -1) {
        remaining = remaining.substring(0, headerIndex).trimEnd();
        continue;
      }

      const nextSection = remaining.indexOf('\n## ', afterHeader);
      if (nextSection === -1) {
        remaining = remaining.substring(0, headerIndex).trimEnd();
      } else {
        remaining = remaining.substring(0, headerIndex) + remaining.substring(nextSection + 1);
      }
    }

    remaining = remaining.trim();
    if (!remaining) return null;

    const content = this.stripAllIndent(remaining);
    const title = resolveSourceSectionTitle(ast, 'knowledge');
    return title ? `${title}:\n${content}` : content;
  }

  private examples(ast: Program): string | null {
    const examples = this.extractExamples(ast);
    if (examples.length === 0) return null;

    const parts: string[] = [
      `${resolveSectionTitle(ast, 'examples', { defaultTitle: 'Examples' })}:`,
    ];

    for (const example of examples) {
      parts.push(`\n### Example: ${example.name}`);
      if (example.description) {
        const safeDescription = example.description.replace(/[\r\n]+/g, ' ').trim();
        parts.push(safeDescription);
      }
      parts.push('');
      parts.push('**Input:**');
      parts.push(this.renderCodeFence(this.dedent(example.input)));
      parts.push('');
      parts.push('**Output:**');
      parts.push(this.renderCodeFence(this.dedent(example.output)));
    }

    return parts.join('\n');
  }

  private never(ast: Program): string | null {
    const block = this.findBlock(ast, 'restrictions');
    if (!block) return null;

    const items = this.extractNeverItems(block);
    if (items.length === 0) return null;

    return `${resolveSectionTitle(ast, 'restrictions', { defaultTitle: 'Never' })}:\n${items.map((i) => '- ' + i).join('\n')}`;
  }

  private extractNeverItems(block: Block): string[] {
    const { content } = block;
    const listItems = this.getBlockArrayElements(block);
    if (listItems.length > 0) {
      return listItems.map((item: Value) => this.valueToString(item));
    }

    if (content.type === 'TextContent') {
      return content.value
        .trim()
        .split('\n')
        .map((line: string) => line.trim().replace(/^-\s*/, ''))
        .filter((line: string) => line.length > 0);
    }

    if (content.type === 'ObjectContent') {
      const itemsArray = this.getProp(content, 'items');
      if (Array.isArray(itemsArray)) {
        return itemsArray.map((item: unknown) => this.valueToString(item as Value));
      }
    }

    return [];
  }

  private extractListItems(value: Value): string[] {
    if (Array.isArray(value)) {
      return value.map((v) => this.valueToString(v));
    }
    if (typeof value === 'object' && value !== null) {
      const obj = value as Record<string, Value>;
      const items: string[] = [];
      for (const [key, val] of Object.entries(obj)) {
        items.push(`${key}: ${this.valueToString(val)}`);
      }
      return items;
    }
    if (typeof value === 'string') {
      return value
        .split('\n')
        .map((l) => l.trim().replace(/^-\s*/, ''))
        .filter((l) => l.length > 0);
    }
    return [this.valueToString(value)];
  }

  private collectValueItems(items: string[], value: Value | undefined): void {
    if (!value) return;
    const arr = Array.isArray(value) ? value : [value];
    for (const item of arr) {
      items.push(this.valueToString(item));
    }
  }
}
