import { bulletList, listItem } from '../list-item.js';
import type { Block, Program, Value } from '@promptscript/core';
import { BaseFormatter, DEFAULT_DIAGRAM_EXAMPLE } from '../base-formatter.js';
import type { ConventionRenderer } from '../convention-renderer.js';
import type { FormatOptions, FormatterOutput } from '../types.js';
import { appendTargetHookCapabilityWarnings } from '../hook-capability-warnings.js';
import {
  findMcpServersBlock,
  extractMcpServers,
  serializeMcpServersToJsonString,
} from '../mcp-helpers.js';
import { resolveSectionTitle, resolveSourceSectionTitle } from '../section-title-resolver.js';

/**
 * Supported Antigravity format versions.
 */
export type AntigravityVersion = 'simple' | 'frontmatter' | 'agents-md';

/**
 * Activation types for Antigravity rules.
 */
export type ActivationType = 'manual' | 'always' | 'model' | 'glob';

/**
 * Antigravity formatter version information.
 */
export const ANTIGRAVITY_VERSIONS = {
  simple: {
    name: 'simple',
    description: 'Plain Markdown without frontmatter',
    outputPath: '.agent/rules/project.md',
  },
  frontmatter: {
    name: 'frontmatter',
    description: 'Markdown with YAML frontmatter for activation',
    outputPath: '.agent/rules/project.md',
  },
  'agents-md': {
    name: 'agents-md',
    description: 'Root AGENTS.md (interoperable with Codex, Cursor, etc.)',
    outputPath: 'AGENTS.md',
  },
} as const;

/**
 * Maximum character limit for Antigravity rules.
 * Community-observed limit (not officially documented by Google as of 2026-03-17).
 * Re-verify at https://antigravity.google/docs if a formal spec is published.
 */
const MAX_CHARS = 12000;

/**
 * Formatter for Google Antigravity rules.
 * Outputs: `.agent/rules/project.md`
 *
 * Antigravity Rules are stored as Markdown files in .agent/rules/ folder.
 * Each rule can be manually activated, always on, model-decided, or glob-based.
 *
 * Supports two versions:
 * - **simple** (default): Plain Markdown without frontmatter
 * - **frontmatter**: Markdown with YAML frontmatter for activation type
 *
 * Supports output convention:
 * - 'markdown': Uses Markdown headers and formatting (default, only supported convention)
 *
 * @remarks
 * Targets the **Antigravity IDE** (`.agent/rules/`).
 * Do NOT confuse with Firebase Studio (`.idx/airules.md`) or Gemini CLI (`~/.gemini/GEMINI.md`).
 * These are distinct products. See: https://atamel.dev/posts/2025/11-25_customize_antigravity_rules_workflows/
 *
 * @example
 * \`\`\`yaml
 * # Simple format (default)
 * targets:
 *   - antigravity
 *
 * # Frontmatter format with activation
 * targets:
 *   - antigravity:
 *       version: frontmatter
 * \`\`\`
 */
export class AntigravityFormatter extends BaseFormatter {
  readonly name = 'antigravity';
  readonly outputPath = '.agent/rules/project.md';
  readonly description = 'Google Antigravity rules (Markdown)';
  readonly defaultConvention = 'markdown';

  /**
   * Get supported versions for this formatter.
   */
  static getSupportedVersions(): typeof ANTIGRAVITY_VERSIONS {
    return ANTIGRAVITY_VERSIONS;
  }

  override getDotDir(): string | null {
    return '.agent';
  }

  override referencesMode(): 'directory' | 'inline' | 'none' {
    return 'inline';
  }

  /**
   * Generate inline references section from @skills block.
   * Finds all skills with resources in a references/ subdirectory and
   * appends them as a ## References section.
   */
  private inlineSkillReferences(ast: Program): string {
    const skillsBlock = this.findBlock(ast, 'skills');
    if (!skillsBlock) return '';

    const props = this.getProps(skillsBlock.content);
    const sections: string[] = [];

    for (const [skillName, value] of Object.entries(props)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const obj = value as Record<string, Value>;
      const resources = obj['resources'];
      if (!resources || !Array.isArray(resources)) continue;

      for (const r of resources) {
        if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
        const res = r as Record<string, Value>;
        const relativePath = res['relativePath'] ? this.valueToString(res['relativePath']) : '';
        const content = res['content'] ? this.valueToString(res['content']) : '';
        if (!relativePath.includes('references/')) continue;

        const fileName = relativePath.split('/').pop() ?? relativePath;
        sections.push(`### ${fileName} (from ${skillName})\n\n${content}`);
      }
    }

    if (sections.length === 0) return '';
    return '\n\n## References\n\n' + sections.join('\n\n---\n\n');
  }

  format(input: Program, options?: FormatOptions): FormatterOutput {
    this.startFormat(options);
    const ast = this.resolveTextValues(input);
    const version = this.resolveVersion(options?.version);
    const renderer = this.createRenderer(options);
    const sections: string[] = [];

    // Add YAML frontmatter if using frontmatter version
    if (version === 'frontmatter') {
      const activationType = this.determineActivationType(ast);
      sections.push(this.generateFrontmatter(ast, activationType));
    }

    // For agents-md version, output as plain AGENTS.md without frontmatter
    const outputPath =
      version === 'agents-md'
        ? (options?.outputPath ?? ANTIGRAVITY_VERSIONS['agents-md'].outputPath)
        : (options?.outputPath ?? this.outputPath);

    // Add header
    sections.push(this.header(ast));

    // Add identity/project info
    const identity = this.identity(ast, renderer);
    if (identity) sections.push(identity);

    // Add tech stack
    const techStack = this.techStack(ast, renderer);
    if (techStack) sections.push(techStack);

    // Add architecture guidelines
    const architecture = this.architecture(ast, renderer);
    if (architecture) sections.push(architecture);

    // Add context section (remaining @context text after Architecture extraction)
    const contextSection = this.contextSection(ast, renderer);
    if (contextSection) sections.push(contextSection);

    // Add code standards
    const codeStandards = this.codeStandards(ast, renderer);
    if (codeStandards) sections.push(codeStandards);

    // Add git commits
    const gitCommits = this.gitCommits(ast, renderer);
    if (gitCommits) sections.push(gitCommits);

    // Add config files
    const configFiles = this.configFiles(ast, renderer);
    if (configFiles) sections.push(configFiles);

    // Add commands/shortcuts
    const commands = this.commands(ast, renderer);
    if (commands) sections.push(commands);

    // Add development commands
    const devCommands = this.devCommands(ast, renderer);
    if (devCommands) sections.push(devCommands);

    // Add post-work verification
    const postWork = this.postWork(ast, renderer);
    if (postWork) sections.push(postWork);

    // Add documentation requirements
    const documentation = this.documentation(ast, renderer);
    if (documentation) sections.push(documentation);

    // Add diagrams guidelines
    const diagrams = this.diagrams(ast, renderer);
    if (diagrams) sections.push(diagrams);

    // Add remaining @knowledge content
    const knowledge = this.knowledgeContent(ast);
    sections.push(
      ...this.knowledgeSections(
        knowledge,
        this.knowledgeFields(ast, knowledge),
        ({ title, items }) => {
          const list = bulletList(items);
          return title ? `## ${title}\n\n${list}` : list;
        }
      )
    );

    // Add restrictions/don'ts
    const restrictions = this.restrictions(ast, renderer);
    if (restrictions) sections.push(restrictions);

    // Add examples
    const examples = this.renderExamplesSection(
      ast,
      renderer,
      resolveSectionTitle(ast, 'examples', { defaultTitle: 'Examples' })
    );
    if (examples) sections.push(examples);

    const inlineRefs = this.inlineSkillReferences(ast);
    const content = sections.join('\n\n') + '\n' + inlineRefs;

    // Validate character limit
    this.validateContentLength(content);

    // Generate main output
    const mainOutput: FormatterOutput = {
      path: outputPath,
      content,
    };

    // A declared @workflows entry is more explicit than a shortcut that merely
    // carries steps, so it wins when both normalize to the same file.
    const blockWorkflows = this.workflowBlockOutputs(ast);
    const declaredPaths = new Set(blockWorkflows.map((output) => output.path));
    const workflowOutputs = [
      ...blockWorkflows,
      ...(this.workflows(ast) ?? []).filter((output) => !declaredPaths.has(output.path)),
    ];

    // Generate MCP config from @mcpServers block
    const mcpServersBlock = findMcpServersBlock(ast);
    const mcpOutput: FormatterOutput[] = [];
    if (mcpServersBlock) {
      const servers = extractMcpServers(mcpServersBlock);
      if (servers.length > 0) {
        mcpOutput.push({
          path: '.agents/mcp_config.json',
          content: serializeMcpServersToJsonString(servers),
        });
      }
    }

    const allAdditional = [
      ...workflowOutputs,
      ...this.guardRuleOutputs(ast, outputPath),
      ...mcpOutput,
    ];

    // If there are additional files, return multi-file output
    if (allAdditional.length > 0) {
      return appendTargetHookCapabilityWarnings(
        {
          path: mainOutput.path,
          content: mainOutput.content,
          additionalFiles: allAdditional,
        },
        ast,
        this.name,
        version
      );
    }

    return appendTargetHookCapabilityWarnings(mainOutput, ast, this.name, version);
  }

  /**
   * Resolve version string to AntigravityVersion.
   */
  private resolveVersion(version?: string): AntigravityVersion {
    if (version === 'frontmatter') {
      return 'frontmatter';
    }
    if (version === 'agents-md') {
      return 'agents-md';
    }
    return 'simple';
  }

  /**
   * Determine the activation type based on AST content.
   * Defaults to 'always' for most rules.
   */
  private determineActivationType(ast: Program): ActivationType {
    const guards = this.findBlock(ast, 'guards');
    if (guards) {
      const props = this.getProps(guards.content);

      // Check for explicit activation property first
      const explicitActivation = props['activation'];
      if (explicitActivation === 'model') return 'model';
      if (explicitActivation === 'manual') return 'manual';

      // Check if guards block has glob patterns
      if (props['globs'] || props['glob'] || props['files']) {
        return 'glob';
      }
    }

    // Default to 'always' for project-wide rules
    return 'always';
  }

  /**
   * Generate YAML frontmatter for Antigravity rules.
   */
  private generateFrontmatter(ast: Program, activation: ActivationType): string {
    const title = this.getMetaField(ast, 'name') ?? 'Project Rules';
    const description = this.extractProjectDescription(ast);

    const lines = ['---', `title: "${this.yamlQuoted(title)}"`, `activation: "${activation}"`];

    // Emit globs field when activation is glob — required for Antigravity to match files
    if (activation === 'glob') {
      const guards = this.findBlock(ast, 'guards');
      if (guards) {
        const props = this.getProps(guards.content);
        const raw = props['globs'] ?? props['glob'] ?? props['files'];
        const globArray = Array.isArray(raw) ? raw.map(String) : raw ? [String(raw)] : [];
        if (globArray.length > 0) {
          lines.push(`globs: [${globArray.map((g) => `"${this.yamlQuoted(g)}"`).join(', ')}]`);
        }
      }
    }

    lines.push(`description: "${this.yamlQuoted(description)}"`, '---');

    return lines.join('\n');
  }

  /**
   * Extract project description from AST.
   */
  private extractProjectDescription(ast: Program): string {
    // Try meta description first
    const metaDesc = this.getMetaField(ast, 'description');
    if (metaDesc) return metaDesc;

    // Try identity block
    const identity = this.findBlock(ast, 'identity');
    if (identity) {
      const text = this.extractText(identity.content);
      if (text) {
        // Take first sentence or first 100 chars
        const firstSentence = text.split('.')[0];
        if (firstSentence && firstSentence.length <= 100) {
          return firstSentence;
        }
        return text.slice(0, 100) + '...';
      }
    }

    return 'Auto-generated project rules';
  }

  /**
   * Validate content length against Antigravity's character limit.
   */
  private validateContentLength(content: string): void {
    if (content.length > MAX_CHARS) {
      console.warn(
        `Warning: Content exceeds Antigravity's ${MAX_CHARS.toLocaleString()} character limit ` +
          `(${content.length.toLocaleString()} chars). Consider splitting into multiple rules.`
      );
    }
  }

  /**
   * Extract workflows from shortcuts block.
   * Shortcuts with structured steps become separate workflow files.
   */
  private workflows(ast: Program): FormatterOutput[] | null {
    const shortcuts = this.findBlock(ast, 'shortcuts');
    if (!shortcuts) return null;

    const props = this.getProps(shortcuts.content);
    const workflowsList: FormatterOutput[] = [];
    const generatedPaths = new Set<string>();

    for (const [name, value] of Object.entries(props)) {
      // Check if this shortcut has steps (making it a workflow)
      if (this.isWorkflow(value)) {
        const workflow = this.generateWorkflow(name, value);
        if (workflow && !generatedPaths.has(workflow.path)) {
          generatedPaths.add(workflow.path);
          workflowsList.push(workflow);
        }
        continue;
      }

      // Prompt shortcuts are invoked the same way, so their body becomes a workflow
      const prompt = this.generatePromptWorkflow(name, value);
      if (prompt && !generatedPaths.has(prompt.path)) {
        generatedPaths.add(prompt.path);
        workflowsList.push(prompt);
      }
    }

    return workflowsList.length > 0 ? workflowsList : null;
  }

  /**
   * Generate workflow files from the `@workflows` block.
   *
   * Antigravity has no separate command surface, so declared workflows land in
   * the same `.agent/workflows/` directory as shortcut-derived ones.
   */
  private workflowBlockOutputs(ast: Program): FormatterOutput[] {
    const block = this.findBlock(ast, 'workflows');
    if (!block) return [];

    const outputs: FormatterOutput[] = [];
    for (const [name, value] of Object.entries(this.getProps(block.content))) {
      const fileName = this.workflowFileName(name);
      if (!this.isSafeName(fileName)) continue;
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;

      const obj = value as Record<string, Value>;
      const description = obj['description'] ? this.valueToString(obj['description']) : '';
      const content = obj['content'] ? this.valueToString(obj['content']) : '';
      if (!description && !content) continue;

      outputs.push({
        path: `.agent/workflows/${fileName}.md`,
        content: this.renderWorkflowDocument(this.formatWorkflowTitle(name), description, content),
      });
    }
    return outputs;
  }

  /**
   * Normalize a workflow or shortcut key into a portable file name. Shortcut
   * keys carry a leading slash and both shapes may contain spaces or capitals,
   * which would otherwise produce two files that differ only by case.
   */
  private workflowFileName(name: string): string {
    return name.replace(/^\/+/, '').replace(/\s+/g, '-').toLowerCase();
  }

  /**
   * Turn a prompt shortcut into a workflow document.
   */
  private generatePromptWorkflow(name: string, value: Value): FormatterOutput | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if ('type' in value && (value as Record<string, unknown>)['type'] === 'TextContent')
      return null;

    const obj = value as Record<string, Value>;
    if (obj['prompt'] !== true && obj['content'] === undefined) return null;

    const content = obj['content'] ? this.valueToString(obj['content']) : '';
    if (!content.trim()) return null;

    const cleanName = this.workflowFileName(name);
    if (!this.isSafeName(cleanName)) return null;

    const description = obj['description'] ? this.valueToString(obj['description']) : '';
    return {
      path: `.agent/workflows/${cleanName}.md`,
      content: this.renderWorkflowDocument(this.formatWorkflowTitle(name), description, content),
    };
  }

  /**
   * Emit one glob-activated rule file per named `@guards` entry.
   *
   * Antigravity activates a rule file through its own frontmatter, so path
   * scoping is expressed with a dedicated file rather than inline sections.
   */
  private guardRuleOutputs(ast: Program, mainOutputPath: string): FormatterOutput[] {
    const guards = this.findBlock(ast, 'guards');
    if (!guards) return [];

    const outputs: FormatterOutput[] = [];
    for (const [name, value] of Object.entries(this.getProps(guards.content))) {
      if (name === 'globs' || name === 'glob' || name === 'files' || name === 'activation')
        continue;
      if (!this.isSafeName(name)) continue;
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;

      const obj = value as Record<string, Value>;
      const rawPaths = obj['paths'] ?? obj['applyTo'];
      const paths = Array.isArray(rawPaths) ? rawPaths.map((p) => this.valueToString(p)) : [];
      const description = obj['description'] ? this.valueToString(obj['description']) : '';
      const content = obj['content'] ? this.valueToString(obj['content']) : '';
      if (!content.trim() && !description) continue;

      const lines = ['---', `title: "${this.yamlQuoted(this.formatWorkflowTitle(name))}"`];
      lines.push(`activation: "${paths.length > 0 ? 'glob' : 'always'}"`);
      if (paths.length > 0) {
        lines.push(`globs: [${paths.map((p) => `"${this.yamlQuoted(p)}"`).join(', ')}]`);
      }
      lines.push(`description: "${this.yamlQuoted(description)}"`, '---', '');
      if (content.trim()) lines.push(this.stripAllIndent(this.dedent(content)));

      // A guard named after the main rules file would overwrite it, so give the
      // scoped rules their own file instead of dropping them.
      const path =
        `.agent/rules/${name}.md` === mainOutputPath
          ? `.agent/rules/${name}-guards.md`
          : `.agent/rules/${name}.md`;
      outputs.push({ path, content: lines.join('\n') });
    }
    return outputs;
  }

  private renderWorkflowDocument(title: string, description: string, content: string): string {
    const lines = [
      '---',
      `title: "${this.yamlQuoted(title)}"`,
      `description: "${this.yamlQuoted(description)}"`,
      '---',
      '',
    ];
    if (content) lines.push(this.stripAllIndent(this.dedent(content)));
    return lines.join('\n');
  }

  /**
   * Check if a shortcut value represents a workflow (has steps).
   */
  private isWorkflow(value: Value): boolean {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return false;
    }
    const obj = value as Record<string, Value>;
    return 'steps' in obj || 'workflow' in obj;
  }

  /**
   * Generate a workflow file from a shortcut with steps.
   */
  private generateWorkflow(name: string, value: Value): FormatterOutput | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return null;
    }

    const obj = value as Record<string, Value>;
    const steps = obj['steps'] ?? obj['workflow'];
    const description = obj['description'] ?? obj['desc'] ?? '';

    // Extract clean name (remove leading slash if present)
    const cleanName = this.workflowFileName(name);
    if (!this.isSafeName(cleanName)) return null;

    const lines: string[] = [
      '---',
      `title: "${this.yamlQuoted(this.formatWorkflowTitle(name))}"`,
      `description: "${this.yamlQuoted(this.valueToString(description))}"`,
      '---',
      '',
      '## Steps',
      '',
    ];

    // Add steps
    if (Array.isArray(steps)) {
      steps.forEach((step, index) => {
        lines.push(`${index + 1}. ${this.valueToString(step)}`);
      });
    } else if (typeof steps === 'string') {
      // Parse steps from string format
      const stepLines = steps
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      stepLines.forEach((step, index) => {
        const cleanStep = step.replace(/^\d+\.\s*/, '').replace(/^-\s*/, '');
        lines.push(`${index + 1}. ${cleanStep}`);
      });
    }

    return {
      path: `.agent/workflows/${cleanName}.md`,
      content: lines.join('\n'),
    };
  }

  /**
   * Format workflow title from shortcut name.
   */
  private formatWorkflowTitle(name: string): string {
    return name
      .replace(/^\//, '')
      .split(/[-_]/)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }

  private header(_ast: Program): string {
    return `# Project Rules`;
  }

  private identity(ast: Program, _renderer: ConventionRenderer): string | null {
    const identity = this.findBlock(ast, 'identity');

    let content = '';
    if (identity) {
      content = this.extractText(identity.content);
    } else {
      const context = this.findBlock(ast, 'context');
      const contextTitle = resolveSourceSectionTitle(ast, 'context');
      const projectTitle = resolveSourceSectionTitle(ast, 'project');
      if (!contextTitle && context && (context.content.type === 'MixedContent' || projectTitle)) {
        content = this.extractText(context.content).trim();
      }
    }

    if (!content) return null;

    // Apply stripAllIndent to normalize merged identity content for Prettier compatibility
    return `## ${resolveSectionTitle(ast, 'project', { defaultTitle: 'Project Identity' })}

${this.stripAllIndent(content)}`;
  }

  /**
   * Extract tech stack from @context block (same as GitHub/Cursor).
   */
  private techStack(ast: Program, _renderer: ConventionRenderer): string | null {
    const context = this.findBlock(ast, 'context');
    if (context) {
      const items = this.extractTechStackFromContext(context);
      if (items.length > 0) {
        return `## ${resolveSectionTitle(ast, 'tech-stack', { defaultTitle: 'Tech Stack' })}\n\n${items.join('\n')}`;
      }
    }

    // Fallback: extract from @standards.code (languages, frameworks, testing)
    const standards = this.findBlock(ast, 'standards');
    if (standards) {
      const items = this.extractTechStackFromStandards(standards);
      if (items.length > 0) {
        return `## ${resolveSectionTitle(ast, 'tech-stack', { defaultTitle: 'Tech Stack' })}\n\n${items.join(', ')}`;
      }
    }

    return null;
  }

  /**
   * Extract tech stack items from @context block.
   */
  private extractTechStackFromContext(
    context: NonNullable<ReturnType<typeof this.findBlock>>
  ): string[] {
    const props = this.getProps(context.content);
    const items: string[] = [];

    // Extract explicit tech stack list
    const techStack = props['techStack'];
    if (techStack) {
      const arr = Array.isArray(techStack) ? techStack : [techStack];
      items.push(`**Stack:** ${arr.map((entry) => this.valueToString(entry)).join(', ')}`);
    }

    // Extract languages
    const languages = props['languages'];
    if (languages) {
      const arr = Array.isArray(languages) ? languages : [languages];
      items.push(`**Languages:** ${arr.map((l) => this.valueToString(l)).join(', ')}`);
    }

    // Extract runtime
    const runtime = props['runtime'];
    if (runtime) {
      items.push(`**Runtime:** ${this.valueToString(runtime)}`);
    }

    // Extract monorepo info
    const monorepo = props['monorepo'];
    if (monorepo && typeof monorepo === 'object' && !Array.isArray(monorepo)) {
      const mr = monorepo as Record<string, Value>;
      const tool = mr['tool'];
      const pm = mr['packageManager'];
      if (tool && pm) {
        items.push(
          `**Monorepo:** ${this.valueToString(tool)} with ${this.valueToString(pm)} workspaces`
        );
      } else if (tool) {
        items.push(`**Monorepo:** ${this.valueToString(tool)}`);
      }
    }

    // Extract frameworks
    const frameworks = props['frameworks'];
    if (frameworks) {
      const arr = Array.isArray(frameworks) ? frameworks : [frameworks];
      items.push(`**Frameworks:** ${arr.map((f) => this.valueToString(f)).join(', ')}`);
    }

    return items;
  }

  /**
   * Extract tech stack items from @standards.code (languages, frameworks, testing).
   */
  private extractTechStackFromStandards(
    standards: NonNullable<ReturnType<typeof this.findBlock>>
  ): string[] {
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

  /**
   * Extract architecture from @context block (same as GitHub/Cursor).
   */
  private architecture(ast: Program, _renderer: ConventionRenderer): string | null {
    // Try @context block first (like GitHub/Cursor)
    const context = this.findBlock(ast, 'context');
    if (context) {
      const text = this.extractText(context.content);
      // Look for architecture section in text content
      const archMatch = this.extractSectionWithCodeBlock(text, '## Architecture');
      if (archMatch) {
        const content = archMatch.replace('## Architecture', '').trim();
        // Apply stripAllIndent to normalize content for Prettier compatibility
        return `## ${resolveSectionTitle(ast, 'architecture', { defaultTitle: 'Architecture' })}

${this.stripAllIndent(content)}`;
      }

      // Also try explicit architecture property
      const props = this.getProps(context.content);
      const arch = props['architecture'];
      if (arch) {
        const archText = typeof arch === 'string' ? arch : this.valueToString(arch);
        if (archText.trim()) {
          return `## ${resolveSectionTitle(ast, 'architecture', { defaultTitle: 'Architecture' })}

${this.stripAllIndent(archText.trim())}`;
        }
      }
    }

    // Fallback to dedicated @architecture block
    const archBlock = this.findBlock(ast, 'architecture');
    if (archBlock) {
      const content = this.extractText(archBlock.content);
      if (content) {
        return `## ${resolveSectionTitle(ast, 'architecture', { defaultTitle: 'Architecture' })}

${this.stripAllIndent(content)}`;
      }
    }

    return null;
  }

  private contextSection(ast: Program, _renderer: ConventionRenderer): string | null {
    const contextBlock = this.findBlock(ast, 'context');
    if (!contextBlock) return null;

    const textIsConsumedByProject = this.contextTextConsumedByProject(ast);
    const propertyItems = this.contextPropertyItems(ast, ['frameworks']);

    let body = '';
    if (!textIsConsumedByProject) {
      const text = this.extractText(contextBlock.content);
      // Remove the "## Architecture" section with code block (rendered by architecture())
      const archMatch = this.extractSectionWithCodeBlock(text, '## Architecture');
      const remainingText = archMatch ? text.replace(archMatch, '').trim() : text.trim();
      if (remainingText) {
        // Shift headings below the formatter's h2 sections, keeping their relative levels
        const downgradedText = this.shiftContextHeadings(remainingText);
        body = this.stripAllIndent(downgradedText);
      }
    }

    if (propertyItems.length > 0) {
      const list = bulletList(propertyItems);
      body = body ? `${body}\n\n${list}` : list;
    }

    if (!body) return null;
    return `## ${resolveSectionTitle(ast, 'context', { defaultTitle: 'Context' })}

${body}`;
  }

  /**
   * Extract code standards from @standards block.
   * Uses shared extractor for dynamic key iteration (parity with GitHub/Claude/Cursor).
   */
  private codeStandards(ast: Program, _renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    // Use shared extractor for consistent handling of all @standards keys
    const entries = this.standardsExtractor.codeSectionEntries(standards.content);
    const subsections: string[] = [];

    // Dynamically iterate over ALL extracted code standards (not just hardcoded keys)
    for (const entry of entries) {
      if (entry.items.length > 0) {
        subsections.push(`### ${entry.title}\n\n${bulletList(entry.items)}`);
      }
    }

    const content = [this.standardsText(ast), ...subsections].filter(Boolean).join('\n\n');
    if (!content) return null;

    return `## ${resolveSectionTitle(ast, 'code-standards', { defaultTitle: 'Code Standards' })}\n\n${content}`;
  }

  /**
   * Extract git commit standards from @standards.git (same as GitHub/Cursor).
   */
  private gitCommits(ast: Program, _renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    const props = this.getProps(standards.content);
    const git = props['git'];
    if (!git || typeof git !== 'object' || Array.isArray(git)) return null;

    const gitObj = git as Record<string, Value>;
    const items: string[] = [];

    const format = gitObj['format'];
    if (format) {
      const { url } = this.commitLink(gitObj['reference']);
      items.push(`Use [${this.valueToString(format)}](${url}) format`);
    }

    const maxLen = gitObj['maxSubjectLength'];
    if (maxLen) {
      items.push(`Keep commit message subject line max ${this.valueToString(maxLen)} characters`);
    }

    items.push('Format: `<type>(<scope>): <description>`');

    const types = gitObj['types'];
    if (types && Array.isArray(types)) {
      items.push(`Types: \`${types.map(String).join('`, `')}\``);
    }

    const scope = gitObj['scope'];
    if (scope) {
      items.push(`Scope: ${this.standardsExtractor.stringify(scope)}`);
    }

    const example = gitObj['example'];
    if (example) {
      items.push(`Example: \`${this.standardsExtractor.stringify(example)}\``);
    }

    this.appendGenericStandardItems(
      items,
      gitObj,
      new Set([
        'format',
        'maxSubjectLength',
        'scope',
        'example',
        ...(Array.isArray(types) ? ['types'] : []),
        // A linked reference already shows, so it gets no line of its own.
        ...(format && this.commitLink(gitObj['reference']).linked ? ['reference'] : []),
      ])
    );

    if (items.length === 0) return null;

    return `## ${resolveSectionTitle(ast, 'git-commits', { defaultTitle: 'Git Commits' })}

${bulletList(items)}`;
  }

  /**
   * Extract config file standards from @standards.config (same as GitHub/Cursor).
   */
  private configFiles(ast: Program, _renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    const props = this.getProps(standards.content);
    const config = props['config'];
    if (!config || typeof config !== 'object' || Array.isArray(config)) return null;

    const configObj = config as Record<string, Value>;
    const subsections: string[] = [];

    const custom: string[] = [];
    this.appendGenericStandardItems(custom, configObj, new Set(['eslint', 'viteRoot']));
    if (custom.length > 0) subsections.push(bulletList(custom));

    const eslint = configObj['eslint'];
    if (eslint) {
      const value = this.standardsExtractor.stringify(eslint);
      subsections.push(`### ESLint\n\n- ESLint: ${value}`);
    }

    const vite = configObj['viteRoot'];
    if (vite) {
      // Escape markdown special characters for Prettier compatibility
      const value = this.standardsExtractor
        .stringify(vite)
        .replace(/__/g, '\\_\\_')
        .replace(/\/\*/g, '/\\*');
      subsections.push(`### Vite/Vitest\n\n- Vite root: ${value}`);
    }

    if (subsections.length === 0) return null;

    return `## ${resolveSectionTitle(ast, 'configuration-files', { defaultTitle: 'Configuration Files' })}

${subsections.join('\n\n')}`;
  }

  /**
   * Extract shortcuts/commands from @shortcuts block.
   */
  private commands(ast: Program, _renderer: ConventionRenderer): string | null {
    const shortcuts = this.findBlock(ast, 'shortcuts');
    if (!shortcuts) return null;

    const props = this.getProps(shortcuts.content);
    if (Object.keys(props).length === 0) return null;

    const lines: string[] = [];

    for (const [key, value] of Object.entries(props)) {
      // Skip workflow shortcuts (they get their own files)
      if (this.isWorkflow(value)) continue;

      const valueStr =
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        !('type' in value && value.type === 'TextContent')
          ? this.shortcutSummary(value)
          : this.valueToString(value);
      // Avoid trailing space when value is empty
      if (valueStr) {
        lines.push(listItem(`**${key}**: ${valueStr}`));
      } else {
        lines.push(`- **${key}**:`);
      }
    }

    // Only return if there are non-workflow commands
    if (lines.length === 0) return null;

    return `## ${resolveSectionTitle(ast, 'commands', { defaultTitle: 'Commands' })}

${lines.join('\n')}`;
  }

  /**
   * Extract development commands from @knowledge block (same as GitHub/Cursor).
   */
  private devCommands(ast: Program, _renderer: ConventionRenderer): string | null {
    const knowledge = this.findBlock(ast, 'knowledge');
    if (!knowledge) return null;

    const text = this.extractText(knowledge.content);
    const commandsMatch = this.extractSectionWithCodeBlock(text, '## Development Commands');
    if (!commandsMatch) return null;

    const content = commandsMatch.replace('## Development Commands', '').trim();
    // Apply stripAllIndent to normalize content for Prettier compatibility
    return `## ${resolveSectionTitle(ast, 'commands', { defaultTitle: 'Development Commands' })}

${this.stripAllIndent(content)}`;
  }

  /**
   * Extract post-work verification from @knowledge block (same as GitHub/Cursor).
   */
  private postWork(ast: Program, _renderer: ConventionRenderer): string | null {
    const knowledge = this.findBlock(ast, 'knowledge');
    if (!knowledge) return null;

    const text = this.extractText(knowledge.content);
    const postMatch = this.extractSectionWithCodeBlock(text, '## Post-Work Verification');
    if (!postMatch) return null;

    const intro =
      'After completing any code changes, run the following commands to ensure code quality:';
    const content = postMatch.replace('## Post-Work Verification', '').trim();
    // Apply stripAllIndent to normalize content for Prettier compatibility
    return `## ${resolveSectionTitle(ast, 'post-work', { defaultTitle: 'Post-Work Verification' })}

${intro}
${this.stripAllIndent(content)}`;
  }

  /**
   * Extract documentation standards from @standards.documentation (same as GitHub/Cursor).
   */
  private documentation(ast: Program, _renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    const props = this.getProps(standards.content);
    const docs = props['documentation'];
    if (!docs || typeof docs !== 'object' || Array.isArray(docs)) return null;

    const docsObj = docs as Record<string, Value>;
    const items: string[] = [];

    const verifyBefore = this.documentationItem(
      docsObj['verifyBefore'],
      '**Before** making code changes, review `README.md` and relevant files in `docs/` to understand documented behavior'
    );
    if (verifyBefore) items.push(verifyBefore);
    const verifyAfter = this.documentationItem(
      docsObj['verifyAfter'],
      '**After** making code changes, verify consistency with `README.md` and `docs/` - update documentation if needed'
    );
    if (verifyAfter) items.push(verifyAfter);
    const codeExamples = this.documentationItem(
      docsObj['codeExamples'],
      'Ensure code examples in documentation remain accurate after modifications'
    );
    if (codeExamples) items.push(codeExamples);
    this.appendGenericStandardItems(
      items,
      docsObj,
      new Set(['verifyBefore', 'verifyAfter', 'codeExamples'])
    );
    items.push('If adding new features, add corresponding documentation in `docs/`');
    items.push('If changing existing behavior, update affected documentation sections');

    if (items.length === 0) return null;

    return `## ${resolveSectionTitle(ast, 'documentation', { defaultTitle: 'Documentation' })}

${bulletList(items)}`;
  }

  /**
   * Extract diagram standards from @standards.diagrams (same as GitHub/Cursor).
   */
  private diagrams(ast: Program, _renderer: ConventionRenderer): string | null {
    const standards = this.findBlock(ast, 'standards');
    if (!standards) return null;

    const props = this.getProps(standards.content);
    const diag = props['diagrams'];
    if (!diag || typeof diag !== 'object' || Array.isArray(diag)) return null;

    const diagObj = diag as Record<string, Value>;
    const items: string[] = [];

    const format = diagObj['format'];
    if (format) {
      // Escape markdown special characters for Prettier compatibility
      const formatValue = this.valueToString(format)
        .replace(/__/g, '\\_\\_')
        .replace(/\/\*/g, '/\\*');
      items.push(`Always use **${formatValue}** syntax for diagrams in documentation`);
    }

    const types = diagObj['types'];
    if (types && Array.isArray(types)) {
      items.push(`Supported diagram types: ${types.map(String).join(', ')}, etc.`);
    }

    this.appendGenericStandardItems(
      items,
      diagObj,
      new Set(['format', 'example', ...(Array.isArray(types) ? ['types'] : [])])
    );
    items.push('Wrap diagrams in markdown code blocks with `mermaid` language identifier');
    const example = this.valueToString(diagObj['example'] ?? DEFAULT_DIAGRAM_EXAMPLE);
    items.push(`Example:\n${example}`);

    if (items.length === 0) return null;

    return `## ${resolveSectionTitle(ast, 'diagrams', { defaultTitle: 'Diagrams' })}

${bulletList(items)}`;
  }

  /**
   * Extract restrictions from @restrictions block (same as GitHub/Cursor).
   */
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
    return title ? `## ${title}\n\n${content}` : content;
  }

  private restrictions(ast: Program, _renderer: ConventionRenderer): string | null {
    const block = this.findBlock(ast, 'restrictions');
    if (!block) return null;

    const items = this.extractRestrictionsItems(block);
    if (items.length === 0) return null;

    return `## ${resolveSectionTitle(ast, 'restrictions', { defaultTitle: "Don'ts" })}

${bulletList(items)}`;
  }

  /**
   * Extract restriction items from block content.
   */
  private extractRestrictionsItems(block: Block): string[] {
    const { content } = block;
    const listItems = this.getBlockArrayElements(block);
    if (listItems.length > 0) {
      return listItems.map((item) => this.formatRestriction(this.valueToString(item)));
    }

    if (content.type === 'TextContent') {
      return content.value
        .trim()
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => this.formatRestriction(line.trim()));
    }

    if (content.type === 'ObjectContent') {
      const itemsArray = this.getProp(content, 'items');
      if (Array.isArray(itemsArray)) {
        return itemsArray.map((item: unknown) =>
          this.formatRestriction(this.valueToString(item as Value))
        );
      }
    }

    return [];
  }

  /**
   * Format restriction text (convert "Never X" to "Don't X").
   */
  private formatRestriction(text: string): string {
    return text
      .replace(/^-\s*/, '')
      .replace(/^"/, '')
      .replace(/"$/, '')
      .replace(/^Never\s+/i, "Don't ");
  }
}
