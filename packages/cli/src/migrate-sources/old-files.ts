import { posix, resolve } from 'node:path';
import { DEFAULT_OUTPUT_PATHS } from '@promptscript/core';
import type { CliServices } from '../services.js';
import { isBelowLink } from '../utils/linked-skills.js';
import type { ScopedRule } from '../utils/scoped-rules.js';
import { parseTargetEntries, type ParsedTarget } from '../utils/target-config.js';
import type { PlannedFile } from '../utils/write-plan.js';
import { listFiles, plainPath, type ForeignProject } from './foreign-project.js';
import { parseFrontmatter, plainText } from './frontmatter.js';
import { readSource } from './source-files.js';

/** A file which the other tool has written for one rule or more. */
export interface OldFile {
  path: string;
  /** The target whose tool reads it */
  target: string;
  /** The rules whose text it has, or none when it also has another text */
  rules: readonly string[];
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

interface MarkdownParts {
  /** The lines between the fences, also when they are no valid YAML */
  header: string[];
  body: string;
}

function partsOf(content: string): MarkdownParts {
  const lines = plainText(content).split('\n');
  const isFence = (line: string): boolean => line.trimEnd() === '---';
  const end = isFence(lines[0]!) ? lines.findIndex((line, i) => i > 0 && isFence(line)) : -1;
  return { header: lines.slice(1, Math.max(end, 1)), body: lines.slice(end + 1).join('\n') };
}

/** The text without spaces at the end of a line and without empty lines around it. */
function sameLines(text: string): string {
  const lines = plainText(text).split('\n');
  return lines
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/^\n+/, '')
    .trimEnd();
}

function plainDescription(value: unknown): string {
  return typeof value === 'string' ? value.replaceAll(/\s+/g, ' ').trim() : '';
}

/** Fields of a header in which the tools say when a rule is loaded */
const LOAD_FIELD =
  /^(?:alwaysApply|applyTo|enabled|fileMatchPattern|globs|inclusion|paths|trigger|type):(.*)$/;

/**
 * Whether the other tool can have written a header: the fields for the loading, and the description
 * of the rule. Another field, a comment or a sentence can be from the user.
 */
function isGeneratedHeader(lines: readonly string[], description: unknown): boolean {
  if (lines.some((line) => /(?:^|\s)#/.test(line))) return false;
  const ofDescription: string[] = [];
  let isInDescription = false;
  for (const line of lines) {
    const isNested = /^(?:\s|- |$)/.test(line);
    if (!isNested) isInDescription = line.startsWith('description:');
    if (isInDescription) {
      ofDescription.push(line);
      continue;
    }
    const value = isNested ? line.replace(/^\s*- /, '') : LOAD_FIELD.exec(line)?.[1];
    // A list of globs has spaces only after a comma
    if (value === undefined || /\s/.test(value.trim().replaceAll(/,\s+/g, ','))) return false;
  }
  if (ofDescription.length === 0) return true;
  const fields = parseFrontmatter(`---\n${ofDescription.join('\n')}\n---\n`)?.fields;
  // No value at all is `null`, and a list or a number is from the user
  const own = fields ? (fields['description'] ?? '') : undefined;
  return typeof own === 'string' && plainDescription(own) === plainDescription(description);
}

export interface CopiedRule {
  file: string;
  name: string;
  body: string;
  /** What the header of the rule has, in any form */
  description: unknown;
}

/** The files with the name and the text of a rule in the folders of the tools. */
export async function copiesOfRules(
  rules: readonly CopiedRule[],
  isWriter: (target: string) => boolean,
  services: CliServices
): Promise<OldFile[]> {
  const found: OldFile[] = [];
  for (const { target, folder, extension } of RULE_FOLDERS) {
    if (!isWriter(target)) continue;
    for (const { file, name, body, description } of rules) {
      const path = `${folder}/${name}${extension}`;
      const look = async (): Promise<OldFile[]> => {
        if (!services.fs.existsSync(path)) return [];
        const old = partsOf(await readSource(path, services));
        const isCopy =
          sameLines(old.body) === sameLines(body) && isGeneratedHeader(old.header, description);
        return isCopy ? [{ path, target, rules: [file] }] : [];
      };
      found.push(...(await unlessLinked(posix.dirname(path), look, services)));
    }
  }
  return found;
}

/** The start of each part of a file of Ruler, with the path of its source */
const SOURCE = /<!-- Source: ([^<>\n]*) -->/;

/** The rules whose text a file of Ruler has, or none when one part has another text. */
async function rulesInFile(
  content: string,
  rules: readonly string[],
  services: CliServices
): Promise<string[]> {
  const { header, body } = partsOf(content);
  // Ruler takes no description from a rule
  if (!isGeneratedHeader(header, undefined)) return [];
  const [before, ...parts] = body.split(SOURCE);
  if (before!.replace('<!-- Generated by Ruler -->', '').trim() !== '') return [];
  const found: string[] = [];
  for (let index = 0; index < parts.length; index += 2) {
    const source = parts[index]!.replaceAll('\\', '/');
    if (!rules.includes(source)) return [];
    const rule = await readSource(source, services);
    const text = sameLines(parts[index + 1]!);
    if (text !== sameLines(partsOf(rule).body) && text !== sameLines(rule)) return [];
    found.push(source);
  }
  return found;
}

/** The files in the folders of the tools whose text shows that the other tool wrote them. */
export async function filesWithMarker(
  hasMarker: (content: string) => boolean,
  rules: readonly string[],
  services: CliServices
): Promise<OldFile[]> {
  const found: OldFile[] = [];
  for (const ruleFolder of RULE_FOLDERS) {
    const look = (): Promise<OldFile[]> => markedFiles(ruleFolder, hasMarker, rules, services);
    found.push(...(await unlessLinked(ruleFolder.folder, look, services)));
  }
  return found;
}

async function markedFiles(
  { target, folder, extension }: RuleFolder,
  hasMarker: (content: string) => boolean,
  rules: readonly string[],
  services: CliServices
): Promise<OldFile[]> {
  if (!(await isFolder(folder, services))) return [];
  const found: OldFile[] = [];
  const { files } = await listFiles(folder, services);
  for (const path of files.filter((file) => file.endsWith(extension))) {
    const content = await readSource(path, services).catch(() => '');
    if (!hasMarker(content)) continue;
    const inFile = await rulesInFile(content, rules, services).catch(() => []);
    found.push({ path, target, rules: inFile });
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

/** Add steps for the files of the other tool whose text a target has in its main file too, or not. */
export function addOldFileSteps(
  { toolName, oldFiles, steps }: ForeignProject,
  targets: readonly ParsedTarget[],
  rules: readonly string[]
): void {
  if (rules.length === 0) return;
  const names = new Set(targets.map(({ name }) => name));
  // A compile replaces these
  const outputs = new Set(targets.map(outputOf));
  const stay = oldFiles.filter(({ path, target }) => names.has(target) && !outputs.has(path));
  const imported = new Set(rules);
  const pathsOf = (isWanted: (file: OldFile) => boolean): string =>
    [...new Set(stay.filter(isWanted).map(({ path }) => path))].join(', ');
  const copies = pathsOf(
    (file) => file.rules.length > 0 && file.rules.every((rule) => imported.has(rule))
  );
  const others = pathsOf((file) => file.rules.length === 0);
  if (copies !== '') {
    steps.afterCompile.push(
      `These files of ${toolName} stay next to the new ones: ${copies}. ` +
        'Their text is there twice until you delete them.'
    );
  }
  if (others !== '') {
    steps.ownText.push(
      `These files of ${toolName} have another text than your rules: ${others}. Look at them, and ` +
        'import your own text before you delete them.'
    );
  }
}

/** Whether the other tool has left files in which the user can have written own text. */
export function hasOldFiles(
  project: ForeignProject | undefined,
  outputs: readonly unknown[] = [],
  services: CliServices
): boolean {
  if (!project) return false;
  // Only its config knows an output in a place of its own
  const isThere = ({ config }: ParsedTarget): boolean =>
    config?.output !== undefined && services.fs.existsSync(config.output);
  return (
    outputs.length + project.oldFiles.length > 0 ||
    parseTargetEntries(project.targets).some(isThere)
  );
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
