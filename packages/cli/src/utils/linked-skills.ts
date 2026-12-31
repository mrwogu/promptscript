import type { FormatterOutput } from '@promptscript/compiler';
import {
  classifyOutputResource,
  collectSkillResourcePaths,
  ErrorCode,
  PSError,
  TARGET_CAPABILITIES,
  type OutputPlan,
} from '@promptscript/core';
import { constants, lstatSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { stripControlCharacters } from '../commands/release/git.js';
import type { GeneratedManifest } from './generated-manifest.js';
import { stripMarkers, withLf } from './markers.js';
import { hasPromptScriptMarker } from './output-ownership.js';

/** Name of the folder in which a tool has its skills. */
const SKILLS_FOLDER = 'skills';
const SKILL_FILE = 'SKILL.md';

/** Skill folders which are links, with the folder each one leads to. */
export type LinkedSkills = ReadonlyMap<string, string>;

/**
 * Where a skill folder leads, when it is one link to the folder of the same skill in the same
 * root. Undefined for everything else: a real folder, a link out of the root, a link to
 * another link, or a target which is no skill.
 */
function linkedSkillTarget(root: string, folder: string): string | undefined {
  try {
    const link = resolve(root, folder);
    if (!lstatSync(link).isSymbolicLink()) return undefined;
    const target = resolve(dirname(link), readlinkSync(link));
    const path = relative(root, target);
    if (path === '' || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) {
      return undefined;
    }
    const isSameSkill =
      basename(target) === basename(link) && basename(dirname(target)) === SKILLS_FOLDER;
    if (!isSameSkill) return undefined;
    // No other link on the way to it or on the way to the link
    const realRoot = realpathSync(root);
    if (realpathSync(dirname(link)) !== join(realRoot, dirname(folder))) return undefined;
    if (realpathSync(link) !== join(realRoot, path)) return undefined;
    if (!lstatSync(join(target, SKILL_FILE)).isFile()) return undefined;
    return path.replaceAll('\\', '/');
  } catch {
    return undefined;
  }
}

/** What decides which linked skill folders stay as they are. */
export interface LinkedSkillOptions {
  /** Final plan, which knows the target of each file */
  plan: OutputPlan;
  /** Configured skill folder of a target, by target */
  skillBaseDirs: ReadonlyMap<string, string>;
  outputRoot: string;
  /** Records of the last runs */
  manifest?: GeneratedManifest;
  /** Skill files which this run has read as sources */
  read: readonly string[];
  /** The files which the cleanup of this run would remove, as absolute paths */
  findRemovals: () => Promise<readonly string[]>;
}

/** The folders in which the plan has a skill of a target, for example `.claude/skills/x`. */
function plannedSkillFolders(
  outputs: ReadonlyMap<string, unknown>,
  { plan, skillBaseDirs }: LinkedSkillOptions
): string[] {
  const folders = plan.files
    .filter(({ path }) => outputs.has(path) && basename(path) === SKILL_FILE)
    .filter(
      ({ owner, path }) =>
        classifyOutputResource(owner, path, skillBaseDirs.get(owner)) === 'skills'
    )
    .map(({ path }) => dirname(path));
  // The main file of a target must be written, wherever its `output` puts it
  const main = plan.files.filter(({ role }) => role === 'primary').map(({ path }) => path);
  // A resource of a skill can have the name too
  return folders.filter(
    (folder) =>
      !folders.some((other) => folder.startsWith(`${other}/`)) &&
      !main.some((path) => path.startsWith(`${folder}/`))
  );
}

/** All skill folders on the disk which are links, also those which nothing writes any more. */
function linksOnDisk(root: string, options: LinkedSkillOptions): Map<string, string> {
  const parents = new Set([
    ...Object.values(TARGET_CAPABILITIES).flatMap(({ resources }) =>
      resources
        .filter(({ kind, path }) => kind === 'skills' && path.includes('/<name>'))
        .map(({ path }) => path.slice(0, path.indexOf('/<name>')))
    ),
    ...[...options.skillBaseDirs.values()].map((path) => path.replaceAll('\\', '/')),
    ...Object.keys(options.manifest?.files ?? {})
      .filter((path) => basename(path) === SKILL_FILE)
      .map((path) => dirname(dirname(path))),
  ]);
  const links = new Map<string, string>();
  for (const parent of parents) {
    for (const name of linkNames(resolve(root, parent))) {
      const folder = join(parent, name).replaceAll('\\', '/');
      const target = linkedSkillTarget(root, folder);
      if (target !== undefined) links.set(folder, target);
    }
  }
  return links;
}

function linkNames(directory: string): string[] {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isSymbolicLink())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/** Whether PromptScript wrote the skill in a folder, and the skill is no source of its own. */
async function isGeneratedSkill(
  folder: string,
  { manifest, outputRoot, read }: LinkedSkillOptions
): Promise<boolean> {
  const path = `${folder}/${SKILL_FILE}`;
  const file = join(realpathSync(outputRoot), path);
  if (read.some((source) => resolve(source) === file)) return false;
  const record = manifest?.files[path];
  if (record !== undefined) return record.origin !== 'file';
  // Nobody knows what is in a file which cannot be read
  const content = await readRegularFile(file);
  return content === undefined || hasPromptScriptMarker(content);
}

/**
 * Skill folders of the outputs which are links to the same skill in another folder, as the
 * `skills` installer makes them. The tool reads the skill there, so nothing is written.
 *
 * The skill must stay there: this run writes it, or it is a file of the user. Otherwise the
 * run stops, before it writes or removes anything.
 */
export async function findLinkedSkills(
  outputs: ReadonlyMap<string, unknown>,
  options: LinkedSkillOptions
): Promise<LinkedSkills> {
  const root = resolve(options.outputRoot);
  const linked = new Map<string, string>();
  const lost = new Map<string, string>();
  const isWritten = (folder: string): boolean => outputs.has(`${folder}/${SKILL_FILE}`);
  for (const folder of plannedSkillFolders(outputs, options)) {
    const target = linkedSkillTarget(root, folder);
    if (target === undefined) continue;
    const isKept = isWritten(target) || !(await isGeneratedSkill(target, options));
    (isKept ? linked : lost).set(folder, target);
  }
  const others = [...linksOnDisk(root, options)].filter(([, target]) => !isWritten(target));
  const removals = others.length > 0 ? await options.findRemovals() : [];
  for (const [folder, target] of others) {
    const start = resolve(root, target) + sep;
    if (removals.some((path) => path.startsWith(start))) lost.set(folder, target);
  }
  if (lost.size > 0) throw lostSkillsError(lost);
  return linked;
}

function lostSkillsError(lost: LinkedSkills): PSError {
  const list = [...lost]
    .map(([folder, target]) => `  - ${printable(folder)} -> ${printable(target)}`)
    .join('\n');
  return new PSError(
    'These links lead to a skill which PromptScript generated and which this run does not ' +
      `write:\n${list}\n\nNothing was written or removed. Delete the links and run prs compile ` +
      'again. It then writes a folder where a target needs the skill.',
    ErrorCode.INVALID_PATH
  );
}

/** The linked skill folder in which an output lies. */
function linkedFolderOf(outputPath: string, linked: LinkedSkills): string | undefined {
  return [...linked.keys()].find((folder) => outputPath.startsWith(`${folder}/`));
}

/** Whether an output lies in one of the linked skill folders. */
export function isInLinkedSkill(outputPath: string, linked: LinkedSkills): boolean {
  return linkedFolderOf(outputPath, linked) !== undefined;
}

/** Names of folders come from the project, and a terminal must not act on them. */
const printable = stripControlCharacters;

/** Say which skill folders stay as they are, one line for each pair of folders. */
export function describeLinkedSkills(linked: LinkedSkills): string[] {
  const groups = new Map<string, string[]>();
  for (const [folder, target] of linked) {
    const places =
      `Kept linked skills in ${printable(dirname(folder))}, ` +
      `the tool reads them from ${printable(dirname(target))}`;
    groups.set(places, [...(groups.get(places) ?? []), printable(basename(folder))]);
  }
  return [...groups].map(([places, names]) => `${places}: ${names.join(', ')}`);
}

/** What `compile` and `diff` say about linked skills with another content. */
export function describeChangedLinkedSkills(folders: readonly string[]): string {
  return (
    `These linked skills have another content than the project: ` +
    `${folders.map(printable).join(', ')}. ` +
    'Replace the link with a folder to let compile write it.'
  );
}

/**
 * Read a file only when it is a regular one. A pipe would wait for ever. Undefined for
 * everything which cannot be read.
 */
async function readRegularFile(path: string): Promise<string | undefined> {
  // Windows has neither of the two
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  try {
    const handle = await open(path, flags);
    try {
      return (await handle.stat()).isFile() ? await handle.readFile('utf-8') : undefined;
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

/** The content without what compile adds to a file. */
function plainText(content: string): string {
  return stripMarkers(withLf(content)).trim();
}

export interface LinkedSkillComparison {
  outputRoot: string;
  /** Files which this run writes, but has not written. Without them the disk counts. */
  planned?: ReadonlyMap<string, FormatterOutput>;
  /** Lays a text of the user out as compile does it with the planned one */
  format: (output: FormatterOutput, planned: string) => Promise<string>;
}

/**
 * The linked skills where a file is missing or has another content than the project, for
 * example because a `.prs` file extends the skill.
 *
 * @param leftOut - The planned files which are not written, because their folder is a link
 */
export async function findChangedLinkedSkills(
  leftOut: readonly FormatterOutput[],
  linked: LinkedSkills,
  comparison: LinkedSkillComparison
): Promise<string[]> {
  const resources = collectSkillResourcePaths(leftOut.map(({ path }) => path));
  const changed = new Set<string>();
  for (const output of leftOut) {
    const folder = linkedFolderOf(output.path, linked);
    if (folder === undefined || changed.has(folder)) continue;
    const isSame = await isSameInTarget(output, folder, linked.get(folder)!, {
      ...comparison,
      isResource: resources.has(output.path),
    });
    if (!isSame) changed.add(folder);
  }
  return [...changed];
}

async function isSameInTarget(
  output: FormatterOutput,
  folder: string,
  target: string,
  { outputRoot, planned, format, isResource }: LinkedSkillComparison & { isResource: boolean }
): Promise<boolean> {
  const path = target + output.path.slice(folder.length);
  // A resource has no marker, so a line which looks like one is a part of it
  const plain = isResource ? withLf : plainText;
  const desired = plain(output.content);
  const written = planned?.get(path);
  if (written) return plain(written.content) === desired;
  const root = resolve(outputRoot);
  // The link can lead to another place since the run has looked at it
  if (linkedSkillTarget(root, folder) !== target) return false;
  const file = join(realpathSync(root), path);
  if (!isRealPath(file)) return false;
  const content = await readRegularFile(file);
  if (content === undefined) return false;
  if (plain(content) === desired) return true;
  return !isResource && plain(await format({ ...output, content }, output.content)) === desired;
}

/** Whether no part of an absolute path is a link. */
function isRealPath(path: string): boolean {
  try {
    return realpathSync(path) === path;
  } catch {
    return false;
  }
}

/** Whether a folder above an output is a link, so the file belongs to another place. */
export function isBelowLink(outputRoot: string, path: string): boolean {
  let folder = dirname(path);
  while (folder !== '.' && folder !== dirname(folder)) {
    const stat = lstatSync(resolve(outputRoot, folder), { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) return true;
    folder = dirname(folder);
  }
  return false;
}

/** What is said of a file which an earlier run wrote, before its folder became a link. */
export function describeFileBelowLink(path: string): string {
  return (
    `Kept ${printable(path)}: a folder above it is a link now, so the file belongs to the ` +
    'place the link leads to, and PromptScript does not manage it any more.'
  );
}
