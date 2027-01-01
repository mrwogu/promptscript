import {
  compareVersions,
  getMinimumVersionForBlock,
  getMinimumVersionForFeature,
  getSyntaxFeatureUsages,
  isValidVersion,
  SYNTAX_FEATURES,
} from '@promptscript/core';
import { parse } from '@promptscript/parser';

function newest(versions: readonly string[]): string {
  return versions.reduce((a, b) => (compareVersions(a, b) >= 0 ? a : b), '1.0.0');
}

/** The lowest syntax version which has every block and feature of the sources. */
export function neededSyntax(sources: Iterable<string>): string {
  const versions: string[] = [];
  for (const source of sources) {
    const { ast } = parse(source, { filename: 'migrated.prs' });
    if (!ast) continue;
    versions.push(
      ...ast.blocks.flatMap(({ name }) => getMinimumVersionForBlock(name) ?? []),
      ...getSyntaxFeatureUsages(ast)
        // The declared version alone makes this one, so it says nothing about the need
        .filter(({ feature }) => feature !== SYNTAX_FEATURES.ORDERED_OPERATIONS)
        .flatMap(({ feature }) => getMinimumVersionForFeature(feature) ?? [])
    );
  }
  return newest(versions);
}

/** The lowest syntax version for the blocks which a compile makes from these copied files. */
export function syntaxOfCopies(paths: Iterable<string>): string {
  const folders = new Set([...paths].map((path) => path.split('/')[1]!));
  return newest([...folders].flatMap((folder) => getMinimumVersionForBlock(folder) ?? []));
}

/** The version from which a list in `onlyFor` or `only-for` counts. */
export const TARGET_LIST_SYNTAX = getMinimumVersionForFeature(SYNTAX_FEATURES.ONLY_FOR)!;

/** The declared version, or the needed one when that is newer. */
export function raisedSyntax(declared: string | undefined, needed: string): string {
  return declared && isValidVersion(declared) ? newest([declared, needed]) : needed;
}
