import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import {
  blockContentToBody,
  getSkillPhaseSourceLabel,
  reconcileBlockBody,
  ResolveError,
  skillReferenceFiles,
} from '@promptscript/core';
import type { Block, Logger, Program, SourceLocation, Value } from '@promptscript/core';
import { referencePlaces, type ReferencePlaces } from './reference-places.js';
import { mayLookAt } from './repository-files.js';
import { MAX_RESOURCE_COUNT, MAX_TOTAL_RESOURCE_SIZE } from './skill-resource-limits.js';
import { toSkillResourceValues } from './skill-resources.js';
import { normalizeSafeRelativePath, resolveSkillReferences, type SkillResource } from './skills.js';

/** The program with the files of the references, and the files which were looked up. */
interface ReferencedFiles {
  readonly ast: Program;
  readonly errors: ResolveError[];
  readonly files: string[];
}

/** A file which goes into the skill folder of the output. */
interface CopiedFile {
  readonly content: string;
  readonly origin?: string;
}

/** A file next to one of the files which list a path. */
interface ReferencePlace {
  readonly file: string;
  readonly source: string;
}

function isRecord(value: unknown): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Paths which differ only in case or in the form of their letters are one file on some systems. */
function outputKey(path: string): string {
  const name = (normalizeSafeRelativePath(path) ?? path).normalize('NFC');
  // Upper case first, since some letters share only their upper case
  return name.toUpperCase().toLowerCase().normalize('NFC');
}

/** The limit of the files of a skill, after which nothing more is read. */
class SkillLimitError extends ResolveError {}

/** The files which the skill already has, such as the ones of its `SKILL.md`, by output path. */
function copiedFiles(resources: readonly Value[]): Map<string, CopiedFile> {
  const copied = new Map<string, CopiedFile>();
  for (const resource of resources) {
    if (!isRecord(resource)) continue;
    const { relativePath, content, origin } = resource;
    if (typeof relativePath !== 'string' || typeof content !== 'string') continue;
    copied.set(outputKey(relativePath), {
      content,
      ...(typeof origin === 'string' && { origin }),
    });
  }
  return copied;
}

/**
 * Name the other files with the same content in `equalOrigins` of a resource. An exclude can be for
 * the file of an import only, so the validator has to know the one of the project too.
 */
function withEqualFiles(
  resources: readonly Value[],
  equal: ReadonlyMap<string, string[]>
): Value[] {
  return resources.map((resource) => {
    const path = isRecord(resource) ? resource['relativePath'] : undefined;
    const files = typeof path === 'string' ? equal.get(outputKey(path)) : undefined;
    return files ? { ...(resource as Record<string, Value>), equalOrigins: files } : resource;
  });
}

/** Collects the files of the `references` of one skill. */
class ReferenceCollector {
  readonly added: SkillResource[] = [];
  /** By output path, the other files with the same content as the copied one. */
  readonly equal = new Map<string, string[]>();
  readonly files: string[] = [];
  private readonly copied: Map<string, CopiedFile>;
  private readonly written: ReferencePlaces;
  private size = 0;

  constructor(
    private readonly skillName: string,
    resources: readonly Value[],
    block: Block,
    private readonly projectRoot: string,
    private readonly logger: Logger
  ) {
    this.copied = copiedFiles(resources);
    this.written = referencePlaces(block, skillName);
    for (const { content } of this.copied.values()) this.size += Buffer.byteLength(content);
  }

  /**
   * Refuse a list which is too long, before a file of it is read.
   *
   * @throws ResolveError when the skill lists more files than it can have
   */
  assertListFits(references: Iterable<string>): void {
    const listed = new Set([...references].map(outputKey));
    if (listed.size <= MAX_RESOURCE_COUNT) return;
    throw new SkillLimitError(
      `Too many reference files (${listed.size}, max ${MAX_RESOURCE_COUNT})`,
      this.written.around[0]
    );
  }

  /**
   * Load a path from next to each of the files which list it.
   *
   * @throws ResolveError when there is no such file, or when two files have the same output path
   */
  async collect(reference: string, sources: readonly string[]): Promise<void> {
    const path = normalizeSafeRelativePath(reference);
    const listedIn = sources.filter((source) => isAbsolute(source));
    // The validator reports an unsafe path, and a `!` entry which removes nothing
    if (path === undefined || reference.startsWith('!') || listedIn.length === 0) return;

    const places = listedIn.map((source) => ({ source, file: resolve(dirname(source), path) }));
    this.files.push(...places.map(({ file }) => file));
    // A link which an editor may not follow is refused when the file is added
    const found = places.filter(
      ({ source, file }) => !mayLookAt(file, dirname(source)) || existsSync(file)
    );
    if (found.length === 0) {
      if (this.copied.has(outputKey(path))) return;
      // No file has it, so the error names the one with a known line
      const listing = this.written.items.get(reference)?.file;
      found.push(places.find(({ source }) => source === listing) ?? places[0]!);
    }
    for (const place of found) {
      if (this.copied.get(outputKey(path))?.origin !== place.file)
        await this.add(path, place, this.locate(reference, place.source));
    }
  }

  /** Where the file lists the path. Its first line when the place is not known. */
  private locate(reference: string, source: string): SourceLocation {
    const item = this.written.items.get(reference);
    if (item?.file === source) return item;
    const near = this.written.around.find(({ file }) => file === source);
    return near ?? { file: source, line: 1, column: 1 };
  }

  private async add(path: string, place: ReferencePlace, loc: SourceLocation): Promise<void> {
    const key = outputKey(path);
    if (key === 'skill.md') {
      throw new ResolveError(
        `Reference "${path}" of skill "${this.skillName}" has the path of the generated SKILL.md. Rename the file.`,
        loc
      );
    }
    const other = this.copied.get(key);
    if (!other) this.assertFits(path, key, place, loc);

    const loaded = await resolveSkillReferences([path], dirname(place.source), this.logger, loc);
    for (const resource of loaded) {
      if (other && other.content !== resource.content) {
        throw new ResolveError(
          `Skill "${this.skillName}" has two different files for the output path "${path}": ` +
            `${this.names(other, path, place)}. Rename one of them, or put it into another folder.`,
          loc
        );
      }
      if (other) {
        this.equal.set(key, [...(this.equal.get(key) ?? []), place.file]);
        continue;
      }
      this.size += Buffer.byteLength(resource.content);
      if (this.size > MAX_TOTAL_RESOURCE_SIZE) {
        const limit = MAX_TOTAL_RESOURCE_SIZE / 1_048_576;
        throw new SkillLimitError(`Total skill resource size exceeds ${limit}MB limit`, loc);
      }
      this.copied.set(key, resource);
      this.added.push(resource);
    }
  }

  /** Refuse one file too many, and a path which needs a file as a folder. */
  private assertFits(path: string, key: string, place: ReferencePlace, loc: SourceLocation): void {
    if (this.copied.size >= MAX_RESOURCE_COUNT) {
      throw new SkillLimitError(`Too many skill resource files (max ${MAX_RESOURCE_COUNT})`, loc);
    }
    for (const [taken, other] of this.copied) {
      if (!key.startsWith(`${taken}/`) && !taken.startsWith(`${key}/`)) continue;
      throw new ResolveError(
        `Skill "${this.skillName}" needs a file and a folder at the same output path: ` +
          `${this.names(other, taken, place)}. Rename one of them.`,
        loc
      );
    }
  }

  private names(other: CopiedFile, path: string, place: ReferencePlace): string {
    return `${this.label(other.origin ?? path)} and ${this.label(place.file)}`;
  }

  private label(file: string): string {
    return getSkillPhaseSourceLabel(file, this.projectRoot);
  }
}

/**
 * Load the files in `references` of each skill, so they are copied next to its `SKILL.md`: the
 * ones of a skill in a `.prs` file, of a phase and of an `@extend`. The skill of a `SKILL.md` has
 * the files of its own frontmatter already.
 *
 * @param ast - The resolved entry file
 * @param projectRoot - Root for the paths in messages
 *
 * @internal
 */
export async function withReferencedFiles(
  ast: Program,
  projectRoot: string,
  logger: Logger
): Promise<ReferencedFiles> {
  const errors: ResolveError[] = [];
  const files: string[] = [];

  const withFiles = async (
    name: string,
    skill: Record<string, Value>,
    block: Block
  ): Promise<Record<string, Value>> => {
    const { resources } = skill;
    const own = Array.isArray(resources) ? resources : [];
    const collector = new ReferenceCollector(name, own, block, projectRoot, logger);
    const listed = skillReferenceFiles(skill, block.loc.file);
    try {
      collector.assertListFits(listed.keys());
      for (const [reference, sources] of listed) {
        try {
          await collector.collect(reference, sources);
        } catch (error) {
          if (error instanceof SkillLimitError || !(error instanceof ResolveError)) throw error;
          errors.push(error);
        }
      }
    } catch (error) {
      errors.push(error as ResolveError);
    }
    files.push(...collector.files);
    if (collector.added.length === 0 && collector.equal.size === 0) return skill;

    const copied = [...own, ...toSkillResourceValues(collector.added)];
    return { ...skill, resources: withEqualFiles(copied, collector.equal) };
  };

  const blocks: Block[] = [];
  for (const block of ast.blocks) {
    blocks.push(block.name === 'skills' ? await changedBlock(block, withFiles) : block);
  }
  return { ast: { ...ast, blocks }, errors, files };
}

/** The block with each skill as `change` returns it. */
async function changedBlock(
  block: Block,
  change: (
    name: string,
    skill: Record<string, Value>,
    block: Block
  ) => Promise<Record<string, Value>>
): Promise<Block> {
  if (block.content.type !== 'ObjectContent' && block.content.type !== 'MixedContent') return block;
  const before = block.content;
  const properties: Record<string, Value> = { ...before.properties };
  let isChanged = false;
  for (const [name, skill] of Object.entries(before.properties)) {
    if (!isRecord(skill)) continue;
    const next = await change(name, skill, block);
    isChanged ||= next !== skill;
    properties[name] = next;
  }
  if (!isChanged) return block;
  const content = { ...before, properties };
  const body = block.canonicalBody ?? blockContentToBody(block.content);
  return { ...block, content, canonicalBody: reconcileBlockBody(body, content) };
}
