import type { Program } from '@promptscript/core';
import { BaseFormatter } from '../base-formatter.js';
import { ClaudeFormatter } from './claude.js';
import type { FormatOptions, FormatterOutput, FormatterVersionMap } from '../types.js';
import { findPluginsBlock, extractPlugins, serializePluginsToJson } from '../plugin-helpers.js';
import { extractHooks, generateGrokHooks, getHookCompatibilityWarnings } from '../hook-adapters.js';
import { appendTargetHookCapabilityWarnings } from '../hook-capability-warnings.js';
import { appendAgentCapabilityWarnings } from '../agent-capability-warnings.js';
import { appendModelCompatibilityWarnings } from '../model-mapping.js';
import {
  appendAgentSpawnToolWarnings,
  appendEmptyToolListWarnings,
  applyAgentTargeting,
} from '../agent-targeting.js';
import { appendSkillInvocationWarnings } from '../skill-invocation-warnings.js';
import { entriesForTarget } from '../target-entries.js';

/**
 * Supported Grok Build output format versions.
 */
export type GrokVersion = 'simple' | 'multifile' | 'full';

/**
 * Version configuration for the Grok Build formatter.
 */
export const GROK_VERSIONS: Readonly<
  Record<string, { name: string; description: string; outputPath: string }>
> = {
  simple: {
    name: 'simple',
    description: 'Root AGENTS.md only',
    outputPath: 'AGENTS.md',
  },
  multifile: {
    name: 'multifile',
    description: 'AGENTS.md, CLAUDE.md, Claude rules and commands',
    outputPath: 'AGENTS.md',
  },
  full: {
    name: 'full',
    description: 'AGENTS.md, CLAUDE.md, Claude rules, commands, skills, agents, and local memory',
    outputPath: 'AGENTS.md',
  },
} as const;

/**
 * Grok Build formatter.
 *
 * Generates primary `AGENTS.md` through shared Markdown instruction logic
 * and delegates compatible additional files to `ClaudeFormatter`.
 *
 * Version behavior:
 * - `simple`: Root AGENTS.md only
 * - `multifile`: AGENTS.md, CLAUDE.md, Claude rules and commands
 * - `full`: AGENTS.md, CLAUDE.md, Claude rules, commands, skills, agents, and local memory
 *
 * Grok is fully compatible with Claude Code with zero configuration, so
 * delegated files match Claude formatter output, except where
 * models.profiles gives the two targets different model names.
 */
export class GrokFormatter extends BaseFormatter {
  readonly name = 'grok';
  readonly outputPath = 'AGENTS.md';
  readonly description = 'Grok Build instructions (AGENTS.md + Claude delegation)';
  readonly defaultConvention = 'markdown';
  readonly sharedFileRank = 1;

  private claudeFormatter = new ClaudeFormatter('grok');

  static getSupportedVersions(): FormatterVersionMap {
    return GROK_VERSIONS;
  }

  override getSkillBasePath(): string | null {
    // Grok delegates skill output to Claude in full mode only.
    // In simple and multifile modes, no skills are emitted.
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
    const ast = applyAgentTargeting(
      entriesForTarget(input, this.name),
      this.name,
      options?.targetConfig
    );
    const version = (options?.version ?? 'full') as GrokVersion;
    let output: FormatterOutput;

    if (version === 'simple') {
      output = this.formatSimple(ast, options);
    } else if (version === 'multifile') {
      output = this.formatMultifile(ast, options);
    } else {
      output = this.formatFull(ast, options);
    }

    output = appendTargetHookCapabilityWarnings(output, ast, this.name, version);
    output = appendAgentCapabilityWarnings(output, ast, this.name, version);
    output = appendModelCompatibilityWarnings(output, ast, this.name, version, options?.models);
    if (version === 'full') {
      output = appendAgentSpawnToolWarnings(output, ast, this.name);
      output = appendEmptyToolListWarnings(output, ast, this.name);
      output = appendSkillInvocationWarnings(output, ast, options);
    }
    return {
      ...output,
      managedOutputFiles: [
        ...new Set([
          ...(output.managedOutputFiles ?? []),
          '.claude/settings.json',
          '.grok/hooks/promptscript.json',
        ]),
      ],
    };
  }

  private formatSimple(ast: Program, options?: FormatOptions): FormatterOutput {
    // Delegate to Claude simple format but override the output path to AGENTS.md
    const claudeResult = this.claudeFormatter.format(ast, {
      ...options,
      version: 'simple',
      outputPath: 'AGENTS.md',
    });
    const result = { ...claudeResult };
    delete result.warnings;
    return result;
  }

  private formatMultifile(ast: Program, options?: FormatOptions): FormatterOutput {
    // Generate AGENTS.md as the primary file
    const agentsMd = this.claudeFormatter.format(ast, {
      ...options,
      version: 'simple',
      outputPath: 'AGENTS.md',
    });

    // Delegate CLAUDE.md and Claude rules/commands from Claude multifile
    const claudeMultifile = this.claudeFormatter.format(ast, {
      ...options,
      version: 'multifile',
    });

    // Collect additional files from Claude multifile, excluding CLAUDE.md
    // which is the main file in Claude multifile mode
    const additionalFiles: FormatterOutput[] = [];
    if (claudeMultifile.path !== 'AGENTS.md') {
      // Claude's warnings name the claude target; format() adds Grok's own.
      additionalFiles.push({ ...claudeMultifile, warnings: undefined });
    }
    if (claudeMultifile.additionalFiles) {
      additionalFiles.push(...claudeMultifile.additionalFiles);
    }

    return {
      path: 'AGENTS.md',
      content: agentsMd.content,
      additionalFiles,
      managedOutputDirectories: claudeMultifile.managedOutputDirectories,
    };
  }

  private formatFull(ast: Program, options?: FormatOptions): FormatterOutput {
    // Generate AGENTS.md as the primary file
    const agentsMd = this.claudeFormatter.format(ast, {
      ...options,
      version: 'simple',
      outputPath: 'AGENTS.md',
    });

    // Delegate everything from Claude full mode
    const claudeFull = this.claudeFormatter.format(ast, {
      ...options,
      version: 'full',
    });

    // Collect all Claude output as additional files
    const additionalFiles: FormatterOutput[] = [];
    if (claudeFull.path !== 'AGENTS.md') {
      // Flatten Claude's additional files below so excluded settings do not
      // reappear through recursive compiler output collection. Claude's
      // warnings name the claude target; format() adds Grok's own.
      additionalFiles.push({ ...claudeFull, additionalFiles: undefined, warnings: undefined });
    }
    if (claudeFull.additionalFiles) {
      additionalFiles.push(
        ...claudeFull.additionalFiles.filter((file) => file.path !== '.claude/settings.json')
      );
    }

    const hooksBlock = ast.blocks.find((block) => block.name === 'hooks');
    const warnings = this.claudeFormatter.agentTimeoutWarnings(ast, options);
    if (hooksBlock) {
      const hooks = extractHooks(hooksBlock);
      const grokHooks = generateGrokHooks(hooks, options?.buildName);
      if (Object.keys(grokHooks).length > 0) {
        additionalFiles.push({
          path: '.grok/hooks/promptscript.json',
          content: JSON.stringify({ hooks: grokHooks }, null, 2) + '\n',
        });
      }
      warnings.push(
        ...getHookCompatibilityWarnings(hooks, 'grok').map((warning) => ({
          ...warning,
          location: hooksBlock.loc,
        }))
      );
    }

    // Generate .grok/plugins.json from @plugins block
    const pluginsBlock = findPluginsBlock(ast);
    if (pluginsBlock) {
      const plugins = extractPlugins(pluginsBlock);
      if (plugins.length > 0) {
        additionalFiles.push({
          path: '.grok/plugins.json',
          content: serializePluginsToJson(plugins),
        });
      }
    }

    return {
      path: 'AGENTS.md',
      content: agentsMd.content,
      additionalFiles,
      ...(warnings.length > 0 ? { warnings } : {}),
      managedOutputDirectories: [...(claudeFull.managedOutputDirectories ?? []), '.grok/hooks'],
      managedOutputFiles: ['.grok/hooks/promptscript.json'],
    };
  }
}
