/**
 * Browser-compatible guard requires resolution.
 *
 * Mirrors `@promptscript/resolver/guard-requires` so the browser compiler
 * injects `__resolvedRequires` into guard entries with `requires` deps,
 * matching CLI output.
 */

import type { Program, Block, Value, SourceLocation } from '@promptscript/core';
import { CircularGuardRequiresError, isTextContent, isParserNode } from '@promptscript/core';

/**
 * Options for guard requires resolution.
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
 * Recursively resolve guard dependencies, collecting them in order.
 * Uses a Set for O(1) cycle detection instead of array scanning.
 */
function collectDeps(
  guardName: string,
  guardsMap: Map<string, Record<string, Value>>,
  visited: Set<string>,
  ancestors: Set<string>,
  depth: number,
  context: CollectContext,
  result: ResolvedGuardDep[]
): void {
  if (result.length >= MAX_GUARD_COUNT) {
    return;
  }

  const guardProps = guardsMap.get(guardName);
  if (!guardProps) {
    return;
  }

  const requires = extractRequires(guardProps);
  if (requires.length === 0) {
    return;
  }

  for (const depName of requires) {
    if (result.length >= MAX_GUARD_COUNT) {
      return;
    }

    // Cycle detection via ancestor set (O(1))
    if (ancestors.has(depName)) {
      throw new CircularGuardRequiresError([...ancestors, depName], context.location);
    }

    // Skip already visited (deduplication)
    if (visited.has(depName)) {
      continue;
    }

    const depProps = guardsMap.get(depName);
    if (!depProps) {
      continue;
    }

    visited.add(depName);

    // Recurse if within depth limit
    if (depth < context.maxDepth) {
      ancestors.add(depName);
      collectDeps(depName, guardsMap, visited, ancestors, depth + 1, context, result);
      ancestors.delete(depName);
    }

    // Extract content for this dependency
    const content = extractContent(depProps['content'] ?? '');
    if (content !== undefined) {
      result.push({ name: depName, content });
    }
  }
}

/**
 * Resolve guard `requires` dependencies by injecting `__resolvedRequires`
 * into guard entries that declare dependencies.
 *
 * @param ast - The program AST
 * @param options - Resolution options including maxDepth
 * @returns The AST with `__resolvedRequires` injected into guard entries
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

  // Build a map of guard name -> properties for lookup
  const guardsMap = new Map<string, Record<string, Value>>();
  for (const [name, value] of Object.entries(properties)) {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      // Skip AST nodes that are not guard entry objects
      if (isParserNode(value)) continue;
      guardsMap.set(name, value as Record<string, Value>);
    }
  }

  // Check if any guard has requires
  let hasRequires = false;
  for (const props of guardsMap.values()) {
    if (extractRequires(props).length > 0) {
      hasRequires = true;
      break;
    }
  }

  if (!hasRequires) {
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

    const visited = new Set<string>();
    const ancestors = new Set<string>([name]);
    const resolved: ResolvedGuardDep[] = [];
    collectDeps(name, guardsMap, visited, ancestors, 1, context, resolved);

    if (resolved.length > 0) {
      newProperties[name] = {
        ...guardProps,
        __resolvedRequires: resolved.map((dep) => ({
          name: dep.name,
          content: dep.content,
        })),
      } as unknown as Value;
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
