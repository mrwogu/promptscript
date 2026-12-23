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
