import type { SourceLocation } from '@promptscript/core';

/** The path of an `@use` or `@inherit`, as the parser gives it. */
export interface WrittenImport {
  readonly raw: string;
  readonly loc: Readonly<Pick<SourceLocation, 'file' | 'line' | 'column'>>;
}

function placeOf({ raw, loc }: WrittenImport): string {
  return `${loc.line}:${loc.column}:${raw}`;
}

/**
 * The files which the imports lead to. The resolver adds each one when it reads it, so
 * nobody has to repeat its rules for paths, aliases and versions.
 */
export class ImportTargets {
  private readonly importers = new Map<string, Map<string, string>>();

  /**
   * The file of an import, or the folder when it imports one. An import which the resolver
   * did not find has none, and so has a path or a link which it refused. A file which it did not
   * accept, such as a too large one, is still known. It is a path of this machine, also in the
   * cache of the registries, so it is for opening the file and not for the text of a message.
   */
  targetOf(path: WrittenImport): string | undefined {
    return this.importers.get(path.loc.file)?.get(placeOf(path));
  }

  /** @internal */
  add(path: WrittenImport, target: string): void {
    const targets = this.importers.get(path.loc.file) ?? new Map<string, string>();
    this.importers.set(path.loc.file, targets.set(placeOf(path), target));
  }

  /**
   * Drop the imports which a file writes: before it is resolved again, since one of them can be
   * gone or refused now, and together with its cached result.
   *
   * @internal
   */
  drop(file: string): void {
    this.importers.delete(file);
  }

  /** @internal */
  clear(): void {
    this.importers.clear();
  }
}
