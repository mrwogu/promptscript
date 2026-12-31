import { ResolveError } from './errors/index.js';
import type { SourceLocation, Value } from './types/index.js';

/** How much one resolution may fill. Far more than a project needs, and it still fits in memory. */
const MAX_FILLED_TEXT = 100_000_000;

/** What a filled place or a value of a list costs next to its text, since each is remembered. */
const PLACE_COST = 100;

/**
 * Counts what the parameters of templates and skills put into texts. One resolution has one
 * counter, so many small files can not make a text without an end.
 */
export class FilledText {
  private size = 0;

  constructor(private readonly limit = MAX_FILLED_TEXT) {}

  /** Whether the limit was reached. A result from then on is only for this resolution. */
  get isExceeded(): boolean {
    return this.size > this.limit;
  }

  /**
   * Count a value before it is put into a text or takes the place of its parameter.
   *
   * @throws ResolveError when the parameters fill too much
   */
  add(value: Value, name: string, file: string, location?: SourceLocation): void {
    this.count(value);
    if (!this.isExceeded) return;
    throw new ResolveError(
      `Parameter '${name}' fills too much text in '${file}'. All parameters together may fill ` +
        `${this.limit.toLocaleString('en-US')} characters, and each place or list value counts as ${PLACE_COST} more. ` +
        'Use a shorter value, or use the parameter in fewer places.',
      location
    );
  }

  private count(value: unknown): void {
    this.size += PLACE_COST + (typeof value === 'string' ? value.length : 0);
    if (typeof value !== 'object' || value === null) return;
    for (const item of Object.values(value)) {
      if (this.isExceeded) return;
      this.count(item);
    }
  }
}
