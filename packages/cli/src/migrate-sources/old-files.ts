import { posix, resolve } from 'node:path';
import { DEFAULT_OUTPUT_PATHS } from '@promptscript/core';
import type { CliServices } from '../services.js';
import { isBelowLink } from '../utils/linked-skills.js';
import type { ScopedRule } from '../utils/scoped-rules.js';
import { parseTargetEntries, type ParsedTarget } from '../utils/target-config.js';
import type { PlannedFile } from '../utils/write-plan.js';
import { isOwnFile, listFiles, plainPath, type ForeignProject } from './foreign-project.js';
import { readSource } from './source-files.js';

/** A file which the other tool has written for one rule or more. */
export interface OldFile {
  path: string;
  /** The target whose tool reads it */
  target: string;
  /** The only rule in it. Without one it has all of them */
  rule?: string;
}

interface RuleFolder {
  target: string;
  folder: string;
  extension: string;
}

function rulesIn(target: string, folder: string, extension = '.md'): RuleFolder {
  return { target, folder, extension };
}

/** Folders with a file for each rule, also those which older versions of the tools write. */
const RULE_FOLDERS: readonly RuleFolder[] = [
  rulesIn('amp', '.agents/memories'),
  rulesIn('antigravity', '.agent/rules'),
  rulesIn('antigravity', '.agents/rules'),
  rulesIn('augment', '.augment/rules'),
  rulesIn('claude', '.claude/memories'),
  rulesIn('claude', '.claude/rules'),
  rulesIn('cline', '.clinerules'),
  rulesIn('codebuddy', '.codebuddy/rules'),
  rulesIn('codex', '.codex/memories'),
  rulesIn('continue', '.continue/rules'),
  rulesIn('cursor', '.cursor/rules', '.mdc'),
  rulesIn('devin', '.devin/rules'),
  rulesIn('factory', '.factory/rules'),
  rulesIn('github', '.github/instructions', '.instructions.md'),
  rulesIn('grok', '.grok/rules'),
  rulesIn('kilo', '.kilo/rules'),
  rulesIn('kilo', '.kilocode/rules'),
  rulesIn('kiro', '.kiro/steering'),
  rulesIn('opencode', '.opencode/memories'),
  rulesIn('qoder', '.qoder/rules'),
  rulesIn('qwen-code', '.qwen/rules'),
  rulesIn('roo', '.roo/rules'),
  rulesIn('trae', '.trae/rules'),
  rulesIn('windsurf', '.windsurf/rules'),
];

/**
 * These files are only named, so a folder which cannot be read must not stop the command. What is
 * behind a link belongs to another place, so nobody looks there.
 */
async function unlessLinked(
  folder: string,
  look: () => Promise<OldFile[]>,
  services: CliServices
): Promise<OldFile[]> {
  try {
    return isBelowLink(services.cwd, `${folder}/file`) ? [] : await look();
  } catch {
    return [];
  }
}

/** The files with the name of a rule in the folders of the tools. */
export async function copiesOfRules(
  rules: readonly { file: string; name: string }[],
  isWriter: (target: string) => boolean,
  services: CliServices
): Promise<OldFile[]> {
  const found: OldFile[] = [];
  for (const { target, folder, extension } of RULE_FOLDERS) {
    if (!isWriter(target)) continue;
    for (const { file, name } of rules) {
      const path = `${folder}/${name}${extension}`;
      const look = async (): Promise<OldFile[]> =>
        (await isOwnFile(path, services)) ? [{ path, target, rule: file }] : [];
      found.push(...(await unlessLinked(posix.dirname(path), look, services)));
    }
  }
  return found;
}

/** The files in the folders of the tools whose text shows that the other tool wrote them. */
export async function filesWithMarker(
  hasMarker: (content: string) => boolean,
  services: CliServices
): Promise<OldFile[]> {
  const found: OldFile[] = [];
  for (const ruleFolder of RULE_FOLDERS) {
    const look = (): Promise<OldFile[]> => markedFiles(ruleFolder, hasMarker, services);
    found.push(...(await unlessLinked(ruleFolder.folder, look, services)));
  }
  return found;
}

async function markedFiles(
  { target, folder, extension }: RuleFolder,
  hasMarker: (content: string) => boolean,
  services: CliServices
): Promise<OldFile[]> {
  if (!(await isFolder(folder, services))) return [];
  const found: OldFile[] = [];
  const { files } = await listFiles(folder, services);
  for (const path of files.filter((file) => file.endsWith(extension))) {
    const content = await readSource(path, services).catch(() => '');
    if (hasMarker(content)) found.push({ path, target });
  }
  return found;
}

async function isFolder(path: string, services: CliServices): Promise<boolean> {
  if (!services.fs.existsSync(path)) return false;
  return (await services.fs.lstat?.(path))?.isDirectory() === true;
}

/** The imported rules, without the scoped ones. Their text goes to the main file of each target. */
export function rulesInMainFile(
  files: readonly string[],
  scoped: readonly ScopedRule[],
  cwd: string
): string[] {
  const others = new Set(scoped.map(({ file }) => resolve(cwd, file)));
  return files.filter((file) => !others.has(resolve(cwd, file)));
}

/** Name the files of the other tool whose text a target has in its main file too. */
export function oldFileSteps(
  { toolName, oldFiles, targets: settings }: ForeignProject,
  targets: readonly ParsedTarget[],
  rules: readonly string[]
): string[] {
  if (rules.length === 0) return [];
  const names = new Set(targets.map(({ name }) => name));
  // A compile replaces these
  const outputs = new Set([...targets, ...parseTargetEntries(settings)].map(outputOf));
  const isTwice = ({ path, target, rule }: OldFile): boolean =>
    names.has(target) && !outputs.has(path) && (rule === undefined || rules.includes(rule));
  const paths = [...new Set(oldFiles.filter(isTwice).map(({ path }) => path))];
  if (paths.length === 0) return [];
  return [
    `These files of ${toolName} stay next to the new ones: ${paths.join(', ')}. ` +
      'Their text is there twice until you delete them.',
  ];
}

function outputOf({ name, config }: ParsedTarget): string | undefined {
  const output = config?.output ?? DEFAULT_OUTPUT_PATHS[name];
  return output === undefined ? undefined : plainPath(output);
}

/** Hook scripts have a message of their own. */
const SCRIPTS_DIR = '.promptscript/scripts/';

/** Name the new files with a text which speaks of the folder of the other tool. */
export function folderMentions(
  { folder }: ForeignProject,
  writes: readonly PlannedFile[]
): string[] {
  const paths = writes
    .filter(({ path, content }) => !path.startsWith(SCRIPTS_DIR) && content.includes(`${folder}/`))
    .map(({ path }) => path);
  if (paths.length === 0) return [];
  return [
    `The text of these files points into ${folder}/, so look at them before you delete the ` +
      `folder: ${paths.join(', ')}.`,
  ];
}
