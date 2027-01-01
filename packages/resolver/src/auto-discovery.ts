import { readdir, access, lstat } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { dedentText, noopLogger, ResolveError } from '@promptscript/core';
import type { Logger, Program, Block, TextContent, Value } from '@promptscript/core';
import {
  commandValueFromFile,
  parseMarkdownFrontmatter,
  parseSkillMd,
  placeImportedSkills,
  placeMarkdownValues,
  recordFileValues,
  rememberMarkdownSource,
  rememberSkillSource,
} from './skills.js';
import { skillFileWarnings } from './skill-file-warnings.js';
import type { MarkdownFrontmatter } from './skills.js';
import { agentPropsFromFrontmatter } from './markdown-frontmatter.js';
import { collectSkillResources, toSkillResourceValues } from './skill-resources.js';
import { fileLoc, makeBlock, makeObjectContent, makeTextContent } from './ast-factory.js';
import { hasGitSegment, LinkRefusedError, mayLookAt } from './repository-files.js';
import { EditorLimitError, readSourceText } from './editor-limits.js';

/** Context file names to look for when synthesizing a @context block. */
const CONTEXT_FILES = ['CLAUDE.md', '.clinerules', '.cursorrules'] as const;

/** Tells whether a file may be read. */
type MayRead = (path: string) => boolean | Promise<boolean>;

/**
 * Check if a file exists and is accessible.
 */
async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a file exists, or is a link which an editor does not follow to find out. Ask `mayRead`
 * before the read, which refuses such a link.
 */
async function mayExist(path: string, root: string): Promise<boolean> {
  return !mayLookAt(path, root) || (await fileExists(path));
}

function addParsedSkillMetadata(
  skillProps: Record<string, Value>,
  parsed: ReturnType<typeof parseSkillMd>,
  file: string
): void {
  if (parsed.params !== undefined) skillProps['params'] = parsed.params as unknown as Value;
  if (parsed.inputs !== undefined) skillProps['inputs'] = parsed.inputs as unknown as Value;
  if (parsed.outputs !== undefined) skillProps['outputs'] = parsed.outputs as unknown as Value;
  if (parsed.references !== undefined) {
    skillProps['references'] = parsed.references as unknown as Value;
  }
  if (parsed.scripts !== undefined) skillProps['scripts'] = parsed.scripts as unknown as Value;
  if (parsed.license !== undefined) skillProps['license'] = parsed.license;
  if (parsed.compatibility !== undefined) skillProps['compatibility'] = parsed.compatibility;
  if (parsed.metadata !== undefined) {
    skillProps['metadata'] = parsed.metadata as unknown as Value;
  }
  if (parsed.allowedTools !== undefined) {
    skillProps['allowedTools'] = parsed.allowedTools as unknown as Value;
  }
  if (parsed.onlyFor !== undefined) skillProps['onlyFor'] = parsed.onlyFor;
  if (parsed.rawFrontmatter !== undefined) {
    skillProps['__rawFrontmatter'] = parsed.rawFrontmatter;
  }
  recordFileValues(skillProps, file);
}

/**
 * Build the skill properties for a discovered SKILL.md, including every
 * resource file that travels with the skill directory.
 *
 * Resource errors from `references:` / `scripts:` frontmatter entries are
 * thrown, matching how a locally resolved skill reports them.
 */
async function buildDiscoveredSkill(
  skillMdPath: string,
  logger: Logger | undefined,
  mayRead: MayRead,
  root: string
): Promise<{ name?: string; props: Record<string, Value> }> {
  if (!(await mayRead(skillMdPath))) {
    throw new LinkRefusedError(skillMdPath);
  }
  const raw = await readSourceText(skillMdPath);
  const parsed = parseSkillMd(raw, skillMdPath, skillFileWarnings(logger ?? noopLogger));

  const skillProps: Record<string, Value> = {};
  if (parsed.description) {
    skillProps['description'] = parsed.description;
  }
  if (parsed.content) {
    skillProps['content'] = makeTextContent(parsed.content, skillMdPath, raw);
  }
  addParsedSkillMetadata(skillProps, parsed, skillMdPath);
  rememberSkillSource(skillProps, parsed, skillMdPath);
  skillProps['__baseSource'] = skillMdPath;

  const collected = await collectSkillResources(skillMdPath, parsed, logger, [root]);
  if (collected.errors.length > 0) {
    throw collected.errors[0];
  }
  if (collected.resources.length > 0) {
    skillProps['resources'] = toSkillResourceValues(collected.resources);
  }

  return { ...(parsed.name ? { name: parsed.name } : {}), props: skillProps };
}

/** The SKILL.md of a skill folder, or its `<folder name>.md`. */
async function findSkillFile(
  folder: string,
  name: string,
  root: string
): Promise<string | undefined> {
  for (const fileName of ['SKILL.md', `${name}.md`]) {
    const path = resolve(folder, fileName);
    if (await mayExist(path, root)) return path;
  }
  return undefined;
}

/**
 * Discover SKILL.md files in subdirectories of the given path.
 * Returns an ObjectContent mapping skill-name -> skill properties.
 */
async function discoverSkills(
  dir: string,
  logger: Logger | undefined,
  mayRead: MayRead,
  root: string
): Promise<Record<string, Value> | null> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  const properties: Record<string, Value> = {};

  for (const entry of entries) {
    if (!entry.isDirectory() || hasGitSegment(entry.name)) continue;

    const skillMdPath = await findSkillFile(resolve(dir, entry.name), entry.name, root);
    if (!skillMdPath) continue;

    try {
      properties[entry.name] = (
        await buildDiscoveredSkill(skillMdPath, logger, mayRead, root)
      ).props;
    } catch (error: unknown) {
      if (error instanceof ResolveError) {
        throw error;
      }
      // Skip unreadable skill files
    }
  }

  return Object.keys(properties).length > 0 ? properties : null;
}

/**
 * Check if the directory itself contains a root-level SKILL.md and, if so,
 * parse it and return a single skill entry keyed by the skill's frontmatter
 * `name` field (falling back to the directory basename).
 */
async function discoverRootSkill(
  dir: string,
  logger: Logger | undefined,
  mayRead: MayRead
): Promise<Record<string, Value> | null> {
  const skillMdPath = resolve(dir, 'SKILL.md');
  if (!(await mayExist(skillMdPath, dir))) return null;

  try {
    const skill = await buildDiscoveredSkill(skillMdPath, logger, mayRead, dir);
    return { [skill.name || basename(dir)]: skill.props };
  } catch (error: unknown) {
    if (error instanceof ResolveError) {
      throw error;
    }
    return null;
  }
}

interface MarkdownFile {
  name: string;
  path: string;
  raw: string;
  parsed: MarkdownFrontmatter;
}

/**
 * Read the .md files of a directory that have frontmatter. Symlinks and
 * unreadable files are skipped. Frontmatter that can not be read throws.
 */
async function readMarkdownFiles(dir: string, logger?: Logger): Promise<MarkdownFile[] | null> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  const markdownEntries = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.md'));
  const contents = await Promise.all(
    markdownEntries.map((entry) => readPlainFile(resolve(dir, entry.name)))
  );

  const files: MarkdownFile[] = [];
  markdownEntries.forEach((entry, index) => {
    const raw = contents[index];
    if (raw === undefined) return;
    const fullPath = resolve(dir, entry.name);
    const parsed = parseMarkdownFrontmatter(raw, fullPath, logger);
    if (parsed) files.push({ name: entry.name.replace(/\.md$/, ''), path: fullPath, raw, parsed });
  });
  return files;
}

/** Read a file that is not a symlink, or undefined when it can not be read. */
async function readPlainFile(path: string): Promise<string | undefined> {
  try {
    if ((await lstat(path)).isSymbolicLink()) return undefined;
    return await readSourceText(path);
  } catch (error) {
    if (error instanceof EditorLimitError) throw error;
    return undefined;
  }
}

/**
 * Discover agent .md files (frontmatter contains `tools:` or `model:`).
 * Returns an ObjectContent mapping agent-name -> agent properties.
 */
async function discoverAgents(dir: string, logger?: Logger): Promise<Record<string, Value> | null> {
  const files = await readMarkdownFiles(dir, logger);
  const properties: Record<string, Value> = {};

  for (const file of files ?? []) {
    const fm = file.parsed.fields;
    // An agent file must have tools: or model: in frontmatter
    if (!('tools' in fm) && !('model' in fm)) continue;

    const agentProps = agentPropsFromFrontmatter(fm, file.path);
    if (file.parsed.body) {
      agentProps['content'] = makeTextContent(file.parsed.body, file.path, file.raw);
    }
    rememberMarkdownSource(agentProps, file.parsed, file.path);
    properties[file.name] = agentProps;
  }

  return Object.keys(properties).length > 0 ? properties : null;
}

/**
 * Discover command .md files (frontmatter contains `description:` but NOT `tools:` or `model:`).
 * Returns an ObjectContent mapping /command-name -> command value.
 */
async function discoverCommands(
  dir: string,
  logger?: Logger
): Promise<Record<string, Value> | null> {
  const files = await readMarkdownFiles(dir, logger);
  const properties: Record<string, Value> = {};

  for (const file of files ?? []) {
    // Skip SKILL.md - these are skill files, not commands.
    // Without this guard, discoverRootSkill and discoverCommands both
    // claim the same file, producing a phantom /SKILL command.
    if (file.name === 'SKILL') continue;

    const fm = file.parsed.fields;
    // A command file must have description: but NOT tools: or model:
    if (!('description' in fm)) continue;
    if ('tools' in fm || 'model' in fm) continue;

    properties['/' + file.name] = commandValueFromFile(file.raw, file.path, logger, file.parsed);
  }

  return Object.keys(properties).length > 0 ? properties : null;
}

/**
 * Run a discover function on each wrapper directory that exists, in
 * parallel, and merge the results in wrapper order.
 */
async function discoverInWrappers(
  dir: string,
  wrappers: readonly string[],
  discover: (candidate: string, logger?: Logger) => Promise<Record<string, Value> | null>,
  logger?: Logger
): Promise<Record<string, Value>> {
  const results = await Promise.all(
    wrappers.map(async (name) => {
      const candidate = resolve(dir, name);
      return (await safeIsDirectory(candidate)) ? discover(candidate, logger) : null;
    })
  );
  return Object.assign({}, ...results.filter((found) => found !== null));
}

/**
 * Discover context files (CLAUDE.md, .clinerules, .cursorrules) in the given directory.
 * Returns a TextContent combining the first found context file, or null if none exist.
 */
async function discoverContext(
  dir: string,
  mayRead: MayRead,
  logger: Logger | undefined
): Promise<TextContent | null> {
  for (const fileName of CONTEXT_FILES) {
    const fullPath = resolve(dir, fileName);
    if (!(await mayExist(fullPath, dir))) continue;
    if (!(await mayRead(fullPath))) {
      logger?.warn?.(`Skipped ${fullPath}: it links outside the repository.`);
      continue;
    }

    try {
      const content = await readSourceText(fullPath);
      if (content.trim()) {
        return makeTextContent(dedentText(content), fullPath, content);
      }
    } catch (error) {
      if (error instanceof EditorLimitError) throw error;
      // Skip unreadable files
    }
  }
  return null;
}

/**
 * Synthesize a virtual Program AST from native content discovered in a directory.
 *
 * Scans the given directory for:
 * - Subdirectories containing SKILL.md -> synthesizes `@skills` block
 * - .md files with `tools:` or `model:` frontmatter -> synthesizes `@agents` block
 * - .md files with `description:` (but not `tools:` or `model:`) -> synthesizes `@shortcuts` block
 * - CLAUDE.md, .clinerules, .cursorrules -> synthesizes `@context` block
 *
 * @param dir - Absolute path to the directory to scan
 * @param logger - Optional logger for reporting skipped resource files
 * @returns A synthesized Program AST, or null if nothing was found or directory doesn't exist
 */
/**
 * Wrapper directory names commonly used by skill repositories to group skills,
 * agents and commands one level below the repo root.
 */
const SKILL_WRAPPER_DIRS = ['skills'] as const;
const AGENT_WRAPPER_DIRS = ['agents'] as const;
const COMMAND_WRAPPER_DIRS = ['commands'] as const;

async function safeIsDirectory(dir: string): Promise<boolean> {
  try {
    const stat = await lstat(dir);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

/** Add the entries whose name is not taken yet. */
function addMissing(target: Record<string, Value>, source: Record<string, Value> | null): void {
  for (const [key, value] of Object.entries(source ?? {})) {
    if (!Object.hasOwn(target, key)) {
      target[key] = value;
    }
  }
}

/**
 * @internal
 */
export async function discoverNativeContent(
  dir: string,
  logger?: Logger,
  mayRead: (path: string) => boolean | Promise<boolean> = () => true
): Promise<Program | null> {
  // Check the directory exists
  if (!(await safeIsDirectory(dir))) return null;

  const blocks: Block[] = [];

  // Check if directory itself is a skill (root-level SKILL.md)
  const rootSkill = await discoverRootSkill(dir, logger, mayRead);

  // Discover skills in subdirectories
  const subSkills = await discoverSkills(dir, logger, mayRead, dir);

  // Also walk known wrapper directories (`skills/`) so registry imports against
  // a repository root pick up the standard `skills/<name>/SKILL.md` layout.
  const wrappedSkillResults = await Promise.all(
    SKILL_WRAPPER_DIRS.map(async (name) => {
      const candidate = resolve(dir, name);
      if (!(await safeIsDirectory(candidate))) return null;
      return discoverSkills(candidate, logger, mayRead, dir);
    })
  );

  const mergedSkills: Record<string, Value> = { ...rootSkill, ...subSkills };
  for (const wrapped of wrappedSkillResults) {
    addMissing(mergedSkills, wrapped);
  }
  if (Object.keys(mergedSkills).length > 0) {
    blocks.push(
      placeImportedSkills(makeBlock('skills', makeObjectContent(mergedSkills, dir), dir))
    );
  }

  // Discover agents (root + agents/ wrapper)
  const rootAgents = (await discoverAgents(dir, logger)) ?? {};
  const wrappedAgents = await discoverInWrappers(dir, AGENT_WRAPPER_DIRS, discoverAgents, logger);
  const mergedAgents = { ...wrappedAgents, ...rootAgents };
  if (Object.keys(mergedAgents).length > 0) {
    blocks.push(
      placeMarkdownValues(makeBlock('agents', makeObjectContent(mergedAgents, dir), dir))
    );
  }

  // Discover commands -> @shortcuts (root + commands/ wrapper)
  const rootCommands = (await discoverCommands(dir, logger)) ?? {};
  const wrappedCommands = await discoverInWrappers(
    dir,
    COMMAND_WRAPPER_DIRS,
    discoverCommands,
    logger
  );
  const mergedCommands = { ...wrappedCommands, ...rootCommands };
  if (Object.keys(mergedCommands).length > 0) {
    blocks.push(
      placeMarkdownValues(makeBlock('shortcuts', makeObjectContent(mergedCommands, dir), dir))
    );
  }

  // Discover context
  const contextContent = await discoverContext(dir, mayRead, logger);
  if (contextContent) {
    blocks.push(makeBlock('context', contextContent, contextContent.loc.file));
  }

  if (blocks.length === 0) {
    return null;
  }

  const program: Program = {
    type: 'Program',
    blocks,
    uses: [],
    extends: [],
    loc: fileLoc(dir),
  };

  return program;
}
