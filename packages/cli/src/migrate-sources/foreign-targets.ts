import {
  DEFAULT_OUTPUT_PATHS,
  getTargetDefinition,
  isAgentIncluded,
  isSkillIncluded,
  resolveTargetVersion,
  TARGET_CAPABILITIES,
  type KnownTarget,
  type TargetEntry,
} from '@promptscript/core';
import { parseSkillMd } from '@promptscript/resolver';
import type { CliServices } from '../services.js';
import { isBelowLink } from '../utils/linked-skills.js';
import { hasPromptScriptMarker } from '../utils/output-ownership.js';
import { parseTargetEntries, type ParsedTarget } from '../utils/target-config.js';
import type { ForeignBlock } from './foreign-blocks.js';
import { isOwnFile, plainPath, type ForeignProject, type SharedOutput } from './foreign-project.js';
import { readSource } from './source-files.js';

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

function agentsOff(name: string, limits: ForeignProject['agentLimits']): string[] {
  return Object.keys(limits).filter((agent) => limits[agent]!.includes(name));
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
  { agentLimits }: ForeignProject,
  targets: readonly ParsedTarget[]
): string[] {
  const namesFor = new Map<string, string[]>();
  for (const { name } of targets) {
    const agents = agentsOff(name, agentLimits).join(', ');
    if (agents !== '') namesFor.set(agents, [...(namesFor.get(agents) ?? []), name]);
  }
  return [...namesFor].map(
    ([agents, names]) =>
      `These agents are left out for ${names.join(' and ')}: ${agents}. Their files limit what ` +
      'they may do, and PromptScript cannot write that limit there, so they could do more. ' +
      'promptscript.yaml has them in excludeAgents.'
  );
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

/** Whether a target writes a file or folder which many tools read. */
function writesShared(output: SharedOutput, { name, config }: ParsedTarget): boolean {
  if (output === 'AGENTS.md') {
    return plainPath(config?.output ?? DEFAULT_OUTPUT_PATHS[name] ?? '') === output;
  }
  if (!Object.hasOwn(TARGET_CAPABILITIES, name) || config?.includeSkills === false) return false;
  if (config?.skillBaseDir) return plainPath(config.skillBaseDir) === output;
  const definition = getTargetDefinition(name as KnownTarget);
  const version = resolveTargetVersion(definition, config?.version);
  return definition.resources.some(
    ({ path, versions }) => path.startsWith(`${output}/`) && versions.includes(version)
  );
}

/** Say what the other tool writes for everybody, when no target of the project does. */
export function sharedOutputNotes(
  { toolName, sharedOutputs }: ForeignProject,
  targets: readonly ParsedTarget[]
): string[] {
  const missed = [...new Set(sharedOutputs)].filter(
    (output) => !targets.some((target) => writesShared(output, target))
  );
  if (missed.length === 0) return [];
  return [
    `None of your targets writes ${missed.join(' or ')}. ${toolName} does, for every tool which ` +
      'reads it. Add a target which does too, for example codex, when you still need it.',
  ];
}

const SHARED_SKILLS = '.agents/skills';

/** What a person reads in a skill. The other keys can differ in a copy of the same skill. */
function skillText(content: string): string {
  const { description, content: body } = parseSkillMd(content.replaceAll('\r\n', '\n'));
  return `${description?.trim()}\n${body.trim()}`;
}

/** Whether a folder has another skill, which compile has not written. */
async function isOtherSkill(path: string, own: string, services: CliServices): Promise<boolean> {
  try {
    // Compile does not write through a link
    if (isBelowLink(services.cwd, path) || !(await isOwnFile(path, services))) return false;
    const content = await readSource(path, services);
    return !hasPromptScriptMarker(content) && skillText(content) !== skillText(own);
  } catch {
    // It is only named, so one which cannot be read must not stop the command
    return false;
  }
}

/** Name the installed skills which a compile would replace with the skills of the other tool. */
export async function installedSkillNotes(
  { files }: Pick<ForeignProject, 'files'>,
  targets: readonly ParsedTarget[],
  services: CliServices
): Promise<string[]> {
  const writers = targets.filter((target) => writesShared(SHARED_SKILLS, target));
  const names: string[] = [];
  for (const { path, content } of files) {
    const name = /^\.promptscript\/skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1];
    if (name === undefined) continue;
    if (!writers.some(({ config }) => isSkillIncluded(name, config))) continue;
    const installed = `${SHARED_SKILLS}/${name}/SKILL.md`;
    if (await isOtherSkill(installed, content.toString(), services)) names.push(name);
  }
  if (names.length === 0) return [];
  return [
    `${SHARED_SKILLS} already has these skills with another text: ${names.join(', ')}. ` +
      'prs compile --force would replace the SKILL.md there. Rename one of them when you need both.',
  ];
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
      .filter((target) => limited.includes(target.name) && isAgentIncluded(agent, target.config))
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

/** What a target setting turns off, with the folder and the word for the user. */
const SWITCHES = [
  { key: 'includeSkills', folder: 'skills', isIncluded: isSkillIncluded },
  { key: 'includeAgents', folder: 'agents', isIncluded: isAgentIncluded },
] as const;

/** The name of a skill or an agent from the path of its copy. */
function copiedName(path: string): string {
  return path.split('/')[2]!.replace(/\.md$/, '');
}

/**
 * The project for an existing config, without the skills or agents which a configured target
 * would get although the other tool turns them off for it.
 */
export function withoutOffKinds(
  foreign: ForeignProject,
  targets: readonly ParsedTarget[],
  warnings: string[]
): ForeignProject {
  let { files, agentLimits } = foreign;
  const settings = parseTargetEntries(foreign.targets);
  for (const { key, folder, isIncluded } of SWITCHES) {
    const isIn = ({ path }: { path: string }): boolean =>
      path.startsWith(`.promptscript/${folder}/`);
    const off = new Set(
      settings.filter(({ config }) => config?.[key] === false).map(({ name }) => name)
    );
    const copied = [...new Set(files.filter(isIn).map(({ path }) => copiedName(path)))];
    const open = targets.filter(
      ({ name, config }) => off.has(name) && copied.some((it) => isIncluded(it, config))
    );
    if (open.length === 0) continue;
    files = files.filter((file) => !isIn(file));
    if (folder === 'agents') agentLimits = {};
    const names = [...new Set(open.map(({ name }) => name))].join(' and ');
    warnings.push(
      `The ${folder} were left out: ${foreign.toolName} has none for ${names}. Add ` +
        `"${key}: false" to ${names} in promptscript.yaml, then run prs migrate again.`
    );
  }
  return { ...foreign, files, agentLimits };
}
