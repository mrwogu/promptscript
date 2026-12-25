import type { ObjectContent, Value } from './types/index.js';
import { textList } from './utils/text-field.js';

/**
 * Files a skill's `references` paths can be relative to, best first: the file
 * that defines the skill, then the file of the `@skills` block. The block alone
 * is not enough: it can hold skills of several files, and for a skill folder
 * import it is located at the folder. A path that `@extend` added is relative
 * to the file of that `@extend` only.
 *
 * @param skill - Skill properties
 * @param blockFile - File of the `@skills` block
 * @param reference - The path that is looked up
 * @returns Source files without duplicates
 */
export function skillReferenceSources(
  skill: object,
  blockFile: string,
  reference?: string
): string[] {
  const { __baseSource: base, __referenceSources: added } = skill as Record<string, unknown>;
  if (reference !== undefined && typeof added === 'object' && added !== null) {
    const source: unknown = Object.hasOwn(added, reference)
      ? (added as Record<string, unknown>)[reference]
      : undefined;
    if (typeof source === 'string' && source) return [source];
  }
  const sources = [base, blockFile];
  return [...new Set(sources.filter((file): file is string => typeof file === 'string' && !!file))];
}

/**
 * Each path in `references` of the skills of a program, with its skill and the block of the skill.
 *
 * @internal Shared by the packages.
 */
export function listSkillReferences<T extends { readonly name: string; readonly content: object }>(
  blocks: readonly T[]
): { reference: string; skill: Record<string, Value>; block: T }[] {
  return blocks
    .filter(({ name }) => name === 'skills')
    .flatMap((block) =>
      Object.values((block.content as Partial<ObjectContent>).properties ?? {}).flatMap((value) => {
        if (typeof value !== 'object' || value === null) return [];
        const skill = value as Record<string, Value>;
        return textList(skill['references']).map((reference) => ({ reference, skill, block }));
      })
    );
}

/**
 * Normalize a path for comparison: strip leading ./, resolve ../, collapse //.
 *
 * @internal Shared by the resolvers.
 */
export function normalizePath(path: string): string {
  if (path === '') return '';
  // Strip leading ./
  let result = path.replace(/^\.\//, '');
  // Collapse duplicate slashes
  result = result.replaceAll(/\/\/+/g, '/');
  // Resolve ../ segments
  const parts = result.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === '..') {
      const last = resolved.at(-1);
      // A step above the start stays, as it names another folder. The root has no folder above
      if (last === undefined || last === '..') resolved.push(part);
      else if (last !== '') resolved.pop();
    } else if (part !== '.') {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

/**
 * Whether a key of a skill holds data of the resolver, so no `@extend` may write it: every
 * key with `__` in front, the phases of a composition and the seal of the base.
 *
 * @internal Shared by the resolvers.
 */
export function isResolverSkillKey(name: string): boolean {
  return name.startsWith('__') || name === 'composedFrom' || name === 'sealed';
}
