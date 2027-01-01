/** After the first stop. Each further one doubles it. */
const FIRST_PAUSE_MS = 60_000;
const MAX_DOUBLINGS = 4;

interface Stop {
  count: number;
  /** The time from which it may run again */
  readonly notBefore: number;
  /** A file of the project was saved or changed since the stop */
  isWanted: boolean;
}

/**
 * The projects whose worker was stopped. Such a project runs again only after a file of it was
 * saved, and after a pause which gets longer with each stop.
 */
export class StoppedProjects {
  private readonly stops = new Map<string, Stop>();

  constructor(private readonly firstPauseMs = FIRST_PAUSE_MS) {}

  /** @param isWanted - Whether the project was changed while it ran */
  add(root: string, isWanted = false): void {
    const count = (this.stops.get(root)?.count ?? 0) + 1;
    const pause = this.firstPauseMs * 2 ** Math.min(count - 1, MAX_DOUBLINGS);
    this.stops.set(root, { count, notBefore: Date.now() + pause, isWanted });
  }

  /** The project worked, so the next stop is a first one again. */
  delete(root: string): void {
    this.stops.delete(root);
  }

  /** A file changed. It counts for the projects to which it belongs. */
  want(isFileOf: (root: string) => boolean): void {
    for (const [root, stop] of this.stops) stop.isWanted ||= isFileOf(root);
  }

  /** How long the project has to wait. Infinity when no file of it was changed. */
  waitOf(root: string): number {
    const stop = this.stops.get(root);
    if (!stop) return 0;
    return stop.isWanted ? Math.max(stop.notBefore - Date.now(), 0) : Infinity;
  }
}
