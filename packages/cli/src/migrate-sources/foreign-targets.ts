import {
  getTargetDefinition,
  resolveTargetVersion,
  TARGET_CAPABILITIES,
  type KnownTarget,
  type TargetEntry,
} from '@promptscript/core';
import { parseTargetEntries, type ParsedTarget } from '../utils/target-config.js';
import type { ForeignBlock } from './foreign-blocks.js';
import type { ForeignProject } from './foreign-project.js';

const KIND_OF_BLOCK: Record<ForeignBlock['name'], string> = { mcpServers: 'mcp' };

/** What the project holds beside its rules, in the names of the target catalog. */
function kindsOf({ files, blocks }: ForeignProject): Set<string> {
  const folders = files.map(({ path }) => path.split('/')[1]!);
  return new Set([...folders, ...blocks.map(({ name }) => KIND_OF_BLOCK[name])]);
}

/** The kinds which a target writes, but not in the version it has. */
function missedKinds({ name, config }: ParsedTarget, kinds: ReadonlySet<string>): string[] {
  if (!Object.hasOwn(TARGET_CAPABILITIES, name)) return [];
  const definition = getTargetDefinition(name as KnownTarget);
  const version = resolveTargetVersion(definition, config?.version);
  return definition.resources
    .filter(({ kind, versions }) => kinds.has(kind) && versions.includes('full'))
    .filter(({ versions }) => !versions.includes(version))
    .map(({ kind }) => (kind === 'mcp' ? 'MCP servers' : kind));
}

function agentsOff(name: string, limits: ForeignProject['agentLimits']): string[] {
  return Object.keys(limits).filter((agent) => limits[agent]!.includes(name));
}

function getsAgent(agent: string, { config }: ParsedTarget): boolean {
  const { includeAgents, excludeAgents } = config ?? {};
  if (includeAgents === false || excludeAgents?.includes(agent)) return false;
  return !Array.isArray(includeAgents) || includeAgents.includes(agent);
}

/** The targets of a new config with what they need to write the other project as it was. */
export function withForeignSettings(
  targets: TargetEntry[],
  foreign: ForeignProject
): TargetEntry[] {
  const kinds = kindsOf(foreign);
  const settings = new Map(
    parseTargetEntries(foreign.targets).map(({ name, config }) => [name, config])
  );
  return parseTargetEntries(targets).map((target) => {
    const { name } = target;
    const excluded = agentsOff(name, foreign.agentLimits);
    const config = {
      ...settings.get(name),
      ...target.config,
      ...(missedKinds(target, kinds).length > 0 ? { version: 'full' } : {}),
      ...(excluded.length > 0 ? { excludeAgents: excluded } : {}),
    };
    return Object.keys(config).length > 0 ? { [name]: config } : name;
  });
}

/** Say which agents a new config leaves out of a target. */
export function agentLimitNotes(
  { agentLimits, toolName }: ForeignProject,
  targets: readonly ParsedTarget[]
): string[] {
  return targets.flatMap(({ name }) => {
    const agents = agentsOff(name, agentLimits);
    if (agents.length === 0) return [];
    return [
      `${name} does not get these agents: ${agents.join(', ')}. ${toolName} limits what they may ` +
        `do, and PromptScript cannot write that limit for ${name}. promptscript.yaml has them ` +
        `in excludeAgents.`,
    ];
  });
}

/** Say what an existing config does not write, because it is not changed. */
export function versionNotes(foreign: ForeignProject, targets: readonly ParsedTarget[]): string[] {
  const kinds = kindsOf(foreign);
  return targets.flatMap((target) => {
    const missed = missedKinds(target, kinds);
    if (missed.length === 0) return [];
    return [
      `${target.name} does not write ${missed.join(', ')} in its version. ` +
        `Set "version: full" for ${target.name} in promptscript.yaml.`,
    ];
  });
}

/**
 * The project for an existing config. An agent which a configured target would write without its
 * limits is left out, until the config excludes it there.
 */
export function withoutUnlimitedAgents(
  foreign: ForeignProject,
  targets: readonly ParsedTarget[],
  warnings: string[]
): ForeignProject {
  const left = new Set<string>();
  for (const [agent, limited] of Object.entries(foreign.agentLimits)) {
    const names = targets
      .filter((target) => limited.includes(target.name) && getsAgent(agent, target))
      .map(({ name }) => name);
    if (names.length === 0) continue;
    left.add(`.promptscript/agents/${agent}.md`);
    warnings.push(
      `Agent ${agent} was left out: PromptScript cannot write its limits for ${names.join(', ')}, ` +
        `so it could do more there. Add "excludeAgents: [${agent}]" to ${names.join(' and ')} in ` +
        'promptscript.yaml, then run prs migrate again.'
    );
  }
  return { ...foreign, files: foreign.files.filter(({ path }) => !left.has(path)) };
}
