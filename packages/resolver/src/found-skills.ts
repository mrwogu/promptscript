import { makeBlock, makeObjectContent } from './ast-factory.js';
import type { Block, ExtendBlock, Logger, Value } from '@promptscript/core';
import { skillEntriesContent } from './skills.js';

/** The blocks to extend and the `@extend` to apply to them, none when it is ignored. */
export interface DeclaredExtension {
  blocks: Block[];
  extension: ExtendBlock | undefined;
}

/** Prepares one `@extend`, whose path below the blocks is `targetPath`. */
export type SkillDeclarer = (
  blocks: Block[],
  extension: ExtendBlock,
  targetPath: string
) => DeclaredExtension;

/**
 * An `@extend` runs before the discovery of the skills on disk. The declarer adds an empty
 * entry for each found skill an `@extend` targets, so that it applies as to a declared one.
 *
 * A block which is there only for found skills does not take other names: without them the
 * file has no block, and an `@extend` of such a name is ignored in any order.
 *
 * @param found - The skills which are only found on disk
 * @param writesSkills - Whether the file writes a `@skills` block of its own
 * @param file - The file of the added entries
 */
export function createSkillDeclarer(
  found: ReadonlySet<string>,
  writesSkills: boolean,
  file: string,
  logger: Logger
): SkillDeclarer {
  let onlyFound = false;

  return (blocks, extension, targetPath) => {
    const [root, name] = targetPath.split('.');
    if (root !== 'skills' || found.size === 0) return { blocks, extension };

    const listed =
      extension.content.type === 'ObjectContent' ? Object.keys(extension.content.properties) : [];
    const names = name === undefined ? listed : [name];
    const skills = blocks.find((block) => block.name === 'skills');
    const current = skills && skillEntriesContent(skills.content);
    const declared = current?.properties ?? {};
    const added = names.filter((skill) => found.has(skill) && !Object.hasOwn(declared, skill));
    onlyFound ||= !current && !writesSkills && added.length > 0;

    const unknown = onlyFound
      ? names.filter((skill) => !found.has(skill) && !Object.hasOwn(declared, skill))
      : [];
    for (const skill of unknown) {
      const path = name === undefined ? `skills.${skill}` : extension.targetPath;
      logger.warn(
        `@extend target "${path}" not found — overlay will be ignored. ` +
          `If the base skill was removed or renamed, update or remove this @extend block.`
      );
    }
    const applied = unknown.length > 0 ? withoutSkills(extension, unknown, name) : extension;
    if (added.length === 0) return { blocks, extension: applied };

    const properties: Record<string, Value> = {
      ...declared,
      ...Object.fromEntries(added.map((skill) => [skill, {}])),
    };
    if (!current) {
      const block = makeBlock('skills', makeObjectContent(properties, file), file);
      return { blocks: [...blocks, block], extension: applied };
    }
    const content = { ...current, properties };
    return {
      blocks: blocks.map((block) => (block === skills ? { ...block, content } : block)),
      extension: applied,
    };
  };
}

/** The extension without the given skills, undefined when nothing of it is left. */
function withoutSkills(
  extension: ExtendBlock,
  skills: readonly string[],
  target: string | undefined
): ExtendBlock | undefined {
  const { content, canonicalBody } = extension;
  // A path names one skill, so without it there is nothing to apply
  if (target !== undefined || content.type !== 'ObjectContent') return undefined;

  const properties = Object.fromEntries(
    Object.entries(content.properties).filter(([skill]) => !skills.includes(skill))
  );
  if (Object.keys(properties).length === 0) return undefined;
  return {
    ...extension,
    content: { ...content, properties },
    ...(canonicalBody
      ? {
          canonicalBody: {
            ...canonicalBody,
            entries: canonicalBody.entries.filter(
              (entry) => entry.type !== 'FieldEntry' || !skills.includes(entry.name)
            ),
          },
        }
      : {}),
  };
}
