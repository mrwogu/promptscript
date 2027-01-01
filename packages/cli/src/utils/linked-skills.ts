import type { FormatterOutput } from '@promptscript/compiler';
import { REFERENCE_PROVENANCE_TARGETS, referenceProvenance } from '@promptscript/formatters';
import {
  classifyOutputResource,
  collectSkillResourcePaths,
  ErrorCode,
  PSError,
  TARGET_CAPABILITIES,
  type OutputPlan,
} from '@promptscript/core';
import { constants, existsSync, lstatSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { stripControlCharacters } from '../commands/release/git.js';
import type { GeneratedManifest, StaleManifestFiles } from './generated-manifest.js';
import { withLf } from './markers.js';
import { isMarkedSkillFile, isPromptScriptOwnedOutput } from './output-ownership.js';

/** Name of the folder in which a tool has its skills. */
const SKILLS_FOLDER = 'skills';
const SKILL_FILE = 'SKILL.md';

/** Skill folders which are links, with the folder each one leads to. */
export type LinkedSkills = ReadonlyMap<string, string>;

/** The path as the disk has it. The other form of this function keeps the given letter case. */
function realPath(path: string): string {
  return realpathSync.native(path);
}

/**
 * Where a skill folder leads, when it is one link to the folder of the same skill in the same
 * root. Undefined for everything else: a real folder, a link out of the root, a link to
 * another link, a target which is no skill, or a name in another letter case than on the disk.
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
    const realRoot = realPath(root);
    if (realPath(dirname(link)) !== join(realRoot, dirname(folder))) return undefined;
    if (realPath(link) !== join(realRoot, path)) return undefined;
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
  /** Folders into which all builds write. Each has records of its own. */
  outputFolders: readonly string[];
  /** The build or the target which the run was started for */
  selected: { build?: string; target?: string };
  /** Names of the targets of this run */
  targets: readonly string[];
  /** Records of the last runs */
  manifest?: GeneratedManifest;
  /** Skill files which this run has read as sources */
  read: readonly string[];
  /** The files which the cleanup of this run would remove, as absolute paths */
  findRemovals: () => Promise<readonly string[]>;
}

/**
 * Whether a folder belongs to another build, which has its own records of it. Of two folders
 * around it the inner one counts.
 */
function isOfAnotherBuild(
  folder: string,
  { outputRoot, outputFolders }: LinkedSkillOptions
): boolean {
  const own = realPath(outputRoot);
  const path = join(own, folder);
  return outputFolders.some((other) => {
    const root = existsSync(other) ? realPath(other) : resolve(other);
    return root.startsWith(own + sep) && path.startsWith(root + sep);
  });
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
      if (target !== undefined && !isOfAnotherBuild(target, options)) links.set(folder, target);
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

/** Whether a path of a source leads to a file, whose path is the one on the disk. */
function isSamePath(source: string, file: string): boolean {
  return existsSync(source) && realPath(source) === file;
}

/** Whether PromptScript wrote the skill in a folder, and the skill is no source of its own. */
async function isGeneratedSkill(
  folder: string,
  { manifest, outputRoot, read }: LinkedSkillOptions
): Promise<boolean> {
  const path = `${folder}/${SKILL_FILE}`;
  const file = join(realPath(outputRoot), path);
  if (read.some((source) => isSamePath(source, file))) return false;
  const record = manifest?.files[path];
  if (record !== undefined) return record.origin !== 'file';
  // Nobody knows what is in a file which cannot be read
  const content = await readRegularFile(file);
  return content === undefined || isMarkedSkillFile(content);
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
    if (target === undefined || isOfAnotherBuild(target, options)) continue;
    const isKept = isWritten(target) || !(await isGeneratedSkill(target, options));
    (isKept ? linked : lost).set(folder, target);
  }
  const others = [...linksOnDisk(root, options)].filter(([, target]) => !isWritten(target));
  const removals = others.length > 0 ? await options.findRemovals() : [];
  for (const [folder, target] of others) {
    const start = resolve(root, target) + sep;
    if (removals.some((path) => path.startsWith(start))) lost.set(folder, target);
  }
  if (lost.size > 0) throw lostSkillsError(lost, options);
  return linked;
}

function lostSkillsError(
  lost: LinkedSkills,
  { selected: { build, target }, targets }: LinkedSkillOptions
): PSError {
  const list = [...lost]
    .map(([folder, place]) => `  - ${printable(folder)} -> ${printable(place)}`)
    .join('\n');
  const names = targets.join(', ');
  const advice = [
    ...(target === undefined
      ? []
      : [
          `This run writes only ${names}. To keep the links, run prs compile without --target, or ` +
            'with the target which writes the skill.',
        ]),
    ...(build === undefined
      ? []
      : [
          `The build "${build}" writes only ${names}. To keep the links, add the target which ` +
            'writes the skill to this build.',
        ]),
  ];
  return new PSError(
    'These links lead to a skill which PromptScript generated and which this run does not ' +
      `write:\n${list}\n\n${build === undefined ? 'Nothing was written or removed.' : 'This build wrote and removed nothing.'}` +
      ` ${[...advice, advice.length > 0 ? 'Or delete' : 'Delete'].join(' ')} the ` +
      'links and run prs compile again. It then writes a folder where a target needs the skill.',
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

/** Whether a path lies in a folder to which one of the links leads. */
export function isInLinkTarget(path: string, linked?: LinkedSkills): boolean {
  return [...(linked?.values() ?? [])].some((folder) => path.startsWith(`${folder}/`));
}

/**
 * Whether a file has the marker of PromptScript. Where a link leads, only the SKILL.md can have
 * one, as a whole and in its place: the folder can hold a skill of the user.
 */
export function isMarkedOutput(path: string, content: string, linked?: LinkedSkills): boolean {
  if (!isInLinkTarget(path, linked)) return isPromptScriptOwnedOutput(path, content);
  return basename(path) === SKILL_FILE && isMarkedSkillFile(content);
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

const STAMP = /^(?:static|\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)$/;
const YAML_START = '# promptscript-generated: ';
const HTML_START = '<!-- PromptScript ';
const HTML_END = ' - do not edit -->';
/** The target which compile names for the skills which it adds itself */
const INJECTED_TARGET = 'promptscript';

/** Whether a line is the marker which compile writes for this source, and nothing more. */
function isMarker(line: string | undefined, source: string, start: string, end = ''): boolean {
  if (!line?.startsWith(start) || !line.endsWith(end)) return false;
  const fields = line.slice(start.length, line.length - end.length);
  const [stamp = '', target = '', ...more] = fields.split(` | source: ${source} | target: `);
  return (
    more.length === 0 &&
    STAMP.test(stamp) &&
    (target === INJECTED_TARGET || Object.hasOwn(TARGET_CAPABILITIES, target))
  );
}

/**
 * Take the configured header out of a text without a frontmatter. Compile writes it below the
 * comment marker, so it stands at the start of the body once the marker is out.
 */
function takeOutHeader(lines: string[], header: string | undefined): void {
  const text = header?.trim();
  if (!text) return;
  const own = [...withLf(text).split('\n'), ''];
  const startsAt = (at: number): boolean =>
    own.every((line, index) => (lines[at + index] ?? '') === line);
  // The header can look like a title, so the start of the text is read first
  const at = !startsAt(0) && lines[0]?.startsWith('# ') && lines[1] === '' ? 2 : 0;
  if (startsAt(at)) lines.splice(at, own.length);
}

/**
 * The text of a skill file without its marker. Compile writes it as the first line of a
 * frontmatter. Without one it writes a comment at the top, or below the title, with an empty line,
 * and a configured header below it.
 */
function withoutMarker(
  content: string,
  source: string | undefined,
  header: string | undefined
): string {
  const lines = withLf(content)
    .replace(/^\uFEFF/, '')
    .split('\n');
  if (source !== undefined) {
    const isComment = (line: string | undefined): boolean =>
      isMarker(line, source, HTML_START, HTML_END);
    // A text without a comment marker is the user's own, so its start stays as it is
    if (lines[0] === '---') {
      if (isMarker(lines[1], source, YAML_START)) lines.splice(1, 1);
    } else if (isComment(lines[0]) && lines[1] === '') {
      lines.splice(0, 2);
      takeOutHeader(lines, header);
    } else if (lines[0]?.startsWith('# ') && lines[1] === '' && isComment(lines[2])) {
      lines.splice(1, 2);
      takeOutHeader(lines, header);
    }
  }
  return lines.join('\n').trimEnd();
}

/**
 * A text without a frontmatter with the one which compile makes for it, where the name of the
 * skill stands for both fields.
 */
function withMadeFrontmatter(text: string, desired: string, skill: string): string {
  if (text.startsWith('---\n')) return text;
  const head = /^---\nname: ("?)(.+)\1\ndescription: ("?)(.+)\3\n---\n\n/.exec(desired);
  return head?.[2] === skill && head[4] === skill ? head[0] + text.trimStart() : text;
}

/** The forms in which the target of a link can have a planned resource. */
function resourceForms({ path, content, target }: FormatterOutput, place: string): string[] {
  const text = withLf(content);
  const isReference = (file: string): boolean => file.includes('/references/');
  const line = (file: string): string => `${referenceProvenance(file)}\n\n`;
  const hasLine =
    REFERENCE_PROVENANCE_TARGETS.includes(target ?? '') &&
    isReference(path) &&
    text.startsWith(line(path));
  const body = hasLine ? text.slice(line(path).length) : text;
  return isReference(place) ? [body, line(place) + body] : [body];
}

/** Prettier runs with this character in place of some others, so a text with it can change. */
const PLACEHOLDER = '\uE000';

export interface LinkedSkillComparison {
  outputRoot: string;
  /** SKILL.md files of the user which have another text, and which the user knows about */
  named?: readonly string[];
  /** Files which this run writes, but has not written. Without them the disk counts. */
  planned?: ReadonlyMap<string, FormatterOutput>;
  /** The configured output header */
  header?: string;
  /**
   * Lays a text of the user out as compile does it with the planned one. A text which has its
   * header gets no second one.
   */
  format: (output: FormatterOutput, planned: string, hasHeader: boolean) => Promise<string>;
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
  {
    outputRoot,
    named,
    planned,
    format,
    header,
    isResource,
  }: LinkedSkillComparison & { isResource: boolean }
): Promise<boolean> {
  const path = target + output.path.slice(folder.length);
  if (named?.includes(path)) return true;
  const { source } = output;
  const desired = withoutMarker(output.content, source, header);
  const isSame = (content: string): boolean =>
    isResource
      ? resourceForms(output, path).includes(withLf(content))
      : withoutMarker(content, source, header) === desired;
  const content =
    planned?.get(path)?.content ?? (await readInTarget(resolve(outputRoot), folder, target, path));
  if (content === undefined) return false;
  if (isSame(content)) return true;
  if (isResource || content.includes(PLACEHOLDER)) return false;
  // A text with a marker has its header, and the layout can change that too
  const bare = withoutMarker(content, source, undefined);
  const text = withMadeFrontmatter(bare, desired, basename(folder));
  const isMarked = bare !== withoutMarker(content, undefined, undefined);
  const laidOut = await format({ ...output, content: text }, output.content, isMarked);
  if (!isMarked) return isSame(laidOut);
  const lines = withoutMarker(laidOut, source, undefined).split('\n');
  takeOutHeader(lines, header);
  return lines.join('\n').trimEnd() === desired;
}

/** The text of a file in the folder to which a link leads, if that is still the same one. */
async function readInTarget(
  root: string,
  folder: string,
  target: string,
  path: string
): Promise<string | undefined> {
  // The link can lead to another place since the run has looked at it
  if (linkedSkillTarget(root, folder) !== target) return undefined;
  const file = join(realPath(root), path);
  return isRealPath(file) ? readRegularFile(file) : undefined;
}

/** Whether no part of an absolute path is a link. */
function isRealPath(path: string): boolean {
  try {
    return realPath(path) === path;
  } catch {
    return false;
  }
}

function isLink(path: string): boolean {
  try {
    return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true;
  } catch (error) {
    // A folder above is a file now, so nothing is there
    if ((error as NodeJS.ErrnoException).code === 'ENOTDIR') return false;
    throw error;
  }
}

/** Whether a folder above an output is a link, so the file belongs to another place. */
export function isBelowLink(outputRoot: string, path: string): boolean {
  let folder = dirname(path);
  while (folder !== '.' && folder !== dirname(folder)) {
    if (isLink(resolve(outputRoot, folder))) return true;
    folder = dirname(folder);
  }
  return false;
}

/** Stale records that now refer to files in a different directory through a link. */
export function staleFilesBelowLinks(stale: StaleManifestFiles, outputRoot: string): string[] {
  const paths = new Set([
    ...stale.edited,
    ...stale.unchanged,
    ...(stale.ambiguous?.files ?? []),
    ...(stale.orphaned ?? []).map((folder) => `${folder}/SKILL.md`),
  ]);
  return [...paths].filter((path) => isBelowLink(outputRoot, path));
}

/** The stale records which this output directory still owns. */
export function withoutFilesBelowLinks(
  stale: StaleManifestFiles,
  outputRoot: string
): StaleManifestFiles {
  const own = (paths: readonly string[] = []): string[] =>
    paths.filter((path) => !isBelowLink(outputRoot, path));
  // Look below the folder, as the folder itself can be the link.
  const ownFolders = (folders: readonly string[] = []): string[] =>
    folders.filter((folder) => !isBelowLink(outputRoot, `${folder}SKILL.md`));
  const folders = ownFolders(stale.ambiguous?.folders);
  return {
    unchanged: own(stale.unchanged),
    edited: own(stale.edited),
    skillFolders: ownFolders(stale.skillFolders),
    goneSkillFiles: own(stale.goneSkillFiles),
    changed: own(stale.changed),
    orphaned: (stale.orphaned ?? []).filter(
      (folder) => !isBelowLink(outputRoot, `${folder}/SKILL.md`)
    ),
    ...(folders.length > 0 ? { ambiguous: { folders, files: own(stale.ambiguous?.files) } } : {}),
  };
}

/** What is said of a file which an earlier run wrote, before its folder became a link. */
export function describeFileBelowLink(path: string): string {
  return (
    `Kept ${printable(path)}: a folder above it is a link now, so the file belongs to the ` +
    'place the link leads to, and PromptScript does not manage it any more.'
  );
}
