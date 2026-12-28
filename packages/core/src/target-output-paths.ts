import type { KnownTarget } from './types/config.js';

/**
 * Default output paths for each target.
 */
export type DefaultOutputPathMap = Readonly<Record<KnownTarget, string>> &
  Readonly<Record<string, string>>;

const DEFAULT_OUTPUT_PATH_VALUES = {
  // Original 7
  github: '.github/copilot-instructions.md',
  claude: 'CLAUDE.md',
  cursor: '.cursor/rules/project.mdc',
  antigravity: '.agent/rules/project.md',
  factory: 'AGENTS.md',
  opencode: 'AGENTS.md',
  gemini: 'GEMINI.md',
  // Tier 1
  windsurf: '.windsurf/rules/project.md',
  cline: '.clinerules',
  roo: '.roorules',
  codex: 'AGENTS.md',
  continue: '.continue/rules/project.md',
  // Tier 2
  augment: '.augment/rules/project.md',
  goose: '.goosehints',
  kilo: '.kilocode/rules/project.md',
  amp: 'AGENTS.md',
  trae: '.trae/rules/project_rules.md',
  junie: '.junie/guidelines.md',
  kiro: '.kiro/steering/project.md',
  // Tier 3
  cortex: '.cortex/rules/project.md',
  crush: 'AGENTS.md',
  'command-code': '.commandcode/rules/project.md',
  kode: 'AGENTS.md',
  mcpjam: '.mcpjam/rules/project.md',
  'mistral-vibe': 'AGENTS.md',
  mux: 'AGENTS.md',
  openhands: 'AGENTS.md',
  pi: 'AGENTS.md',
  qoder: '.qoder/rules/project.md',
  'qwen-code': '.qwen/rules/project.md',
  zencoder: '.zencoder/rules/project.md',
  neovate: 'AGENTS.md',
  pochi: 'AGENTS.md',
  adal: '.adal/rules/project.md',
  iflow: '.iflow/rules/project.md',
  openclaw: 'AGENTS.md',
  codebuddy: '.codebuddy/rules/project.md',
  // AGENTS.md-only targets
  aider: 'AGENTS.md',
  'amazon-q': 'AGENTS.md',
  warp: 'AGENTS.md',
  zed: 'AGENTS.md',
  jules: 'AGENTS.md',
  devin: 'AGENTS.md',
  grok: 'AGENTS.md',
  // Priority B CLI agents
  kimi: 'AGENTS.md',
  mimo: 'AGENTS.md',
  'deep-agents': 'AGENTS.md',
  forgecode: 'AGENTS.md',
  hermes: 'AGENTS.md',
  // GitLab Duo (Agent Platform)
  'gitlab-duo': 'AGENTS.md',
  // Prompt targets: the primary file of a prompts/ directory
  bundle: 'prompts/index.json',
  'prompt-text': 'prompts/README.md',
} as const satisfies Record<KnownTarget, string>;

/** @internal Used by the CLI, see getDefaultOutputPath. */
export const DEFAULT_OUTPUT_PATHS: DefaultOutputPathMap = DEFAULT_OUTPUT_PATH_VALUES;
