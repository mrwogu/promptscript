import { blockBodyToContent } from './canonical-ast.js';
import { getCanonicalBlockName } from './block-aliases.js';
import type { Logger } from './logger.js';
import type {
  Block,
  BlockBody,
  BlockEntry,
  ExtendBlock,
  OverrideBlock,
  Program,
  SourceLocation,
  ValueNode,
} from './types/index.js';

const isInternal = (name: string | undefined): boolean => name?.startsWith('__') ?? false;

/**
 * Remove the keys with `__` in front which an author wrote on a skill. The resolver keeps its own
 * data on a skill under such keys, so a key of a file must not take its place. Each key gives a
 * warning. Call this for the program of one file, before the resolver adds its data.
 *
 * @internal Shared by the resolvers.
 */
export function dropInternalSkillKeys(ast: Program, logger?: Pick<Logger, 'warn'>): Program {
  let isChanged = false;
  const drop = (key: string, { file, line }: SourceLocation): false => {
    isChanged = true;
    logger?.warn(
      `The key "${key}" at ${file}:${line} is ignored. Keys with "__" in front on a skill ` +
        'belong to the resolver. Rename the key.'
    );
    return false;
  };

  /** The fields of one skill, or of all skills of a block when `depth` is 0. */
  const cleanFields = <T extends { name: string; value: ValueNode; loc: SourceLocation }>(
    fields: readonly T[],
    depth: number
  ): T[] =>
    depth === 0
      ? fields.map((field) => ({ ...field, value: cleanValue(field.value, 1) }))
      : fields.filter(({ name, loc }) => !isInternal(name) || drop(name, loc));
  const cleanValue = (value: ValueNode, depth: number): ValueNode =>
    value.type === 'ObjectValueNode'
      ? { ...value, fields: cleanFields(value.fields, depth) }
      : value;
  const cleanBody = (body: BlockBody, depth: number): BlockBody => ({
    ...body,
    entries: body.entries.flatMap((entry): readonly BlockEntry[] =>
      entry.type === 'FieldEntry' ? cleanFields([entry], depth) : [entry]
    ),
  });
  /** A copy without the keys, or the same object when it has none. */
  const cleaned = <T>(value: T, clean: () => T): T => {
    const before = isChanged;
    isChanged = false;
    const next = clean();
    const result = isChanged ? next : value;
    isChanged ||= before;
    return result;
  };
  const cleanContent = <T extends Block | ExtendBlock>(block: T, depth: number): T => {
    const { canonicalBody } = block;
    if (!canonicalBody) return block;
    return cleaned(block, () => {
      const body = cleanBody(canonicalBody, depth);
      return { ...block, canonicalBody: body, content: blockBodyToContent(body) };
    });
  };
  const cleanOverride = (override: OverrideBlock, depth: number): OverrideBlock =>
    cleaned(override, () => {
      const { replacement } = override;
      return {
        ...override,
        replacement:
          replacement.type === 'BlockReplacement'
            ? { ...replacement, body: cleanBody(replacement.body, depth) }
            : { ...replacement, value: cleanValue(replacement.value, depth) },
      };
    });

  const aliases = new Set(ast.uses.map(({ alias }) => alias));
  /** The path below `@skills`, undefined for a path to another block. */
  const skillPath = (targetPath: string): string[] | undefined => {
    const path = targetPath.split('.');
    const start = aliases.has(path[0]) && path.length > 1 ? 1 : 0;
    return getCanonicalBlockName(path[start]!) === 'skills' ? path.slice(start + 1) : undefined;
  };
  const cleanStatements = <T extends ExtendBlock | OverrideBlock>(
    statements: readonly T[],
    clean: (statement: T, depth: number) => T
  ): T[] =>
    statements.flatMap((statement) => {
      const path = skillPath(statement.targetPath);
      if (!path) return [statement];
      if (isInternal(path[1])) return drop(path[1]!, statement.loc) || [];
      return path.length > 1 ? [statement] : [clean(statement, path.length)];
    });

  const blocks = ast.blocks.map((block) =>
    getCanonicalBlockName(block.name) === 'skills' ? cleanContent(block, 0) : block
  );
  const extensions = cleanStatements(ast.extends, cleanContent);
  const overrides = ast.overrides && cleanStatements(ast.overrides, cleanOverride);
  if (!isChanged) return ast;
  return { ...ast, blocks, extends: extensions, ...(overrides && { overrides }) };
}
