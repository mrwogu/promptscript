import { basename, dirname, resolve } from 'node:path';
import { collectSkillResources, parseSkillMd } from '@promptscript/resolver';
import type { CliServices } from '../services.js';
import type { PlannedFile } from '../utils/write-plan.js';
import { frontmatterSecretNotes } from './frontmatter-secrets.js';
import { copyOf, isSafeName, type FileList } from './foreign-project.js';
import { canReadSkill, readSource, UNREADABLE } from './source-files.js';

/** Gives the text of a SKILL.md with the fields that PromptScript reads, or nothing to leave it out. */
export type SkillRewrite = (file: string, text: string, notes: string[]) => string | undefined;

export interface SkillOptions {
  rewrite?: SkillRewrite;
  /** Rulesync has skills of others in `.curated`, and an own one with the same name wins */
  isCuratedLast?: boolean;
}

/** The folders with a SKILL.md. One inside of another skill is a part of that skill. */
export function skillFolders(all: string[], root: string): string[] {
  const files = all.filter((file) => file.startsWith(`${root}/`));
  const folders = files
    .filter((file) => file.endsWith('/SKILL.md'))
    .map((file) => dirname(file))
    .filter((folder) => folder !== root);
  const known = new Set(folders);
  return folders.filter((folder) => folderAbove(folder, known) === undefined);
}

/** The closest of the folders around a path. */
function folderAbove(path: string, folders: ReadonlySet<string>): string | undefined {
  let folder = dirname(path);
  while (folder !== '.' && !folders.has(folder)) folder = dirname(folder);
  return folder === '.' ? undefined : folder;
}

/** The files of each skill by its folder, and those which belong to none. */
function filesBySkill(
  files: string[],
  root: string
): { skills: Map<string, string[]>; loose: string[] } {
  const skills = new Map(skillFolders(files, root).map((folder) => [folder, [] as string[]]));
  const folders = new Set(skills.keys());
  const loose: string[] = [];
  for (const file of files) {
    const folder = folderAbove(file, folders);
    (folder === undefined ? loose : skills.get(folder)!).push(file);
  }
  return { skills, loose };
}

/** Names in lower case, each with its own form and the file which has it. */
export type TakenNames = Map<string, { name: string; file: string }>;

/** Why a name is taken. On many disks two names which differ only in case are one file. */
export function takenBy(name: string, taken: TakenNames): string | undefined {
  const other = taken.get(name.toLowerCase());
  if (other === undefined) return undefined;
  const how = other.name === name ? '' : ', apart from upper and lower case';
  return `${other.file} has the same name${how}`;
}

/** Copies of all skills below a folder. Groups of skills are flattened. */
export async function readSkillCopies(
  { files, links }: FileList,
  root: string,
  services: CliServices,
  notes: string[],
  { rewrite, isCuratedLast = false }: SkillOptions = {}
): Promise<PlannedFile[]> {
  const below = files.filter((file) => file.startsWith(`${root}/`));
  const taken: TakenNames = new Map([
    ['promptscript', { name: 'promptscript', file: 'the skill of PromptScript' }],
  ]);
  const copies: PlannedFile[] = [];
  const isCurated = (folder: string): boolean =>
    isCuratedLast && folder.startsWith(`${root}/.curated/`);
  const { skills, loose } = filesBySkill(below, root);
  const folders = [...skills.keys()];
  const ownFolders = folders.filter((it) => !isCurated(it));
  // An own skill replaces a curated one also when it is not copied, such as one which is off
  const replacing: TakenNames = new Map(
    ownFolders.map((file) => {
      const name = file.slice(root.length + 1);
      return [name.toLowerCase(), { name, file }];
    })
  );
  for (const folder of [...ownFolders, ...folders.filter(isCurated)]) {
    const name = basename(folder);
    const own = skills.get(folder)!;
    const replaced = isCurated(folder)
      ? takenBy(folder.slice(`${root}/.curated/`.length), replacing)
      : undefined;
    const problem = isSafeName(name)
      ? (replaced ?? takenBy(name, taken))
      : 'its name is no valid folder name';
    if (problem) {
      notes.push(`Skill ${folder} was left out: ${problem}.`);
      continue;
    }
    const copied = await copySkill(folder, { files: own, links }, services, notes, rewrite);
    if (copied.length === 0) continue;
    taken.set(name.toLowerCase(), { name, file: folder });
    copies.push(...copied);
  }
  if (loose.length > 0) {
    notes.push(`These files belong to no skill and were left out: ${loose.join(', ')}.`);
  }
  return copies;
}

async function copySkill(
  folder: string,
  { files, links }: FileList,
  services: CliServices,
  notes: string[],
  rewrite?: SkillRewrite
): Promise<PlannedFile[]> {
  const secret = files.filter(isSecretFile);
  if (secret.length > 0) {
    notes.push(`Files which can hold secrets were not copied: ${secret.join(', ')}.`);
  }
  const large = await largeFiles(files, services);
  if (large.length > 0) {
    notes.push(`Files over 100 MB were not copied: ${large.join(', ')}.`);
  }
  const kept = files.filter((file) => !isSecretFile(file) && !large.includes(file));
  const main = `${folder}/SKILL.md`;
  const rewritten = rewrite?.(main, await readSource(main, services), notes);
  if (rewrite && rewritten === undefined) return [];
  if (!canReadSkill(rewritten ?? (await readSource(main, services)))) {
    notes.push(`Skill ${folder} was left out: ${UNREADABLE}.`);
    return [];
  }
  const copies: PlannedFile[] = [];
  for (const file of kept) {
    const to = `.promptscript/skills/${basename(folder)}/${file.slice(folder.length + 1)}`;
    const copy = await copyOf(file, to, services);
    const isMain = file === main;
    if (isMain && rewritten !== undefined) copy.content = rewritten;
    if (isMain) notes.push(...frontmatterSecretNotes(file, copy.content.toString(), to));
    copies.push(copy);
  }
  // The compile reads this file also through a link, which can lead out of the project
  if (links.includes(`${folder}/.skillignore`)) {
    notes.push(
      `Skill ${folder}: .skillignore is a symbolic link and was not copied, so prs compile also ` +
        'writes the files which it names. Copy the real file next to the new SKILL.md.'
    );
  } else {
    await noteUnusedFiles(folder, kept, services, notes);
  }
  return copies;
}

const MAX_COPY_BYTES = 100 * 1024 * 1024;

async function largeFiles(files: string[], services: CliServices): Promise<string[]> {
  const large: string[] = [];
  for (const file of files) {
    const stat = await services.fs.lstat?.(file);
    if (stat && stat.size > MAX_COPY_BYTES) large.push(file);
  }
  return large;
}

const SECRET_FILES = [
  /^\.env(?:\.(?!example$|sample$|template$).*)?$/,
  /^\.(?:envrc|npmrc|netrc|pypirc|git-credentials)$/,
  /^credentials(?:\.json)?$/,
  /^id_(?:rsa|dsa|ecdsa|ed25519)$/,
  /\.(?:env|pem|key|p12|pfx)$/,
];

/** Files such as `.env` and private keys. Git may ignore them only in their old place. */
function isSecretFile(file: string): boolean {
  const name = basename(file).toLowerCase();
  return SECRET_FILES.some((pattern) => pattern.test(name));
}

/** The files beside a SKILL.md which a compile takes. */
async function compiledFiles(main: string, services: CliServices): Promise<Set<string>> {
  const text = await services.fs.readFile(main, 'utf-8');
  try {
    const { resources } = await collectSkillResources(
      resolve(services.cwd, main),
      parseSkillMd(text)
    );
    return new Set(resources.map(({ relativePath }) => relativePath.replaceAll('\\', '/')));
  } catch {
    // The compile names a SKILL.md which it cannot read
    return new Set();
  }
}

/** All files of a skill are copied, but `prs compile` has limits and says nothing about them. */
async function noteUnusedFiles(
  folder: string,
  files: string[],
  services: CliServices,
  notes: string[]
): Promise<void> {
  const main = `${folder}/SKILL.md`;
  const used = await compiledFiles(main, services);
  const unused = files.filter((file) => file !== main && !used.has(file.slice(folder.length + 1)));
  if (unused.length === 0) return;
  notes.push(
    `Skill ${folder}: these files were copied, but prs compile does not write them, because they ` +
      `are binary, larger than 1 MB, over the limit of a skill, or usually no part of one: ` +
      `${unused.join(', ')}.`
  );
}
