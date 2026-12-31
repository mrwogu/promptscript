import { ResolveError } from './errors/index.js';
import type { SourceLocation } from './types/index.js';

/** How much one resolution may fill. Far more than a project needs, and it still fits in memory. */
const MAX_FILLED_TEXT = 100_000_000;

/** What a filled place costs next to its text, since the place is remembered too. */
const PLACE_COST = 100;

/**
 * Counts what the parameters of templates and skills put into texts. One resolution has one
 * counter, so many small files can not make a text without an end.
 */
export class FilledText {
  private size = 0;

  constructor(private readonly limit = MAX_FILLED_TEXT) {}

  /**
   * Count a text before it is put into another one.
   *
   * @throws ResolveError when the parameters fill too much
   */
  add(text: string, name: string, file: string, location?: SourceLocation): void {
    this.size += text.length + PLACE_COST;
    if (this.size <= this.limit) return;
    throw new ResolveError(
      `Parameter '${name}' fills too much text in '${file}'. All parameters together may fill ` +
        `${this.limit.toLocaleString('en-US')} characters, and each place counts as ${PLACE_COST} more. ` +
        'Use a shorter value, or use the parameter in fewer places.',
      location
    );
  }
}
