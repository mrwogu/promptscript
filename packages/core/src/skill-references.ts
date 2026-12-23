/**
 * Files a skill's `references` paths can be relative to, best first: the file
 * that defines the skill, then the file of the `@skills` block. The block alone
 * is not enough: it can hold skills of several files, and for a skill folder
 * import it is located at the folder.
 *
 * @param skill - Skill properties
 * @param blockFile - File of the `@skills` block
 * @returns Source files without duplicates
 */
export function skillReferenceSources(skill: object, blockFile: string): string[] {
  const sources = [(skill as Record<string, unknown>)['__baseSource'], blockFile];
  return [...new Set(sources.filter((file): file is string => typeof file === 'string' && !!file))];
}
