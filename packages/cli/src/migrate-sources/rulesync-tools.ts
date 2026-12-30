import { getTargetDefinition, type KnownTarget } from '@promptscript/core';
import { isTable, tableOf, type Table } from './foreign-project.js';

/** Targets of rulesync with another name in PromptScript. */
const RENAMED = new Map(
  Object.entries({
    claudecode: 'claude',
    'claudecode-legacy': 'claude',
    codexcli: 'codex',
    copilot: 'github',
    copilotcli: 'github',
    factorydroid: 'factory',
    'antigravity-ide': 'antigravity',
    'antigravity-cli': 'antigravity',
    augmentcode: 'augment',
    'augmentcode-legacy': 'augment',
    commandcode: 'command-code',
    cortexcode: 'cortex',
    deepagents: 'deep-agents',
    gitlabduo: 'gitlab-duo',
    grokbuild: 'grok',
    grokcli: 'grok',
    hermesagent: 'hermes',
    'kimi-code': 'kimi',
    'kiro-cli': 'kiro',
    'kiro-ide': 'kiro',
    mimocode: 'mimo',
    opencodev1: 'opencode',
    qwencode: 'qwen-code',
    vibe: 'mistral-vibe',
    warpcli: 'warp',
  })
);

const SAME_NAME = new Set(
  (
    'amp cline codebuddy continue crush cursor devin goose junie kilo kiro openclaw opencode ' +
    'openhands pi qoder roo trae warp zed'
  ).split(' ')
);

export function targetOf(name: string): string | undefined {
  return SAME_NAME.has(name) ? name : RENAMED.get(name);
}

/** The parts of a project which rulesync can turn on for each tool. */
export type RulesyncFeature =
  'rules' | 'mcp' | 'subagents' | 'commands' | 'skills' | 'hooks' | 'permissions';

/** What `rulesync.jsonc` turns on, with the targets of PromptScript as names. */
export interface RulesyncTools {
  targets: string[];
  /** Named tools for which nothing is on, so rulesync writes no file for them */
  offTargets: string[];
  /** Whether the config names no single tools */
  isOpen: boolean;
  isOn(feature: RulesyncFeature): boolean;
  /** The targets which do not get a feature */
  without(feature: RulesyncFeature): string[];
}

/** A list has the names, a table has a switch or options for each name. */
function enabledFeatures(value: unknown): Set<string> {
  if (Array.isArray(value)) return new Set(value.map(String));
  const isOn = (option: unknown): boolean => option === true || isTable(option);
  return new Set(
    Object.entries(tableOf(value))
      .filter(([, option]) => isOn(option))
      .map(([name]) => name)
  );
}

export function readTools(config: Table, notes: string[]): RulesyncTools {
  const raw = config['targets'];
  const names = Array.isArray(raw) ? raw.map(String) : Object.keys(tableOf(raw));
  const isOpen = names.length === 0 || names.includes('*');
  if (isOpen) {
    notes.push(
      'rulesync.jsonc names no single tools. Check the targets in promptscript.yaml, ' +
        'or name them with --targets.'
    );
  }
  // Without the setting rulesync writes only the rules
  const shared = enabledFeatures(config['features'] ?? ['rules']);
  const tools = names
    .filter((name) => name !== '*')
    .map((name) => ({
      name,
      target: targetOf(name),
      features: isTable(raw) ? enabledFeatures(raw[name]) : shared,
    }));
  const unknown = tools.filter(({ target }) => target === undefined).map(({ name }) => name);
  if (unknown.length > 0) {
    notes.push(`PromptScript has no target for these tools of rulesync: ${unknown.join(', ')}.`);
  }
  // Two tools can be one target, and then it gets what one of them has
  const byTarget = new Map<string, Set<string>>();
  for (const { target, features } of tools) {
    if (target === undefined) continue;
    byTarget.set(target, new Set([...(byTarget.get(target) ?? []), ...features]));
  }
  // A tool without a target only counts when no other one is left
  const known = byTarget.size > 0 ? tools.filter(({ target }) => target !== undefined) : tools;
  const all = [...byTarget.keys()];
  const targets = all.filter((name) => byTarget.get(name)!.size > 0);
  const offTargets = all.filter((name) => !targets.includes(name));
  if (offTargets.length > 0) {
    notes.push(
      `rulesync.jsonc turns nothing on for ${offTargets.join(', ')}, so these are no targets.`
    );
  }
  const has = (features: Set<string>, name: string): boolean =>
    features.has('*') || features.has(name);
  return {
    targets,
    offTargets,
    isOpen,
    isOn: (feature) =>
      (isOpen && has(shared, feature)) || known.some(({ features }) => has(features, feature)),
    without: (feature) => targets.filter((name) => !has(byTarget.get(name)!, feature)),
  };
}

/** The targets which have a place for this kind of resource. */
export function targetsWith(kind: 'mcp' | 'commands', targets: readonly string[]): string[] {
  return targets.filter((name) =>
    getTargetDefinition(name as KnownTarget).resources.some((resource) => resource.kind === kind)
  );
}
