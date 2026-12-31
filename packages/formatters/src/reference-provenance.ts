/** The targets which write {@link referenceProvenance} above each reference file of a skill. */
export const REFERENCE_PROVENANCE_TARGETS: readonly string[] = [
  'claude',
  'factory',
  'github',
  'grok',
];

/**
 * The line above a reference file of a skill, which names the file.
 *
 * @param path - Output path of the reference file
 */
export function referenceProvenance(path: string): string {
  return `<!-- from: ${path} -->`;
}
