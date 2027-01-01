import type { SourceLocation } from '@promptscript/core';

/** The path of an `@use` or `@inherit`, as the parser gives it. */
export interface WrittenImport {
  readonly raw: string;
  readonly loc: Readonly<Pick<SourceLocation, 'file' | 'line' | 'column'>>;
}

function placeOf({ raw, loc }: WrittenImport): string {
  return JSON.stringify([loc.file, loc.line, loc.column, raw]);
}

/**
 * The files which the imports of one result lead to: the ones which its file writes, and the ones
 * of the results which it imports. The resolver adds each one when it reads it, so nobody has to
 * repeat its rules for paths, aliases and versions.
 */
export class ImportTargets {
  private readonly own = new Map<string, string>();
  private readonly imported = new Set<ImportTargets>();
  /**
   * The file of this result, when it was found in a registry and not accepted.
   *
   * @internal
   */
  refused?: string;

  /**
   * The file of an import, or the folder when it imports one. An import which the resolver
   * did not find has none, and so has a path or a link which it refused. A file which it did not
   * accept, such as a too large one, is still known. It is a path of this machine, also in the
   * cache of the registries, so it is for opening the file and not for the text of a message.
   */
  targetOf(path: WrittenImport): string | undefined {
    const place = placeOf(path);
    // A set gives each one once, also those which are added in the loop
    const all = new Set<ImportTargets>([this]);
    for (const { own, imported } of all) {
      const target = own.get(place);
      if (target !== undefined) return target;
      for (const targets of imported) all.add(targets);
    }
    return undefined;
  }

  /** @internal */
  add(path: WrittenImport, target: string): void {
    this.own.set(placeOf(path), target);
  }

  /**
   * Add the files of a result which is imported.
   *
   * @internal
   */
  include(targets: ImportTargets | undefined): void {
    if (targets) this.imported.add(targets);
  }
}
