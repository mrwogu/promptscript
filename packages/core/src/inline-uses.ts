import { findSealedMergeErrors } from './block-override.js';
import type { ResolveError } from './errors/index.js';
import type { Logger } from './logger.js';
import type {
  Block,
  ExtendBlock,
  InlineUseDeclaration,
  MixedContent,
  ObjectContent,
  Program,
  Value,
} from './types/index.js';
import { normalizePath } from './skill-references.js';
import { authoredFields, isNodeOfType } from './utils/content-nodes.js';
import { textField, textList } from './utils/text-field.js';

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
      !('properties' in block.content) ||
      !block.content.inlineUses?.length
    ) {
      return block;
    }

    changed = true;
    return {
      ...block,
      content: { ...block.content, inlineUses: undefined },
    };
  });

  return changed ? { ...ast, blocks } : ast;
}

/**
 * A `@skills` content, with or without a free text next to the skills.
 *
 * @internal Shared by the resolvers.
 */
export type SkillsContent = ObjectContent | MixedContent;

/**
 * The `@skills` blocks which have an inline `@use` that is not composed yet.
 *
 * @internal Shared by the resolvers.
 */
export function blocksWithInlineUses(
  blocks: readonly Block[]
): (Block & { content: SkillsContent })[] {
  return blocks.filter(
    (block): block is Block & { content: SkillsContent } =>
      block.name === 'skills' &&
      'properties' in block.content &&
      (block.content.inlineUses?.length ?? 0) > 0
  );
}

/**
 * Whether a `@skills` block has an inline `@use` which is not composed yet.
 *
 * @internal Shared by the resolvers.
 */
export function hasPendingComposition(blocks: readonly Block[]): boolean {
  return blocksWithInlineUses(blocks).length > 0;
}

/**
 * The skills which the inline `@use` of local `@skills` blocks go into: the ones which the same
 * block names. The block can be merged with inherited or imported skills later.
 *
 * @param blocks - The local blocks as they are written
 * @param logger - Gets a warning for an inline `@use` which has no effect on a skill or at all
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
    if (name !== 'skills' || !('properties' in content)) continue;
    const uses = content.inlineUses ?? [];
    if (uses.length === 0) continue;
    hasInlineUse = true;
    const skills = Object.entries(content.properties);
    if (skills.length === 0) {
      logger?.warn(
        `${usesText(uses)} no effect: the @skills block names no skill. ` +
          `Name the skill which gets the phases in the same block.`
      );
    }
    for (const [skill, value] of skills) {
      if (authoredFields(value)) {
        names.add(skill);
      } else {
        logger?.warn(textSkillWarning(uses, skill));
      }
    }
  }
  return hasInlineUse ? names : undefined;
}

function textSkillWarning(uses: readonly InlineUseDeclaration[], skill: string): string {
  return (
    `${usesText(uses)} no effect on skill "${skill}", which is only a text. ` +
    `Write the text in its content field.`
  );
}

function usesText(uses: readonly InlineUseDeclaration[]): string {
  const paths = uses.map(({ path }) => `"${path.raw}"`).join(', ');
  const { file, line } = uses[0]!.loc;
  return `Inline @use ${paths} (${file}:${line}) ${uses.length === 1 ? 'has' : 'have'}`;
}

/**
 * The inline uses which a composition added to skills, with the content of each skill after it.
 *
 * @internal Shared by the resolvers.
 */
export interface AddedPhases {
  readonly inlineUses: readonly [InlineUseDeclaration, ...InlineUseDeclaration[]];
  readonly contents: ReadonlyMap<string, string>;
  /** The `references` and `requires` of the skills after it. */
  readonly lists: ReadonlyMap<string, readonly string[]>;
}

/** The text of the content of each skill in the `@skills` blocks. */
function skillTexts(blocks: readonly Block[]): Map<string, string> {
  const texts = new Map<string, string>();
  for (const { name, content } of blocks) {
    if (name !== 'skills' || !('properties' in content)) continue;
    for (const [skill, value] of Object.entries(content.properties)) {
      const text = contentText(authoredFields(value)?.['content']);
      if (text !== undefined) texts.set(skill, text);
    }
  }
  return texts;
}

function contentText(content: Value | undefined): string | undefined {
  if (isNodeOfType(content, 'TextContent')) return content.value;
  return typeof content === 'string' ? content : undefined;
}

/**
 * What a composition added.
 *
 * @param pending - The blocks before the composition
 * @param composed - The blocks after it
 *
 * @internal Shared by the resolvers.
 */
export function addedPhases(
  pending: readonly Block[],
  composed: readonly Block[]
): AddedPhases | undefined {
  const [first, ...rest] = pending.flatMap(({ name, content }) =>
    name === 'skills' && 'properties' in content ? (content.inlineUses ?? []) : []
  );
  if (!first) return undefined;
  const before = skillTexts(pending);
  const changed = [...skillTexts(composed)].filter(([skill, text]) => before.get(skill) !== text);
  return {
    inlineUses: [first, ...rest],
    contents: new Map(changed),
    lists: skillLists(composed),
  };
}

/**
 * The skills whose phases a merge replaced with the content of another layer.
 *
 * @internal Shared by the resolvers.
 */
export function skillsWithoutPhases(
  { contents }: AddedPhases,
  before: readonly Block[],
  after: readonly Block[]
): ReadonlySet<string> {
  const old = skillTexts(before);
  const merged = skillTexts(after);
  const lost = [...contents].filter(
    ([skill, text]) => old.get(skill)?.includes(text) && !merged.get(skill)?.includes(text)
  );
  return new Set(lost.map(([skill]) => skill));
}

/**
 * The program with the inline uses in its first `@skills` block, to compose them again.
 *
 * @internal Shared by the resolvers.
 */
export function withInlineUses(
  ast: Program,
  { inlineUses }: Pick<AddedPhases, 'inlineUses'>
): Program {
  const target = ast.blocks.find(
    ({ name, content }) => name === 'skills' && 'properties' in content
  );
  const blocks = ast.blocks.map((block) =>
    block === target
      ? { ...block, content: { ...(block.content as ObjectContent), inlineUses: [...inlineUses] } }
      : block
  );
  return { ...ast, blocks };
}

/** The skill lists which `!` can remove entries from. */
const REMOVABLE_LISTS = ['references', 'requires'] as const;

function listKey(skill: string, list: string): string {
  return JSON.stringify([skill, list]);
}

/** The paths of each removable list of the skills, as `!` compares them. */
function skillLists(blocks: readonly Block[]): Map<string, string[]> {
  const lists = new Map<string, string[]>();
  for (const { name, content } of blocks) {
    if (name !== 'skills' || !('properties' in content)) continue;
    for (const [skill, value] of Object.entries(content.properties)) {
      for (const list of REMOVABLE_LISTS) {
        const key = listKey(skill, list);
        const paths = textList(authoredFields(value)?.[list]).map(normalizePath);
        lists.set(key, [...(lists.get(key) ?? []), ...paths]);
      }
    }
  }
  return lists;
}

/**
 * The entries which a composition had in its skills and which a later step removed: they are
 * missing before the merge, and the merge does not bring them back.
 */
function removedEntries(
  { lists }: AddedPhases,
  before: readonly Block[],
  merged: readonly Block[]
): Map<string, ReadonlySet<string>> {
  const old = skillLists(before);
  const current = skillLists(merged);
  return new Map(
    [...lists].map(([key, paths]) => {
      const kept = new Set([...(old.get(key) ?? []), ...(current.get(key) ?? [])]);
      return [key, new Set(paths.filter((path) => !kept.has(path)))];
    })
  );
}

/** Composing phases again adds their list entries again, so take out the removed ones. */
function withoutEntries(
  composed: Program,
  removed: ReadonlyMap<string, ReadonlySet<string>>,
  skillNames: ReadonlySet<string>
): Program {
  const blocks = composed.blocks.map((block) => {
    if (block.name !== 'skills' || !('properties' in block.content)) return block;
    const properties = Object.entries(block.content.properties).map(([skill, value]) => [
      skill,
      skillNames.has(skill) ? withoutSkillEntries(value, skill, removed) : value,
    ]);
    const content = { ...block.content, properties: Object.fromEntries(properties) };
    return { ...block, content };
  });
  return { ...composed, blocks };
}

function withoutSkillEntries(
  value: Value,
  skill: string,
  removed: ReadonlyMap<string, ReadonlySet<string>>
): Value {
  const fields = authoredFields(value);
  if (!fields) return value;
  const filtered = { ...fields };
  for (const list of REMOVABLE_LISTS) {
    const entries = fields[list];
    const gone = removed.get(listKey(skill, list));
    if (!Array.isArray(entries) || !gone) continue;
    filtered[list] = entries.filter((entry) => {
      const path = textField(entry);
      return path === undefined || !gone.has(normalizePath(path));
    });
  }
  // A text with fields holds them in `properties`
  return fields === value ? filtered : ({ ...(value as object), properties: filtered } as Value);
}

/**
 * Composes the inline uses of one file, step by step.
 *
 * @internal Shared by the resolvers.
 */
export interface PhaseComposer {
  /** Compose the pending inline uses into the skills, or into every skill without `skillNames`. */
  compose(ast: Program, skillNames?: ReadonlySet<string>): Promise<Program>;
  /**
   * Compose the earlier phases again which a merge replaced: the content of the parent takes the
   * place of the one of a block above the `@inherit`.
   *
   * @param before - The blocks before the merge
   */
  composeAgain(ast: Program, before: readonly Block[]): Promise<Program>;
}

/**
 * A composer which remembers the phases it added.
 *
 * @param resolve - Reads the files of the inline uses and composes them
 * @param errors - Gets an error for a sealed property which phases change in `composeAgain`
 * @param foreignSeals - Leaves only the seals of others, because a project can change its own
 *
 * @internal Shared by the resolvers.
 */
export function createPhaseComposer(
  resolve: PhaseComposer['compose'],
  errors: ResolveError[],
  foreignSeals: (blocks: readonly Block[]) => readonly Block[] = (blocks) => blocks
): PhaseComposer {
  let added: readonly AddedPhases[] = [];

  async function compose(ast: Program, skillNames?: ReadonlySet<string>): Promise<Program> {
    const composed = await resolve(ast, skillNames);
    const phases = addedPhases(ast.blocks, composed.blocks);
    if (phases) added = [...added, phases];
    return composed;
  }

  async function composeAgain(ast: Program, before: readonly Block[]): Promise<Program> {
    let result = ast;
    // `compose` replaces the list, so the phases which it adds here are not visited
    for (const phases of added) {
      const skillNames = skillsWithoutPhases(phases, before, ast.blocks);
      if (skillNames.size === 0) continue;
      const { blocks } = result;
      const removed = removedEntries(phases, before, ast.blocks);
      result = await compose(withInlineUses(result, phases), skillNames);
      result = withoutEntries(result, removed, skillNames);
      errors.push(
        ...findSealedMergeErrors(foreignSeals(blocks), result.blocks, phases.inlineUses[0])
      );
    }
    return result;
  }

  return { compose, composeAgain };
}

/**
 * An `@extend` whose inline uses go into one skill.
 *
 * @internal Shared by the resolvers.
 */
export interface SkillExtension {
  /** The extension, without the inline uses which {@link SkillExtension.addUses} adds. */
  readonly extension: ExtendBlock;
  /** Put the inline uses into the `@skills` block, when the extension is applied. */
  readonly addUses: (ast: Program) => Program;
  /** The skill which gets the phases, undefined for every skill of the block. */
  readonly skillNames?: ReadonlySet<string>;
}

/**
 * Take the inline uses out of an `@extend` with the path of a skill.
 *
 * @param extension - The extension as it is written
 * @param targetPath - Its path without an import alias
 * @param logger - Gets a warning for an inline `@use` which has no effect
 *
 * @internal Shared by the resolvers.
 */
export function splitSkillExtension(
  extension: ExtendBlock,
  targetPath: string,
  logger?: Pick<Logger, 'warn'>
): SkillExtension {
  const unchanged = { extension, addUses: (ast: Program): Program => ast };
  const [root, skill, ...field] = targetPath.split('.');
  const { content } = extension;
  if (root !== 'skills' || !skill || !('inlineUses' in content)) return unchanged;
  const [first, ...rest] = content.inlineUses ?? [];
  if (!first) return unchanged;

  const inlineUses = [first, ...rest] as const;
  const withoutUses = { ...extension, content: { ...content, inlineUses: undefined } };
  if (field.length > 0) {
    logger?.warn(
      `${usesText(inlineUses)} no effect on "${targetPath}". Write it in @extend skills.${skill}.`
    );
    return { ...unchanged, extension: withoutUses };
  }
  return {
    extension: withoutUses,
    addUses: (ast) => {
      const value = skillValue(ast.blocks, skill);
      if (authoredFields(value)) return withInlineUses(ast, { inlineUses });
      logger?.warn(
        value === undefined
          ? `${usesText(inlineUses)} no effect on skill "${skill}".`
          : textSkillWarning(inlineUses, skill)
      );
      return ast;
    },
    skillNames: new Set([skill]),
  };
}

function skillValue(blocks: readonly Block[], skill: string): Value | undefined {
  for (const { name, content } of blocks) {
    if (name !== 'skills' || !('properties' in content)) continue;
    return Object.hasOwn(content.properties, skill) ? content.properties[skill] : undefined;
  }
  return undefined;
}
