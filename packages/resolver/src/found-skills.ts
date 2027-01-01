import { makeBlock, makeObjectContent } from './ast-factory.js';
import type { Block, ExtendBlock, Logger, Value } from '@promptscript/core';
import { warnAt } from './import-place.js';
import { authoredFields } from '@promptscript/core';
import { IMPLICIT_SKILL_REFERENCE, writtenSkillBodies } from './extended-content.js';
import { skillEntriesContent, type SkillExtensionTargets } from './skills.js';

/** The blocks to extend and the `@extend` to apply to them, none when it is ignored. */
export interface DeclaredExtension {
  blocks: Block[];
  extension: ExtendBlock | undefined;
}

export interface SkillDeclarer {
  /** Prepares one `@extend`, whose path below the blocks is `targetPath`. */
  declare(blocks: Block[], extension: ExtendBlock, targetPath: string): DeclaredExtension;
  /** A `@skills` block of the file, a `@use` or an `@inherit` has merged into the blocks. */
  merged(): void;
}

/**
 * An `@extend` runs before the discovery of the skills on disk. The declarer adds an empty
 * entry for each found skill an `@extend` targets, so that it applies as to a declared one.
 * An extension that leaves the body to the skill file can also target an unedited copy.
 *
 * A block which is there only for found skills does not take other names: without them there
 * is no `skills` block at that point, so an `@extend` of such a name is ignored.
 *
 * @param folders - The skills which are only found on disk
 * @param file - The file of the added entries
 */
export function createSkillDeclarer(
  folders: SkillExtensionTargets | undefined,
  file: string,
  logger: Logger
): SkillDeclarer {
  /** Whether the `skills` block is only the one which holds the found skills. */
  let placeholder = false;

  const declare = (
    blocks: Block[],
    extension: ExtendBlock,
    targetPath: string
  ): DeclaredExtension => {
    const [root, ...path] = targetPath.split('.');
    if (root !== 'skills' || !folders || (folders.found.size === 0 && folders.copies.size === 0)) {
      return { blocks, extension };
    }

    const [name] = path;
    const { content: overlay } = extension;
    const listed = overlay.type === 'ObjectContent' ? Object.keys(overlay.properties) : [];
    const names = name === undefined ? listed : [name];
    const written = writtenSkillBodies(path, extension);
    const addsPhases = 'inlineUses' in overlay && Boolean(overlay.inlineUses?.length);
    const keepsBody = (skill: string): boolean => !addsPhases && !written.includes(skill);
    const available = (skill: string): boolean =>
      (folders.found.has(skill) && folders.canWriteFoundBodies) ||
      (keepsBody(skill) && (folders.found.has(skill) || folders.copies.has(skill)));
    const skills = blocks.find((block) => block.name === 'skills');
    const current = skills && skillEntriesContent(skills.content);
    const declared = current?.properties ?? {};
    const added = names.filter((skill) => available(skill) && !Object.hasOwn(declared, skill));
    placeholder ||= !current && added.length > 0;

    const hasExplicitDeclaration = (skill: string): boolean => {
      if (!Object.hasOwn(declared, skill)) return false;
      // The resolver records a base source on authored maps, including imported declarations.
      const fields = authoredFields(declared[skill]);
      return fields === undefined || typeof fields['__baseSource'] === 'string';
    };
    const unknown = names.filter((skill) => {
      if (available(skill)) return false;
      // An unedited copy still supplies the body after a metadata extension or a block merge.
      const onlyCopy = folders.copies.has(skill) && !folders.found.has(skill);
      const writesBody = !keepsBody(skill);
      if (onlyCopy && writesBody) return !hasExplicitDeclaration(skill);
      return placeholder && (writesBody || !Object.hasOwn(declared, skill));
    });
    for (const skill of unknown) {
      const path = name === undefined ? `skills.${skill}` : extension.targetPath;
      warnAt(
        logger,
        `@extend target "${path}" not found — overlay will be ignored. ` +
          `If the base skill was removed or renamed, update or remove this @extend block.`,
        extension.loc
      );
    }
    const applied = unknown.length > 0 ? withoutSkills(extension, unknown, name) : extension;
    if (added.length === 0) return { blocks, extension: applied };

    const properties: Record<string, Value> = {
      ...declared,
      ...Object.fromEntries(
        added.map((skill): [string, Value] => [
          skill,
          folders.canWriteFoundBodies ? {} : { [IMPLICIT_SKILL_REFERENCE]: true },
        ])
      ),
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

  return { declare, merged: () => (placeholder = false) };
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
