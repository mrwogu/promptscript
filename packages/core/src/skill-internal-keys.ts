import { blockBodyToContent } from './canonical-ast.js';
import type { Logger } from './logger.js';
import type {
  Block,
  BlockBody,
  BlockEntry,
  ExtendBlock,
  OverrideBlock,
  CanonicalBlock,
  Program,
  SourceLocation,
  Value,
  ValueNode,
} from './types/index.js';

/**
 * Whether a key of a skill belongs to the resolver. An author cannot write such a key.
 *
 * @internal Shared by the resolvers and the CLI.
 */
export function isInternalSkillKey(name: string | undefined): name is string {
  return name?.startsWith('__') ?? false;
}

function warn(
  key: string,
  { file, line }: SourceLocation,
  logger: Pick<Logger, 'warn'> | undefined
): void {
  logger?.warn(
    `The key "${key}" at ${file}:${line} is ignored. Keys with "__" in front on a skill ` +
      'belong to the resolver. Rename the key.'
  );
}

/** Removes internal keys. `isChanged` tells whether there were any. */
class KeyFilter {
  isChanged = false;

  constructor(private readonly logger: Pick<Logger, 'warn'> | undefined) {}

  /** `isSkill` is false for the fields of a `@skills` block, whose names are skills. */
  body(body: BlockBody, isSkill: boolean): BlockBody {
    const entries = body.entries.flatMap((entry): readonly BlockEntry[] =>
      entry.type === 'FieldEntry' ? this.fields([entry], isSkill) : [entry]
    );
    return { ...body, entries };
  }

  value(value: ValueNode, isSkill: boolean): ValueNode {
    if (value.type !== 'ObjectValueNode') return value;
    return { ...value, fields: this.fields(value.fields, isSkill) };
  }

  private fields<T extends { name: string; value: ValueNode; loc: SourceLocation }>(
    fields: readonly T[],
    isSkill: boolean
  ): T[] {
    if (!isSkill)
      return fields.map((field) => ({ ...field, value: this.value(field.value, true) }));
    return fields.filter(({ name, loc }) => {
      if (!isInternalSkillKey(name)) return true;
      this.isChanged = true;
      warn(name, loc, this.logger);
      return false;
    });
  }
}

function cleanContent<T extends Block | ExtendBlock>(
  block: T,
  isSkill: boolean,
  logger: Pick<Logger, 'warn'> | undefined
): T {
  if (!block.canonicalBody) return block;
  const filter = new KeyFilter(logger);
  const canonicalBody = filter.body(block.canonicalBody, isSkill);
  if (!filter.isChanged) return block;
  return { ...block, canonicalBody, content: blockBodyToContent(canonicalBody) };
}

/**
 * Remove the keys with `__` in front which an author wrote on a skill in a `@skills` block. The
 * resolver keeps its own data on a skill under such keys, so a key of a file must not take its
 * place. Each key gives a warning. Call this for the program of one file, before the resolver
 * adds its data.
 *
 * @internal Shared by the resolvers.
 */
export function dropInternalSkillKeys(ast: Program, logger?: Pick<Logger, 'warn'>): Program {
  const blocks = ast.blocks.map((block) =>
    block.name === 'skills' ? cleanContent(block, false, logger) : block
  );
  return blocks.some((block, index) => block !== ast.blocks[index]) ? { ...ast, blocks } : ast;
}

/**
 * Remove the keys with `__` in front from an `@extend` or an `@override` of `@skills`, like
 * {@link dropInternalSkillKeys}.
 *
 * @param path - The path below the `@skills` block, after import aliases are resolved
 * @returns undefined when the path itself names such a key, so there is nothing to apply
 * @internal Shared by the resolvers and by `@override`.
 */
export function withoutInternalSkillKeys<T extends ExtendBlock | OverrideBlock>(
  statement: T,
  path: readonly string[],
  logger?: Pick<Logger, 'warn'>
): T | undefined {
  if (isInternalSkillKey(path[1])) {
    warn(path[1], statement.loc, logger);
    return undefined;
  }
  if (path.length > 1) return statement;

  const isSkill = path.length === 1;
  if (statement.type === 'ExtendBlock') return cleanContent(statement, isSkill, logger) as T;

  const { replacement } = statement;
  const filter = new KeyFilter(logger);
  const cleaned =
    replacement.type === 'BlockReplacement'
      ? { ...replacement, body: filter.body(replacement.body, isSkill) }
      : { ...replacement, value: filter.value(replacement.value, isSkill) };
  return filter.isChanged ? { ...statement, replacement: cleaned } : statement;
}

/** The key which the resolver adds to a guard. */
const GUARD_DATA_KEY = '__resolvedRequires';

/**
 * The program without the data which the resolver keeps on a skill or a guard, for output
 * which an author reads. Keys with `__` in front anywhere else are of the author and stay.
 *
 * @internal Used by `prs explain`.
 */
export function withoutResolverData<
  T extends { readonly blocks: readonly Pick<CanonicalBlock, 'name' | 'content'>[] },
>(ast: T): T {
  const blocks = ast.blocks.map((block) => {
    const { content } = block;
    if (block.name !== 'skills' && block.name !== 'guards') return block;
    if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return block;

    const isData = (key: string): boolean =>
      block.name === 'skills' ? isInternalSkillKey(key) : key === GUARD_DATA_KEY;
    const properties = Object.fromEntries(
      Object.entries(content.properties).map(([name, entry]) => {
        if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
          return [name, entry];
        }
        const own = Object.entries(entry).filter(([key]) => !isData(key));
        return [name, Object.fromEntries(own) as Value];
      })
    );
    return { ...block, content: { ...content, properties } };
  });
  return { ...ast, blocks };
}
