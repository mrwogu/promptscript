/**
 * Generate formatter documentation sections from source code metadata.
 *
 * Reads canonical target capabilities for output paths, feature flags,
 * skill paths, and hooks. Writes generated sections into doc files using
 * <!-- generated:start --> / <!-- generated:end --> markers.
 *
 * Usage: pnpm docs:formatters [--check]
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURE_MATRIX, type ToolName } from '@promptscript/formatters';
import {
  TARGET_CAPABILITIES,
  TARGET_DEFINITIONS,
  type TargetResourceCapability,
} from '@promptscript/core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const DOCS_DIR = join(ROOT, 'docs', 'reference', 'formatters');
const FORMATTERS_SRC = join(ROOT, 'packages', 'formatters', 'src', 'formatters');

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface FormatterInfo {
  name: string;
  displayName: string;
  tier: 'custom' | 'tier-1' | 'tier-2' | 'tier-3' | 'prompt';
  outputPath: string;
  dotDir: string;
  skillBasePath: string | null;
  hasSkills: boolean;
  hasAgents: boolean;
  hasCommands: boolean;
  hasLocal: boolean;
  skillFileName: string;
  hasDedicatedPage: boolean;
  hookConfigPath: string | null;
  hookVersions: readonly string[];
  hookEvents: readonly string[];
  hookDocsUrl: string | null;
  resources: readonly TargetResourceCapability[];
  defaultEnabled: boolean;
  defaultVersion: string;
  versions: readonly { name: string; description: string }[];
  mcpConfigPath: string | null;
  mcpConfigFormat: string | null;
  unsupportedBlocks: readonly string[];
}

// ---------------------------------------------------------------------------
// Parse formatter metadata from source files
// ---------------------------------------------------------------------------

/**
 * Extract formatter config from a createSimpleMarkdownFormatter() call.
 * Returns null for custom formatters that don't use the factory.
 */
/**
 * Determine tier from index.ts comments (// Tier 1, // Tier 2, // Tier 3).
 * Extracts formatter names from the `from './xxx.js'` import paths which
 * match the actual source file names (e.g. 'github', 'opencode', 'codebuddy').
 */
function parseTiersFromIndex(indexSource: string): Record<string, FormatterInfo['tier']> {
  const tiers: Record<string, FormatterInfo['tier']> = {};
  let currentTier: FormatterInfo['tier'] = 'custom';

  for (const line of indexSource.split('\n')) {
    if (line.includes('// Tier 1')) currentTier = 'tier-1';
    else if (line.includes('// Tier 2')) currentTier = 'tier-2';
    else if (line.includes('// Tier 3')) currentTier = 'tier-3';

    // Match: from './github.js' or from './command-code.js'
    const fromMatch = line.match(/from\s+'\.\/([^.]+)\.js'/);
    if (fromMatch && line.includes('Formatter')) {
      tiers[fromMatch[1]] = currentTier;
    }
  }
  return tiers;
}

const DEDICATED_PAGES = new Set([
  'claude',
  'github',
  'cursor',
  'antigravity',
  'factory',
  'opencode',
  'gemini',
]);

function getHookMetadata(
  name: string
): Pick<FormatterInfo, 'hookConfigPath' | 'hookVersions' | 'hookEvents' | 'hookDocsUrl'> {
  const capability = TARGET_CAPABILITIES[name as keyof typeof TARGET_CAPABILITIES]?.hooks;
  return {
    hookConfigPath: capability?.configPath ?? null,
    hookVersions: capability?.nativeVersions ?? [],
    hookEvents: capability?.events ?? [],
    hookDocsUrl: capability?.documentationUrl ?? null,
  };
}

/**
 * Build the full formatter registry from canonical target metadata.
 */
function buildFormatterRegistry(): FormatterInfo[] {
  const indexSource = readFileSync(join(FORMATTERS_SRC, 'index.ts'), 'utf-8');
  const tiers = parseTiersFromIndex(indexSource);
  const formatters = Object.values(TARGET_DEFINITIONS).map((definition): FormatterInfo => {
    const name = definition.name;
    const skillBasePath = definition.skillPath.basePath;
    const outputRoot = definition.outputPath.split('/')[0];
    const skillRoot = skillBasePath?.split('/')[0];
    // Placeholder fallback for AGENTS.md-only targets; retained for latent generic docs paths.
    const dotDir =
      [outputRoot, skillRoot].find(
        (root) => root?.startsWith('.') && root !== '.agents' && root !== '.claude'
      ) ?? `.${name}`;
    const hookMetadata = getHookMetadata(definition.name);

    return {
      name: definition.name,
      displayName: definition.displayName,
      tier: definition.family === 'prompt' ? 'prompt' : (tiers[definition.name] ?? 'tier-3'),
      outputPath: definition.outputPath,
      dotDir,
      skillBasePath,
      hasSkills: definition.features.hasSkills,
      hasAgents: definition.features.hasAgents,
      hasCommands: definition.features.hasCommands,
      hasLocal: definition.name === 'claude',
      skillFileName: definition.skillPath.fileName ?? 'SKILL.md',
      hasDedicatedPage: DEDICATED_PAGES.has(definition.name),
      resources: definition.resources,
      defaultEnabled: definition.features.defaultEnabled,
      defaultVersion: definition.defaultVersion,
      versions: Object.values(definition.versions).map(({ name: version, description }) => ({
        name: version,
        description,
      })),
      mcpConfigPath: definition.mcpConfigPath,
      mcpConfigFormat: definition.mcpConfigFormat,
      unsupportedBlocks: definition.unsupportedBlocks,
      ...hookMetadata,
    };
  });

  // Sort: custom first, then tier-1, tier-2, tier-3; alphabetical within each tier
  const tierOrder = { custom: 0, 'tier-1': 1, 'tier-2': 2, 'tier-3': 3, prompt: 4 };
  formatters.sort((a, b) => tierOrder[a.tier] - tierOrder[b.tier] || a.name.localeCompare(b.name));

  return formatters;
}

function validateAgainstTargetCatalog(formatters: FormatterInfo[]): void {
  const registryNames = formatters.map((formatter) => formatter.name);
  const uniqueNames = new Set(registryNames);
  const catalog = Object.values(TARGET_DEFINITIONS);
  const catalogNames = new Set(catalog.map((definition) => definition.name));
  const catalogByName = new Map(catalog.map((definition) => [definition.name, definition]));
  const duplicates = registryNames.filter((name, index) => registryNames.indexOf(name) !== index);
  const missing = [...catalogNames].filter((name) => !uniqueNames.has(name));
  const unknown = [...uniqueNames].filter((name) => !catalogNames.has(name));
  const outputMismatches = formatters
    .filter((formatter) => catalogByName.get(formatter.name)?.outputPath !== formatter.outputPath)
    .map((formatter) => formatter.name);

  if (
    duplicates.length > 0 ||
    missing.length > 0 ||
    unknown.length > 0 ||
    outputMismatches.length > 0
  ) {
    throw new Error(
      [
        duplicates.length > 0 ? `duplicate targets: ${[...new Set(duplicates)].join(', ')}` : '',
        missing.length > 0 ? `missing targets: ${missing.join(', ')}` : '',
        unknown.length > 0 ? `unknown targets: ${unknown.join(', ')}` : '',
        outputMismatches.length > 0 ? `output path mismatches: ${outputMismatches.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('; ')
    );
  }
}

/**
 * Validate that our registry matches the ToolName type from feature-matrix.ts.
 */
function validateAgainstFeatureMatrix(formatters: FormatterInfo[]): void {
  // Extract all ToolName values from FEATURE_MATRIX entries
  const matrixTools = new Set<string>();
  for (const feature of FEATURE_MATRIX) {
    for (const tool of Object.keys(feature.tools)) {
      matrixTools.add(tool);
    }
  }

  const registryNames = new Set(formatters.map((f) => f.name));
  const missingFromRegistry = [...matrixTools].filter((t) => !registryNames.has(t));
  const missingFromMatrix = [...registryNames].filter((t) => !matrixTools.has(t));

  if (missingFromRegistry.length > 0) {
    console.warn(
      `Warning: These tools are in feature-matrix.ts but not in formatter source files: ${missingFromRegistry.join(', ')}`
    );
  }
  if (missingFromMatrix.length > 0) {
    // Not a warning - tier 2/3 formatters may not have feature matrix entries yet
    console.log(
      `Note: These formatters have no feature-matrix entries: ${missingFromMatrix.join(', ')}`
    );
  }
}

// ---------------------------------------------------------------------------
// Marker replacement
// ---------------------------------------------------------------------------

/**
 * Replace content between generated markers in a file.
 * Markers look like: <!-- generated:start:id --> ... <!-- generated:end:id -->
 */
function replaceGeneratedSection(content: string, id: string, replacement: string): string {
  const startMarker = `<!-- generated:start:${id} -->`;
  const endMarker = `<!-- generated:end:${id} -->`;
  const pattern = new RegExp(
    String.raw`${escapeRegex(startMarker)}[\s\S]*?${escapeRegex(endMarker)}`,
    'g'
  );

  const newBlock = [
    startMarker,
    `<!-- Auto-generated by \`pnpm docs:formatters\`. Do not edit manually. -->`,
    '',
    replacement,
    '',
    endMarker,
  ].join('\n');

  if (!content.includes(startMarker)) {
    console.warn(`  Warning: marker "${startMarker}" not found, skipping`);
    return content;
  }

  return content.replace(pattern, newBlock);
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

function yn(value: boolean): string {
  return value ? 'Yes' : 'No';
}

function tierLabel(tier: FormatterInfo['tier']): string {
  switch (tier) {
    case 'custom':
      return 'Custom';
    case 'tier-1':
      return 'Tier 1';
    case 'tier-2':
      return 'Tier 2';
    case 'tier-3':
      return 'Tier 3';
    case 'prompt':
      return 'Prompt';
  }
}

function skillPath(f: FormatterInfo): string {
  return `${f.skillBasePath ?? `${f.dotDir}/skills`}/<name>/${f.skillFileName}`;
}

function agentPath(f: FormatterInfo): string {
  return (
    f.resources.find((resource) => resource.kind === 'agents')?.path ??
    `${f.dotDir}/agents/<name>.md`
  );
}

function commandPath(f: FormatterInfo): string {
  return (
    f.resources.find((resource) => resource.kind === 'commands')?.path ??
    `${f.dotDir}/commands/<name>.md`
  );
}

function generateFormatterTable(formatters: FormatterInfo[]): string {
  const lines: string[] = [
    '| Formatter | Tier | Output File | Skills | Agents | Local | Commands |',
    '|-----------|------|-------------|--------|--------|-------|----------|',
  ];

  for (const f of formatters) {
    const nameCell = `[${f.displayName}](${f.name}.md)`;
    lines.push(
      `| ${nameCell} | ${tierLabel(f.tier)} | \`${f.outputPath}\` | ${yn(f.hasSkills)} | ${yn(f.hasAgents)} | ${yn(f.hasLocal)} | ${yn(f.hasCommands)} |`
    );
  }

  return lines.join('\n');
}

/** True when the target really writes into its dot directory. */
function usesDotDir(f: FormatterInfo): boolean {
  const paths = [
    f.outputPath,
    f.skillBasePath,
    f.hookConfigPath,
    f.mcpConfigPath,
    ...f.resources.map((resource) => resource.path),
  ];
  return paths.some((path) => path?.startsWith(`${f.dotDir}/`));
}

function generateOverview(f: FormatterInfo): string {
  const lines = [
    `| Property | Value |`,
    `|----------|-------|`,
    `| **Tier** | ${tierLabel(f.tier)} |`,
    `| **Main output** | \`${f.outputPath}\` |`,
    ...(usesDotDir(f) ? [`| **Dot directory** | \`${f.dotDir}/\` |`] : []),
    `| **Skills** | ${yn(f.hasSkills)}${f.hasSkills ? ` (\`${skillPath(f)}\`)` : ''} |`,
    `| **Agents** | ${yn(f.hasAgents)}${f.hasAgents ? ` (\`${agentPath(f)}\`)` : ''} |`,
    `| **Commands** | ${yn(f.hasCommands)}${f.hasCommands ? ` (\`${commandPath(f)}\`)` : ''} |`,
    `| **Local files** | ${yn(f.hasLocal)}${f.hasLocal ? ' (`CLAUDE.local.md`)' : ''} |`,
  ];
  return lines.join('\n');
}

function formatModes(versions: readonly string[]): string {
  const names = versions.map(code);
  return names.length === 1 ? `${names[0]} mode` : `${names.join(' and ')} modes`;
}

/**
 * " in `full` mode" when only some versions emit the resource, empty otherwise.
 */
function resourceModes(f: FormatterInfo, kind: TargetResourceCapability['kind']): string {
  const resource = f.resources.find((candidate) => candidate.kind === kind);
  if (!resource) return '';
  const everyVersion = f.versions.every((version) => resource.versions.includes(version.name));
  return everyVersion ? '' : ` in ${formatModes(resource.versions)}`;
}

function generateOutputFiles(f: FormatterInfo): string {
  const lines = [
    '| File | Path | Purpose |',
    '|------|------|---------|',
    `| Main instructions | \`${f.outputPath}\` | Primary rule file |`,
  ];

  if (f.name === 'factory') {
    lines.push(
      `| Always-on rules | \`.factory/rules/**/*.md\` | Split rule files when \`rulesMode: split\` |`
    );
  }

  if (f.hookConfigPath && f.hookVersions.length > 0) {
    const modeLabel = formatModes(f.hookVersions);
    const purpose =
      f.name === 'github'
        ? `Copilot CLI and cloud agent hooks in ${modeLabel}`
        : `Project hooks in ${modeLabel}`;
    lines.push(`| Lifecycle hooks | \`${f.hookConfigPath}\` | ${purpose} |`);
  }

  if (f.hasLocal) {
    lines.push(`| Local overrides | \`CLAUDE.local.md\` | Private instructions (gitignored) |`);
  }

  if (f.hasSkills) {
    lines.push(
      `| Skills | \`${skillPath(f)}\` | Reusable skill definitions${resourceModes(f, 'skills')} |`
    );
  }

  if (f.hasCommands) {
    const label =
      f.name === 'github' ? 'Prompts' : f.name === 'antigravity' ? 'Workflows' : 'Commands';
    const purpose =
      f.name === 'antigravity'
        ? 'Workflow shortcuts; simple commands remain inline'
        : 'Slash commands';
    lines.push(`| ${label} | \`${commandPath(f)}\` | ${purpose} |`);
  }

  if (f.hasAgents) {
    lines.push(`| Agents | \`${agentPath(f)}\` | Agent configurations |`);

    // GitHub also has top-level AGENTS.md
    if (f.name === 'github') {
      lines.push(`| Agents index | \`AGENTS.md\` | Top-level agents file |`);
    }
  }

  const mcp = f.resources.find((resource) => resource.kind === 'mcp');
  if (mcp) {
    lines.push(`| MCP servers | \`${mcp.path}\` | MCP server config${resourceModes(f, 'mcp')} |`);
  }

  const plugins = f.resources.find((resource) => resource.kind === 'plugins');
  if (plugins) {
    lines.push(`| Plugins | \`${plugins.path}\` | Plugin config${resourceModes(f, 'plugins')} |`);
  }

  return lines.join('\n');
}

function generateFeatures(f: FormatterInfo): string {
  const toolName = f.name as ToolName;

  const statusEmoji = (status: string | undefined): string => {
    switch (status) {
      case 'supported':
        return 'Yes';
      case 'partial':
        return 'Partial';
      case 'planned':
        return 'Planned';
      default:
        return 'No';
    }
  };

  const lines = ['| Feature | Supported |', '|---------|-----------|'];

  for (const feature of FEATURE_MATRIX) {
    const status = feature.tools[toolName];
    // Only show features that have an entry for this tool
    if (status !== undefined) {
      lines.push(`| ${feature.name} | ${statusEmoji(status)} |`);
    }
  }

  // Add features from formatter config that aren't in the matrix
  // (matrix only tracks original 7, so add skill/agent/command info for all)
  if (!FEATURE_MATRIX.some((feat) => feat.tools[toolName] !== undefined)) {
    // Fallback for formatters not in the feature matrix
    lines.push(`| Skills | ${f.hasSkills ? 'Yes' : 'No'} |`);
    lines.push(`| Agents | ${f.hasAgents ? 'Yes' : 'No'} |`);
    lines.push(`| Commands | ${f.hasCommands ? 'Yes' : 'No'} |`);
    lines.push(`| Local files | ${f.hasLocal ? 'Yes' : 'No'} |`);
  }

  return lines.join('\n');
}

/** Inline code span for a Markdown table cell. */
function code(value: string): string {
  return '`' + value + '`';
}

function generateVersions(f: FormatterInfo): string {
  const lines = ['| Version | Output |', '|---------|--------|'];
  for (const version of f.versions) {
    const suffix = version.name === f.defaultVersion ? ' (default)' : '';
    const description = version.description.replaceAll('|', String.raw`\|`);
    lines.push(`| ${code(version.name)}${suffix} | ${description} |`);
  }
  return lines.join('\n');
}

function generateIntegrations(f: FormatterInfo): string {
  const lines = ['| Block | Support |', '|-------|---------|'];

  const mcp = f.mcpConfigPath
    ? `${code(f.mcpConfigPath)} (${f.mcpConfigFormat ?? 'json'})`
    : 'Not supported';
  lines.push(`| ${code('@mcpServers')} | ${mcp} |`);

  let hooks = 'Not supported';
  if (f.hookConfigPath) {
    const versions = f.hookVersions.map(code).join(', ');
    hooks = versions ? `${code(f.hookConfigPath)} in ${versions}` : code(f.hookConfigPath);
  }
  lines.push(`| ${code('@hooks')} | ${hooks} |`);

  if (f.hookEvents.length > 0) {
    lines.push(`| Hook events | ${f.hookEvents.map(code).join(', ')} |`);
  }
  if (f.unsupportedBlocks.length > 0) {
    const blocks = f.unsupportedBlocks.map((block) => code(`@${block}`)).join(', ');
    lines.push(`| Not emitted | ${blocks} |`);
  }
  return lines.join('\n');
}

/** Search snippet for a target page: the main file plus what else the target gets. */
function targetDescription(f: FormatterInfo): string {
  const parts = [
    f.outputPath,
    f.hasSkills && 'skills',
    f.hasAgents && 'agents',
    f.hasCommands && 'commands',
    f.mcpConfigPath && 'MCP servers',
    f.hookConfigPath && 'hooks',
  ].filter((part): part is string => typeof part === 'string');
  const list = new Intl.ListFormat('en', { type: 'conjunction' }).format(parts);
  return `Generate ${f.displayName} config from PromptScript: ${list}. Output files, versions, and supported features.`;
}

/** What a prompt target writes, in the order of its output table. */
const PROMPT_TARGET_FILES: Record<string, ReadonlyArray<readonly [string, string]>> = {
  bundle: [
    ['index.json', 'Index of the bundles, sorted by id (primary file)'],
    ['<key>.json', 'One content-hashed bundle per prompt'],
  ],
  'prompt-text': [
    ['README.md', 'Table of the previews (primary file)'],
    ['<key>.md', 'Preview of the composed system message of one prompt'],
  ],
};

const PROMPT_TARGET_SUMMARY: Record<string, string> = {
  bundle:
    'compiles the `@prompts` entries of a program to portable JSON bundles. Each bundle holds the messages, inputs, output contract, model, governance and provenance of one prompt, and carries a content hash.',
  'prompt-text':
    'writes the composed system message of each prompt as Markdown, for reading. It is a preview of the bundle, not an approved artifact.',
};

/** Full page for a prompt target. */
function generatePromptTargetPage(f: FormatterInfo): string {
  const directory = f.outputPath.slice(0, f.outputPath.lastIndexOf('/'));
  const files = (PROMPT_TARGET_FILES[f.name] ?? []).map(
    ([name, purpose]) => `| \`${directory}/${name}\` | ${purpose} |`
  );
  const description = `Compile application prompts with the ${f.name} target: ${f.outputPath} and one file per prompt.`;
  return [
    '---',
    `title: ${f.displayName} Formatter`,
    `description: ${JSON.stringify(description)}`,
    'sidebar:',
    `  label: ${f.displayName}`,
    '---',
    '',
    `# ${f.displayName} Formatter`,
    '',
    '<!-- Auto-generated by `pnpm docs:formatters`. Do not edit manually. -->',
    '',
    `The \`${f.name}\` target ${PROMPT_TARGET_SUMMARY[f.name] ?? 'compiles application prompts.'} It is not a coding agent target. It is never part of an "all targets" default, so add it to \`targets\` to use it. It writes nothing for a program without \`@prompts\` entries and needs syntax \`1.6.0\`.`,
    '',
    '## Enable the Target',
    '',
    '```yaml',
    'targets:',
    `  - ${f.name}`,
    '```',
    '',
    '## Output Files',
    '',
    '| Path | Purpose |',
    '|------|---------|',
    ...files,
    '',
    'A target `output` moves the primary file, and the other files sit next to it. The target owns that directory.',
    '',
    '## Output Versions',
    '',
    generateVersions(f),
    '',
    '## See Also',
    '',
    '- [Application prompts guide](../../guides/application-prompts.md)',
    '- [Platform matrix](index.md)',
    '- [Configuration reference](../config.md)',
    '',
  ].join('\n');
}

/** Text a target page adds below its output files. */
const MAIN_FILE_NOTES: Record<string, string> = {
  openclaw: [
    'OpenClaw reads `AGENTS.md` of its agent workspace, by default `~/.openclaw/workspace`.',
    'So the file of a project counts when the project is the workspace.',
  ].join('\n'),
  neovate: 'Neovate also reads `CLAUDE.md`. With the `claude` target it gets the text twice.',
  kode: 'Kode also reads `CLAUDE.md`. With the `claude` target it gets the text twice.',
  openhands: [
    'OpenHands also reads `CLAUDE.md`. With the `claude` target it gets the text twice.',
    'A `CLAUDE.md` which is a link to `AGENTS.md` is read once.',
  ].join('\n'),
};

/** Text a target page adds below its MCP and hooks table. */
const INTEGRATION_NOTES: Record<string, string> = {
  codex: [
    'An agent that names `@mcpServers` entries gets them as `[mcp_servers.<name>]`',
    'tables in its `.codex/agents/<name>.toml`. `enabledTools` and `disabledTools`',
    'are written as `enabled_tools` and `disabled_tools`, `disabled: true` as',
    '`enabled = false`, and `timeoutMs` as both `startup_timeout_sec` and',
    '`tool_timeout_sec`, in seconds. An agent entry with one of these two keys keeps its',
    'value. The command is written as `command` and `args`.',
    'The `env` of an `http` or `sse` server is omitted with `PS4003`, because Codex',
    'refuses it. Codex does not let an agent file override MCP servers, so an agent gets the',
    'servers of the session. The tables stay for older versions, and a limit or an inline',
    'server of an agent is reported with `PS4003`.',
    '',
    'The `headers` of an `http` or `sse` server are written like this:',
    '',
    '| Header value | Codex key |',
    '|--------------|-----------|',
    '| `Authorization: "Bearer ${NAME}"` | `bearer_token_env_var = "NAME"` |',
    '| `"${NAME}"` as the whole value | `env_http_headers` |',
    '| Any other value | `http_headers` |',
    '',
    'Codex does not expand variables in `http_headers`. A value there with another',
    'reference, such as `$NAME` or `${NAME:-default}`, is sent as text and reported',
    'with `PS4003`. PromptScript reads no environment variable. The `headers` of a',
    '`stdio` server are omitted with `PS4003`.',
    '',
    'Each `@mcpServers` entry is written as a `[mcp_servers.<name>]` table in',
    '`.codex/config.toml`, below the `[agents]` table. Codex reads this file and starts',
    'the servers in a trusted project. They are open to every agent. A server which',
    'only one agent writes inline is not added there. A value which Codex cannot hold',
    'is reported with `PS4002`, and a server without a command or url is left out.',
    'The `cwd` of a `stdio` server, its working directory, is written too.',
    '',
    'Codex connects to stdio and streamable HTTP servers only, so an `sse` server',
    'is left out, also of agent files. A `${NAME}` in `env`, `command` or `url` is',
    'sent as text. `env` with',
    '`KEY: "${KEY}"` or `{ fromEnv: "KEY" }` passes the variable through `env_vars`.',
    '',
    'PromptScript writes a header of two lines into the file, with a hash of the',
    'content. It rewrites and removes the file only while the content matches. Once',
    'you edit the file, `prs compile` asks in a terminal and fails without one, and a',
    'run which has nothing to write there keeps the file and says so. With `markers:',
    'none` the generated files manifest holds the hash. If that manifest is lost, the',
    'next change of the servers needs you to delete the file, or `--force`. Keep your',
    'own settings in `~/.codex/config.toml`. `--force` and `output.overwrite` replace',
    'the file.',
    '',
    'The `maxThreads` and `maxDepth` options of the target are written as',
    '`[agents] max_threads` and `max_depth`. Codex 0.145 and later reads `max_threads`',
    'as `max_concurrent_threads_per_session`, and its newer agent backend ignores',
    '`max_depth`. Codex has no setting for `agentsFile`, so it is reported with',
    '`PS4002` and not written.',
    '',
    'When `prs compile` takes the old hooks of PromptScript out of a file of yours, it',
    'merges `maxThreads` and `maxDepth` into the `[agents]` table. Each merged line ends',
    'with `# set by PromptScript`, follows the config and is removed when the config no',
    'longer has the limit. Top-level `max_threads`, `max_depth` and `agents_file`, where',
    'earlier releases wrote them, move there too or are removed. A single `agents_file`',
    'beside your settings can stay, Codex ignores it. Every other line is yours and is',
    'not changed: with another value in your table, `prs compile` does not write the',
    'file.',
    '',
    'Native MCP reference: <https://developers.openai.com/codex/mcp>',
  ].join('\n'),
};

/** Full page for a target without a hand-written page. */
function generateTargetPage(f: FormatterInfo): string {
  if (f.tier === 'prompt') return generatePromptTargetPage(f);
  const enabled = f.defaultEnabled
    ? 'It is enabled by default in new projects.'
    : 'It is not enabled by default, add it to `targets` to use it.';
  const hookDocs = f.hookDocsUrl ? `\n\nNative hook reference: <${f.hookDocsUrl}>` : '';
  return [
    '---',
    `title: ${f.displayName} Formatter`,
    `description: ${JSON.stringify(targetDescription(f))}`,
    'sidebar:',
    `  label: ${f.displayName}`,
    '---',
    '',
    `# ${f.displayName} Formatter`,
    '',
    '<!-- Auto-generated by `pnpm docs:formatters`. Do not edit manually. -->',
    '',
    `PromptScript compiles your \`.prs\` sources to native ${f.displayName} configuration. The main output is \`${f.outputPath}\`. ${enabled}`,
    '',
    '## Enable the Target',
    '',
    '```yaml',
    'targets:',
    `  - ${f.name}`,
    '```',
    '',
    'Pick an output version when you need more than the default:',
    '',
    '```yaml',
    'targets:',
    `  - ${f.name}:`,
    `      version: ${f.defaultVersion}`,
    '```',
    '',
    '## At a Glance',
    '',
    generateOverview(f),
    '',
    '## Output Files',
    '',
    [generateOutputFiles(f), MAIN_FILE_NOTES[f.name]].filter(Boolean).join('\n\n'),
    '',
    '## Output Versions',
    '',
    generateVersions(f),
    '',
    '## MCP and Hooks',
    '',
    [generateIntegrations(f), INTEGRATION_NOTES[f.name]].filter(Boolean).join('\n\n') + hookDocs,
    '',
    '## Supported Features',
    '',
    generateFeatures(f),
    '',
    '## See Also',
    '',
    '- [Platform matrix](index.md)',
    '- [Configuration reference](../config.md)',
    '- [Target platforms and output families](../../features/target-platforms.md)',
    '',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  const checkMode = process.argv.includes('--check');
  let hasChanges = false;

  // 0. Build registry from source and validate
  const FORMATTERS = buildFormatterRegistry();
  validateAgainstTargetCatalog(FORMATTERS);
  validateAgainstFeatureMatrix(FORMATTERS);
  console.log(`Found ${FORMATTERS.length} formatters in the target registry\n`);

  // 1. Generate index page table
  const indexPath = join(DOCS_DIR, 'index.md');
  if (existsSync(indexPath)) {
    console.log('Generating: formatters/index.md');
    let content = readFileSync(indexPath, 'utf-8');
    const original = content;
    content = replaceGeneratedSection(
      content,
      'formatter-table',
      generateFormatterTable(FORMATTERS)
    );

    if (content !== original) {
      hasChanges = true;
      if (!checkMode) {
        writeFileSync(indexPath, content, 'utf-8');
        console.log('  Updated formatter table');
      } else {
        console.log('  Would update formatter table');
      }
    } else {
      console.log('  No changes');
    }
  }

  // 2. Generate dedicated formatter pages
  const dedicatedFormatters = FORMATTERS.filter((f) => f.hasDedicatedPage);
  for (const f of dedicatedFormatters) {
    const pagePath = join(DOCS_DIR, `${f.name}.md`);
    if (!existsSync(pagePath)) {
      console.warn(`  Skipping ${f.name}.md - file does not exist`);
      continue;
    }

    console.log(`Generating: formatters/${f.name}.md`);
    let content = readFileSync(pagePath, 'utf-8');
    const original = content;

    content = replaceGeneratedSection(content, 'overview', generateOverview(f));
    content = replaceGeneratedSection(content, 'output-files', generateOutputFiles(f));
    content = replaceGeneratedSection(content, 'features', generateFeatures(f));

    if (content !== original) {
      hasChanges = true;
      if (!checkMode) {
        writeFileSync(pagePath, content, 'utf-8');
        console.log('  Updated generated sections');
      } else {
        console.log('  Would update generated sections');
      }
    } else {
      console.log('  No changes');
    }
  }

  // 3. Generate full pages for targets without a hand-written page
  for (const f of FORMATTERS.filter((formatter) => !formatter.hasDedicatedPage)) {
    const pagePath = join(DOCS_DIR, `${f.name}.md`);
    if (!existsSync(pagePath)) hasChanges = true;
    if (!checkMode) writeFileSync(pagePath, generateTargetPage(f), 'utf-8');
  }

  if (checkMode && hasChanges) {
    console.error('\nFormatter docs are out of date. Run `pnpm docs:formatters` to update.');
    process.exit(1);
  }

  if (!checkMode) {
    console.log('\nDone. Generated sections updated.');
  } else {
    console.log('\nAll formatter docs are up to date.');
  }
}

main();
