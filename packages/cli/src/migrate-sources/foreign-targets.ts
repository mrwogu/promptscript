import {
  DEFAULT_OUTPUT_PATHS,
  getTargetDefinition,
  resolveTargetVersion,
  TARGET_CAPABILITIES,
  type KnownTarget,
  type TargetEntry,
} from '@promptscript/core';
import type { CliServices } from '../services.js';
import { parseTargetEntries, type ParsedTarget } from '../utils/target-config.js';
import type { ForeignBlock } from './foreign-blocks.js';
import type { ForeignProject } from './foreign-project.js';

const KIND_OF_BLOCK: Record<ForeignBlock['name'], string> = { mcpServers: 'mcp', hooks: 'hooks' };

/** What the project holds beside its rules, in the names of the target catalog. */
function kindsOf({ files, blocks }: ForeignProject): Set<string> {
  const folders = files.map(({ path }) => path.split('/')[1]!);
  return new Set([...folders, ...blocks.map(({ name }) => KIND_OF_BLOCK[name])]);
}

/** Whether a target has a place for a kind of resource in any of its versions. */
export function writesKind(kind: string, name: string): boolean {
  if (!Object.hasOwn(TARGET_CAPABILITIES, name)) return true;
  return getTargetDefinition(name as KnownTarget).resources.some((it) => it.kind === kind);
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

type Limits = Readonly<Record<string, readonly string[]>>;

/** The skills or agents which a target must not have. */
function namesOff(target: string, limits: Limits): string[] {
  return Object.keys(limits).filter((name) => limits[name]!.includes(target));
}

/** The names of all skills, with the one which PromptScript adds itself. */
function skillNames({ files }: ForeignProject): string[] {
  const names = files.map(({ path }) => /^\.promptscript\/skills\/([^/]+)\//.exec(path)?.[1]);
  return [...new Set(['promptscript', ...names.filter((name) => name !== undefined)])];
}

function getsSkill(skill: string, { config }: ParsedTarget): boolean {
  const { includeSkills } = config ?? {};
  return Array.isArray(includeSkills) ? includeSkills.includes(skill) : includeSkills !== false;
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
    const excluded = namesOff(name, foreign.agentLimits);
    const skillsOff = namesOff(name, foreign.skillLimits);
    const skills = skillNames(foreign).filter((skill) => !skillsOff.includes(skill));
    const config = {
      ...(skillsOff.length > 0 ? { includeSkills: skills } : {}),
      ...settings.get(name),
      ...target.config,
      ...(missedKinds(target, kinds).length > 0 ? { version: 'full' } : {}),
      ...(excluded.length > 0 ? { excludeAgents: excluded } : {}),
    };
    return Object.keys(config).length > 0 ? { [name]: config } : name;
  });
}

/** Say which skills and agents a new config leaves out of a target. */
export function limitNotes(
  { agentLimits, skillLimits, toolName }: ForeignProject,
  targets: readonly ParsedTarget[]
): string[] {
  return targets.flatMap(({ name }) => {
    const agents = namesOff(name, agentLimits);
    const skills = namesOff(name, skillLimits);
    const reason =
      `${toolName} does not give them to ${name}, or it limits them in a way which PromptScript ` +
      'cannot write there.';
    return [
      ...(agents.length > 0
        ? [
            `${name} does not get these agents: ${agents.join(', ')}. ${reason} promptscript.yaml ` +
              'has them in excludeAgents.',
          ]
        : []),
      ...(skills.length > 0
        ? [
            `${name} does not get these skills: ${skills.join(', ')}. ${reason} promptscript.yaml ` +
              'has the others in includeSkills, so add a new skill there too.',
          ]
        : []),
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

/** Say which targets cannot be compiled, because a folder has the name of their file. */
export async function folderNotes(
  targets: readonly ParsedTarget[],
  services: CliServices
): Promise<string[]> {
  const notes: string[] = [];
  for (const { name, config } of targets) {
    const path = config?.output ?? DEFAULT_OUTPUT_PATHS[name];
    if (path === undefined || !services.fs.existsSync(path)) continue;
    if ((await services.fs.lstat?.(path))?.isDirectory() !== true) continue;
    notes.push(
      `${path} is a folder, and PromptScript writes a file with this name for ${name}, so prs ` +
        `compile would stop. Before you compile, set "output: ${path}/promptscript.md" for ${name} ` +
        'in promptscript.yaml, and delete the files of the other tool in the folder. Or remove the ' +
        'folder.'
    );
  }
  return notes;
}

const KIND_NAMES: Record<string, string> = { mcp: 'MCP servers', agents: 'subagents' };

/** Say which targets have no place for what the project holds, in any version. */
export function unwrittenNotes(
  foreign: ForeignProject,
  targets: readonly ParsedTarget[]
): string[] {
  return [...kindsOf(foreign)].flatMap((kind) => {
    const names = targets.filter(({ name }) => !writesKind(kind, name)).map(({ name }) => name);
    if (names.length === 0) return [];
    return [
      `PromptScript writes no ${KIND_NAMES[kind] ?? kind} for ${[...new Set(names)].join(', ')}. ` +
        'Set them up in the tool itself.',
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
      `Agent ${agent} was left out: ${foreign.toolName} does not give it to ${names.join(', ')}, or ` +
        `PromptScript cannot write its limits there, so it could do more. Add "excludeAgents: [${agent}]" to ${names.join(' and ')} in ` +
        'promptscript.yaml, then run prs migrate again.'
    );
  }
  return { ...foreign, files: foreign.files.filter(({ path }) => !left.has(path)) };
}

/** The same for the skills which a configured target must not have. */
export function withoutLimitedSkills(
  foreign: ForeignProject,
  targets: readonly ParsedTarget[],
  warnings: string[]
): ForeignProject {
  let { files } = foreign;
  for (const [skill, limited] of Object.entries(foreign.skillLimits)) {
    const names = targets
      .filter((target) => limited.includes(target.name) && getsSkill(skill, target))
      .map(({ name }) => name);
    if (names.length === 0) continue;
    files = files.filter(({ path }) => !path.startsWith(`.promptscript/skills/${skill}/`));
    warnings.push(
      `Skill ${skill} was left out: ${foreign.toolName} does not give it to ${names.join(', ')}, or ` +
        'only without a use by the model, which PromptScript cannot write there. Set ' +
        `"includeSkills" of ${names.join(' and ')} in promptscript.yaml to a list without it, then ` +
        'run prs migrate again.'
    );
  }
  return { ...foreign, files };
}

/** What a target setting turns off, with the folder and the word for the user. */
const SWITCHES = [
  { key: 'includeSkills', folder: 'skills' },
  { key: 'includeAgents', folder: 'agents' },
] as const;

/**
 * The project for an existing config, without the skills or agents which a configured target
 * would get although the other tool turns them off for it.
 */
export function withoutOffKinds(
  foreign: ForeignProject,
  targets: readonly ParsedTarget[],
  warnings: string[]
): ForeignProject {
  let { files, agentLimits, skillLimits } = foreign;
  const settings = parseTargetEntries(foreign.targets);
  for (const { key, folder } of SWITCHES) {
    const isIn = ({ path }: { path: string }): boolean =>
      path.startsWith(`.promptscript/${folder}/`);
    const off = settings.filter(({ config }) => config?.[key] === false).map(({ name }) => name);
    const open = targets.filter(
      ({ name, config }) => off.includes(name) && config?.[key] !== false
    );
    if (open.length === 0 || !files.some(isIn)) continue;
    files = files.filter((file) => !isIn(file));
    if (folder === 'agents') agentLimits = {};
    else skillLimits = {};
    const names = [...new Set(open.map(({ name }) => name))].join(' and ');
    warnings.push(
      `The ${folder} were left out: ${foreign.toolName} has none for ${names}. Add ` +
        `"${key}: false" to ${names} in promptscript.yaml, then run prs migrate again.`
    );
  }
  return { ...foreign, files, agentLimits, skillLimits };
}
