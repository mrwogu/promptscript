import type { Logger } from './logger.js';
import type { Block, ObjectContent, Program } from './types/index.js';

/**
 * Consume pending inline uses after a composition attempt fails.
 *
 * @internal Used by the resolver for inline @use.
 */
export function consumeInlineUses(ast: Program): Program {
  let changed = false;
  const blocks = ast.blocks.map((block) => {
    if (
      block.name !== 'skills' ||
      block.content.type !== 'ObjectContent' ||
      !block.content.inlineUses?.length
    ) {
      return block;
    }

    changed = true;
    return {
      ...block,
      content: {
        ...block.content,
        inlineUses: undefined,
      } satisfies ObjectContent,
    };
  });

  return changed ? { ...ast, blocks } : ast;
}

/**
 * Whether a `@skills` block has an inline `@use` which is not composed yet.
 *
 * @internal Shared by the resolvers.
 */
export function hasPendingComposition(blocks: readonly Block[]): boolean {
  return blocks.some(
    ({ name, content }) =>
      name === 'skills' &&
      content.type === 'ObjectContent' &&
      content.inlineUses !== undefined &&
      content.inlineUses.length > 0
  );
}

/**
 * The skills which the inline `@use` of local `@skills` blocks go into: the ones which the same
 * block names. The block can be merged with inherited or imported skills later.
 *
 * @param blocks - The local blocks as they are written
 * @param logger - Gets a warning for an inline `@use` in a block without skills
 * @returns Skill names, or undefined when no block has an inline `@use`
 *
 * @internal Shared by the resolvers.
 */
export function inlineUseSkillNames(
  blocks: readonly Block[],
  logger?: Pick<Logger, 'warn'>
): ReadonlySet<string> | undefined {
  const names = new Set<string>();
  let hasInlineUse = false;
  for (const { name, content } of blocks) {
    if (name !== 'skills' || content.type !== 'ObjectContent') continue;
    const [use] = content.inlineUses ?? [];
    if (!use) continue;
    hasInlineUse = true;
    const own = Object.keys(content.properties);
    own.forEach((skill) => names.add(skill));
    if (own.length === 0) {
      logger?.warn(
        `Inline @use "${use.path.raw}" has no effect (${use.loc.file}:${use.loc.line}): its @skills block names no skill. ` +
          `Name the skill which gets the phases in the same block.`
      );
    }
  }
  return hasInlineUse ? names : undefined;
}
