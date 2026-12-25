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
import { limitSkillResources } from './skill-resource-limits.js';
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

function isRecord(value: unknown): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Paths which differ only in case are one file on some systems. */
function outputKey(path: string): string {
  return (normalizeSafeRelativePath(path) ?? path).toLowerCase();
}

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

/** Collects the files of the `references` of one skill. */
class ReferenceCollector {
  readonly added: SkillResource[] = [];
  readonly files: string[] = [];
  private readonly copied: Map<string, CopiedFile>;

  constructor(
    private readonly skillName: string,
    resources: readonly Value[],
    private readonly projectRoot: string,
    private readonly logger: Logger
  ) {
    this.copied = copiedFiles(resources);
  }

  /**
   * Load a path from next to each of the files which list it.
   *
   * @throws ResolveError when there is no such file, or when two files have the same output path
   */
  async collect(reference: string, sources: readonly string[]): Promise<void> {
    const path = normalizeSafeRelativePath(reference);
    const listedIn = sources.filter((source) => isAbsolute(source));
    // The validator reports an unsafe path
    if (path === undefined || listedIn.length === 0) return;

    const places = listedIn.map((source) => ({ source, file: resolve(dirname(source), path) }));
    this.files.push(...places.map(({ file }) => file));
    const found = places.filter(({ file }) => existsSync(file));
    if (found.length === 0 && this.copied.has(outputKey(path))) return;
    for (const place of found.length > 0 ? found : places.slice(0, 1)) {
      if (this.copied.get(outputKey(path))?.origin !== place.file) await this.add(path, place);
    }
  }

  private async add(path: string, place: { source: string; file: string }): Promise<void> {
    const loc: SourceLocation = { file: place.source, line: 1, column: 1, offset: 0 };
    if (outputKey(path) === 'skill.md') {
      throw new ResolveError(
        `Reference "${path}" of skill "${this.skillName}" has the path of the generated SKILL.md. Rename the file.`,
        loc
      );
    }
    const loaded = await resolveSkillReferences([path], dirname(place.source), this.logger, loc);
    const other = this.copied.get(outputKey(path));
    for (const resource of loaded) {
      if (other && other.content !== resource.content) {
        const files = [other.origin ?? path, place.file].map((file) => this.label(file));
        throw new ResolveError(
          `Skill "${this.skillName}" has two different files for the output path "${path}": ` +
            `${files.join(' and ')}. Rename one of them, or put it into another folder.`,
          loc
        );
      }
      if (other) continue;
      this.copied.set(outputKey(path), resource);
      this.added.push(resource);
    }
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
    const collector = new ReferenceCollector(name, own, projectRoot, logger);
    for (const [reference, sources] of skillReferenceFiles(skill, block.loc.file)) {
      try {
        await collector.collect(reference, sources);
      } catch (error) {
        errors.push(error instanceof ResolveError ? error : new ResolveError(String(error)));
      }
    }
    files.push(...collector.files);
    if (collector.added.length === 0) return skill;

    const all = [...own, ...toSkillResourceValues(collector.added)];
    const sized = all.filter(isRecord) as unknown as SkillResource[];
    errors.push(...limitSkillResources(sized, block.loc).errors);
    return { ...skill, resources: all };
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
