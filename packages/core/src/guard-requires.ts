import { CircularGuardRequiresError } from './errors/index.js';
import type { Program, Block, Value, SourceLocation } from './types/index.js';
import { isTextContent } from './utils/merge.js';
import { isParserNode } from './utils/content-nodes.js';

/**
 * Options for guard requires resolution.
 *
 * @internal Shared by the resolvers.
 */
export interface GuardRequiresOptions {
  /** Maximum depth for transitive dependency resolution */
  maxDepth: number;
}

/** Settings of one resolution run, and where a circle is reported. */
interface CollectContext {
  maxDepth: number;
  location: SourceLocation;
}

/**
 * Resolved guard dependency entry injected as `__resolvedRequires`.
 */
interface ResolvedGuardDep {
  name: string;
  content: string;
}

/**
 * Extract content string from a guard entry value.
 *
 * Guard content can be a plain string or a TextContent object with a `value` property.
 */
function extractContent(value: Value): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  return isTextContent(value) ? value.value : undefined;
}

/**
 * Extract the `requires` array from a guard entry's properties.
 */
function extractRequires(guardProps: Record<string, Value>): string[] {
  const req = guardProps['requires'];
  if (!req || !Array.isArray(req)) {
    return [];
  }
  return req.filter((v): v is string => typeof v === 'string');
}

/** Maximum number of resolved guards before stopping resolution. */
const MAX_GUARD_COUNT = 100;

/**
 * Recursively resolve guard dependencies, collecting them in order, each name once.
 * `levels` holds the shortest way on which a name was reached. A shorter way expands
 * it again, so the result does not depend on the order in `requires`.
 */
function collectDeps(
  guardName: string,
  guardsMap: Map<string, Record<string, Value>>,
  levels: Map<string, number>,
  ancestors: Set<string>,
  depth: number,
  context: CollectContext,
  result: ResolvedGuardDep[]
): void {
  for (const depName of extractRequires(guardsMap.get(guardName)!)) {
    if (result.length >= MAX_GUARD_COUNT) {
      return;
    }

    // Cycle detection via ancestor set (O(1))
    if (ancestors.has(depName)) {
      throw new CircularGuardRequiresError([...ancestors, depName], context.location);
    }

    const depProps = guardsMap.get(depName);
    const reached = levels.get(depName);
    if (!depProps || (reached !== undefined && reached <= depth)) {
      continue;
    }

    levels.set(depName, depth);

    // Recurse if within depth limit
    if (depth < context.maxDepth) {
      ancestors.add(depName);
      collectDeps(depName, guardsMap, levels, ancestors, depth + 1, context, result);
      ancestors.delete(depName);
    }

    // The guards which this one requires can have filled the result
    if (reached === undefined && result.length < MAX_GUARD_COUNT) {
      addContent(depName, depProps, result);
    }
  }
}

/** Add the text of a required guard to the result. */
function addContent(
  name: string,
  guardProps: Record<string, Value>,
  result: ResolvedGuardDep[]
): void {
  const content = extractContent(guardProps['content'] ?? '');
  if (content !== undefined) {
    result.push({ name, content });
  }
}

/**
 * The entries of a `@guards` block which are guards, by name: the objects. Another
 * value, such as a text or a list, is not a guard which `requires` can name.
 *
 * @internal Shared by the resolvers and the validator.
 */
export function guardEntries(
  properties: Record<string, Value>
): Map<string, Record<string, Value>> {
  const guardsMap = new Map<string, Record<string, Value>>();
  for (const [name, value] of Object.entries(properties)) {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      // Skip AST nodes that are not guard entry objects
      if (isParserNode(value)) continue;
      guardsMap.set(name, value);
    }
  }
  return guardsMap;
}

/**
 * Resolve guard `requires` dependencies by injecting `__resolvedRequires`
 * into guard entries that declare dependencies.
 *
 * @param ast - The program AST
 * @param options - Resolution options including maxDepth
 * @returns The AST with `__resolvedRequires` injected into guard entries
 * @internal Shared by the resolvers.
 */
export function resolveGuardRequires(ast: Program, options: GuardRequiresOptions): Program {
  // Find the @guards block
  const guardsBlockIndex = ast.blocks.findIndex((b: Block) => b.name === 'guards');

  if (guardsBlockIndex === -1) {
    return ast;
  }

  const guardsBlock = ast.blocks[guardsBlockIndex]!;
  // A block which also has a text has its guards in `properties` too
  const { content } = guardsBlock;
  if (!('properties' in content)) {
    return ast;
  }

  const { properties } = content;

  const guardsMap = guardEntries(properties);
  if (![...guardsMap.values()].some((props) => extractRequires(props).length > 0)) {
    return ast;
  }

  // Clamp maxDepth to at least 1
  const context = { maxDepth: Math.max(1, options.maxDepth), location: guardsBlock.loc };

  // Resolve requires for each guard entry
  const newProperties: Record<string, Value> = {};

  for (const [name, value] of Object.entries(properties)) {
    const guardProps = guardsMap.get(name);
    if (!guardProps || extractRequires(guardProps).length === 0) {
      newProperties[name] = value;
      continue;
    }

    const levels = new Map<string, number>();
    const ancestors = new Set<string>([name]);
    const resolved: ResolvedGuardDep[] = [];
    collectDeps(name, guardsMap, levels, ancestors, 1, context, resolved);

    if (resolved.length > 0) {
      newProperties[name] = {
        ...guardProps,
        __resolvedRequires: resolved.map((dep) => ({
          name: dep.name,
          content: dep.content,
        })),
      };
    } else {
      newProperties[name] = value;
    }
  }

  const newBlock = {
    ...guardsBlock,
    content: { ...content, properties: newProperties },
  } as Block;

  const newBlocks = [...ast.blocks];
  newBlocks[guardsBlockIndex] = newBlock;

  return {
    ...ast,
    blocks: newBlocks,
  };
}
