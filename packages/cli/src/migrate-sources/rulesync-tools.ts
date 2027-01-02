import { isTable, tableOf, type SharedOutput, type Table } from './foreign-project.js';

/** Targets of rulesync with another name in PromptScript. */
const RENAMED = new Map(
  Object.entries({
    claudecode: 'claude',
    'claudecode-legacy': 'claude',
    codexcli: 'codex',
    copilot: 'github',
    copilotcli: 'github',
    factorydroid: 'factory',
    // Older versions of rulesync have this one
    geminicli: 'gemini',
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
    qodercn: 'qoder',
    qwencode: 'qwen-code',
    traecn: 'trae',
    vibe: 'mistral-vibe',
    warpcli: 'warp',
    // It goes on with the files of Roo Code
    zoocode: 'roo',
  })
);

const SAME_NAME = new Set(
  (
    'amp antigravity cline codebuddy continue crush cursor devin goose junie kilo kiro openclaw opencode ' +
    'openhands pi qoder roo trae warp windsurf zed'
  ).split(' ')
);

export function targetOf(name: string): string | undefined {
  return SAME_NAME.has(name) ? name : RENAMED.get(name);
}

/** Names for everybody who reads a file or folder, so there is no single target for them. */
const SHARED_OUTPUTS: Record<string, { output: SharedOutput; feature: RulesyncFeature }> = {
  agentsmd: { output: 'AGENTS.md', feature: 'rules' },
  agentsskills: { output: '.agents/skills', feature: 'skills' },
};

/** The targets which read what rulesync writes for a name such as `agentsmd` */
export interface SharedReaders {
  name: string;
  targets: readonly string[];
}

export const NO_READERS: SharedReaders = { name: '', targets: [] };

/** Instruction files with the tools of rulesync which write them */
const OUTPUTS: readonly [RegExp, readonly string[]][] = [
  [/^claude\.md$/i, ['claudecode', 'claudecode-legacy']],
  [/^GEMINI\.md$/, ['geminicli']],
  [/^\.goosehints$/, ['goose']],
  [/^\.github\//, ['copilot', 'copilotcli']],
  [/^\.cursor\/rules\//, ['cursor']],
  [/^\.clinerules\//, ['cline']],
  [/^\.roo\/rules\//, ['roo', 'zoocode']],
  [/^\.windsurf\/rules\//, ['devin', 'windsurf']],
];
/** Tools with another file for the root rule. All others have AGENTS.md. */
const WITHOUT_AGENTS_MD = new Set(
  (
    'claudecode claudecode-legacy geminicli copilot copilotcli cursor kiro kiro-cli kiro-ide trae traecn ' +
    'junie qwencode kimi-code deepagents gitlabduo codebuddy crush replit augmentcode ' +
    'augmentcode-legacy goose openhands windsurf'
  ).split(' ')
);

/** Whether rulesync writes an instruction file for one of the tools, or for any without names. */
function isWritten(path: string, names: readonly string[]): boolean {
  const isOpen = names.length === 0 || names.includes('*');
  if (path === 'AGENTS.md') return isOpen || names.some((name) => !WITHOUT_AGENTS_MD.has(name));
  const writers = OUTPUTS.find(([pattern]) => pattern.test(path))?.[1] ?? [];
  return isOpen ? writers.length > 0 : writers.some((name) => names.includes(name));
}

/** All targets for which rulesync can write. */
const KNOWN_TARGETS = new Set([...SAME_NAME, ...RENAMED.values()]);

/** The parts of a project which rulesync can turn on for each tool. */
export type RulesyncFeature =
  'rules' | 'mcp' | 'subagents' | 'commands' | 'skills' | 'hooks' | 'permissions';

/** What the options of a tool can select a rule by. */
export interface RuleName {
  /** The path below the folder of the rules, without `.md` */
  name: string;
  isRoot: boolean;
}

/** What `rulesync.jsonc` turns on for a list of targets of PromptScript. */
export interface RulesyncTools {
  /** The targets which every answer is about */
  targets: readonly string[];
  /** Whether at least one of the targets has a feature */
  isOn(feature: RulesyncFeature): boolean;
  /** Whether a tool of the config has a feature, also when it is no target of the project */
  isOnForAny(feature: RulesyncFeature): boolean;
  /** The targets which do not get a feature */
  without(feature: RulesyncFeature): string[];
  /** The targets which do not get a rule. One without a name in the config is like `agentsmd` */
  withoutRule(rule: RuleName): string[];
  /** The targets which get a file only through a shared name, when the config has it */
  readersOf(name: string | undefined): SharedReaders;
  /** The targets which rulesync.jsonc does not name */
  unnamed: readonly string[];
}

export interface RulesyncConfig {
  /** The targets with a feature. The config can name none. */
  targets: string[];
  /** Named tools for which nothing is on, so rulesync writes no file for them */
  offTargets: string[];
  /** Whether rulesync writes an instruction file for one of the tools */
  writes(path: string): boolean;
  /** Whether rulesync writes files for a target */
  writesFor(target: string): boolean;
  sharedOutputs: SharedOutput[];
  toolsFor(targets: readonly string[]): RulesyncTools;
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

/** Whether a tool with these features and options gets a rule. */
function getsRule(features: Set<string>, options: Table, { name, isRoot }: RuleName): boolean {
  if (!features.has('*') && !features.has('rules')) return false;
  const { include, includeRoot = true } = options;
  if (isRoot && includeRoot !== true) return false;
  if (include === undefined) return true;
  if (!Array.isArray(include)) return false;
  const names = new Set(include.map((item) => String(item).replace(/\.md$/, '')));
  return names.has('*') || names.has(name);
}

/** Whether an option which selects the rules is not understood. */
function isUnclear({ include, includeRoot }: Table): boolean {
  const isList = include === undefined || Array.isArray(include);
  return !isList || !(includeRoot === undefined || typeof includeRoot === 'boolean');
}

export function readTools(config: Table, notes: string[]): RulesyncConfig {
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
  const all = tableOf(raw)['*'] ?? config['features'] ?? ['rules'];
  const shared = enabledFeatures(all);
  const tools = names
    .filter((name) => name !== '*')
    .map((name) => ({
      name,
      target: targetOf(name),
      features: isTable(raw) ? enabledFeatures(raw[name]) : shared,
      options: tableOf(tableOf(isTable(raw) ? raw[name] : all)['rules']),
    }));
  const isShared = (name: string): boolean => Object.hasOwn(SHARED_OUTPUTS, name);
  const unknown = tools
    .filter(({ name, target }) => target === undefined && !isShared(name))
    .map(({ name }) => name);
  if (unknown.length > 0) {
    notes.push(`PromptScript has no target for these tools of rulesync: ${unknown.join(', ')}.`);
  }
  // Two tools can be one target, and then it gets what one of them has
  const byTarget = new Map<string, Set<string>>();
  for (const { target, features } of tools) {
    if (target === undefined) continue;
    byTarget.set(target, new Set([...(byTarget.get(target) ?? []), ...features]));
  }
  const named = [...byTarget.keys()];
  const targets = named.filter((name) => byTarget.get(name)!.size > 0);
  const offTargets = named.filter((name) => !targets.includes(name));
  if (offTargets.length > 0) {
    notes.push(
      `rulesync.jsonc turns nothing on for ${offTargets.join(', ')}, so these are no targets.`
    );
  }
  const forOthers = { name: '*', features: shared, options: tableOf(tableOf(all)['rules']) };
  const unclear = [...tools, ...(isOpen ? [forOthers] : [])].filter(({ options }) =>
    isUnclear(options)
  );
  if (unclear.length > 0) {
    notes.push(
      `The value of "include" or "includeRoot" in rulesync.jsonc is unknown for ` +
        `${unclear.map(({ name }) => name).join(', ')}, so no rule which it selects was taken for them.`
    );
  }
  const has = (features: Set<string>, name: string): boolean =>
    features.has('*') || features.has(name);
  // Without names rulesync writes for all its tools. What it does not write for gets nothing.
  const featuresOf = (name: string): Set<string> =>
    byTarget.get(name) ?? (isOpen && KNOWN_TARGETS.has(name) ? shared : new Set());
  const sharedOutputs = tools.flatMap(({ name, features }) => {
    if (!isShared(name)) return [];
    const { output, feature } = SHARED_OUTPUTS[name]!;
    return has(features, feature) ? [output] : [];
  });
  // Without names rulesync writes these too
  const openOutputs = Object.entries(SHARED_OUTPUTS)
    .filter(([name, { feature }]) => isOpen && !names.includes(name) && has(shared, feature))
    .map(([, { output }]) => output);
  // The rules of an AGENTS.md for everybody are rules of the project too
  const hasSharedRules = sharedOutputs.includes('AGENTS.md');
  const hasSharedSkills = sharedOutputs.includes('.agents/skills');
  const sharedRules = tools.filter(
    ({ name, features }) => name === 'agentsmd' && has(features, 'rules')
  );
  const everyone = isOpen ? [shared, ...byTarget.values()] : [...byTarget.values()];
  const isUnnamed = (name: string): boolean =>
    !byTarget.has(name) && !(isOpen && KNOWN_TARGETS.has(name));
  return {
    targets,
    offTargets,
    writes: (path) => isWritten(path, names),
    writesFor: (target) => isOpen || byTarget.has(target),
    sharedOutputs: [...sharedOutputs, ...openOutputs],
    toolsFor: (names) => {
      // A target which the config does not name gets what everybody can read
      const isOff = (name: string, feature: string): boolean =>
        !has(featuresOf(name), feature) &&
        !(feature === 'skills' && hasSharedSkills && isUnnamed(name));
      return {
        targets: names,
        isOn: (feature) => names.some((name) => !isOff(name, feature)),
        isOnForAny: (feature) =>
          everyone.some((features) => has(features, feature)) ||
          (feature === 'rules' && hasSharedRules),
        without: (feature) => names.filter((name) => isOff(name, feature)),
        withoutRule: (rule) =>
          names.filter((name) => {
            if (isUnnamed(name) && !hasSharedRules) return false;
            const own = isUnnamed(name)
              ? sharedRules
              : tools.filter(({ target }) => target === name);
            const readers = own.length > 0 ? own : [forOthers];
            return !readers.some(({ features, options }) => getsRule(features, options, rule));
          }),
        readersOf: (name) => {
          const isRead = name !== undefined && sharedOutputs.includes(SHARED_OUTPUTS[name]!.output);
          return isRead ? { name, targets: names.filter(isUnnamed) } : NO_READERS;
        },
        unnamed: names.filter(isUnnamed),
      };
    },
  };
}
