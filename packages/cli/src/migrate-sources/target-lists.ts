/** Where PromptScript writes a target into the folder of others, and the other tool does not. */
interface SharedFolder {
  target: string;
  readers: readonly string[];
  /** Only for one kind of entries, else for all */
  kind?: string;
}

const SHARED_FOLDERS: readonly SharedFolder[] = [
  { target: 'grok', readers: ['claude'] },
  { target: 'cursor', readers: ['amp', 'codex', 'openclaw'], kind: 'skills' },
];

/** Whether an entry for the target would also reach a tool which must not have it. */
function reachesOthers(
  target: string,
  kind: string,
  on: readonly string[],
  off: readonly string[]
): boolean {
  return SHARED_FOLDERS.some(
    (folder) =>
      folder.target === target &&
      (folder.kind ?? kind) === kind &&
      folder.readers.some((name) => off.includes(name)) &&
      !folder.readers.some((name) => on.includes(name))
  );
}

export interface TargetListOptions {
  /** What the entry is, in the names of the target catalog */
  kind: string;
  /** All targets of the project */
  targets: readonly string[];
  /** The targets which must not have the entry */
  off: Iterable<string>;
  /** Whether PromptScript writes such an entry for a target */
  isWriter: (target: string) => boolean;
}

/**
 * The `onlyFor` list of an entry. Undefined when each target can have it, and empty when none
 * would get it.
 */
export function targetList({
  kind,
  targets,
  off,
  isWriter,
}: TargetListOptions): string[] | undefined {
  const without = [...off];
  if (without.length === 0) return undefined;
  const on = targets.filter((name) => !without.includes(name));
  const list = on.filter((name) => !reachesOthers(name, kind, on, without));
  return list.some(isWriter) ? [...new Set(list)] : [];
}

/** Say which entries go to some of the targets only, and which ones were left out. */
export class TargetListNotes {
  private readonly files = new Map<string, string[]>();

  /** Whether a file has a list with targets */
  get hasLists(): boolean {
    return [...this.files.keys()].some((names) => names !== '');
  }

  add(file: string, list: readonly string[]): void {
    const names = list.join(', ');
    this.files.set(names, [...(this.files.get(names) ?? []), file]);
  }

  texts(toolName: string): string[] {
    return [...this.files].map(([names, files]) =>
      names === ''
        ? `These files were left out: ${files.join(', ')}. ${toolName} gives them to no target of ` +
          'the project which can have them, or they would reach a tool which must not have them.'
        : `Only for ${names}: ${files.join(', ')}. ${toolName} does not give them to the other ` +
          'targets, PromptScript cannot write their limits there, or a tool which must not have ' +
          'them reads the same folder. To change it, edit only-for in the header of the new file.'
    );
  }
}
