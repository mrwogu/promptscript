import { createLineTracker, indentWidth, isListLine } from './code-fences.js';

type Transform = (text: string) => string;

const BLANK_OR_HEADING = /^\s*(?:$|#{1,6}(?:\s|$))/;
/** A thematic break, or the line below a setext heading. */
const RULE = /^\s*([-*_=])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^\s*> ?/;
/** Deeper quotes are read as text, so a line of `>` cannot exhaust the stack. */
const MAX_QUOTE_DEPTH = 20;

/** Whether the line is the delimiter row of a table, such as `--|:-:`. */
function isDelimiterRow(line: string): boolean {
  if (!line.includes('|') || !line.includes('-')) return false;
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
  return cells.every((cell) => /^:?-+:?$/.test(cell.trim()));
}

/** Whether a line below a paragraph starts something else. */
function endsParagraph(line: string): boolean {
  return BLANK_OR_HEADING.test(line) || RULE.test(line) || isListLine(line);
}

/** Splits Markdown into the parts in which inline code can start and end. */
class ParagraphMapper {
  private readonly result: string[] = [];
  private readonly track = createLineTracker();
  private paragraph: string[] = [];
  private inTable = false;
  private quote: string[] = [];
  private trackQuote = createLineTracker();
  /** Whether a line without `>` can still belong to the quote. */
  private quoteEndsInText = false;

  constructor(
    private readonly transform: Transform,
    private readonly baseIndent: number,
    private readonly depth: number
  ) {}

  map(lines: readonly string[]): string[] {
    for (const line of lines) this.add(line);
    this.flush();
    return this.result;
  }

  private add(line: string): void {
    const { kind, content } = this.track(line);
    if (kind === 'text' && this.addToQuote(line)) return;
    if (this.quote.length > 0) this.flush();
    if (kind !== 'text' || this.isIndentedCode(line, content)) {
      this.flush();
      this.result.push(line);
    } else {
      this.addText(line);
    }
  }

  private addText(line: string): void {
    if (isDelimiterRow(line) && this.startTable(line)) return;
    const isBreak = BLANK_OR_HEADING.test(line);
    if (isBreak || isListLine(line)) this.flush();
    if (RULE.test(line)) {
      this.flush();
      this.result.push(line);
    } else if (this.inTable) {
      this.addRow(line);
    } else {
      this.paragraph.push(line);
      if (isBreak) this.flush();
    }
  }

  /** Only a delimiter row makes a table, with the line above it as the header. */
  private startTable(delimiter: string): boolean {
    const header = this.paragraph.at(-1);
    if (!header?.includes('|')) return false;
    this.paragraph.pop();
    this.flush();
    this.addRow(header);
    this.result.push(delimiter);
    this.inTable = true;
    return true;
  }

  /** Each cell stands alone, inline code cannot go over a `|`. */
  private addRow(line: string): void {
    this.result.push(
      line
        .split(/(?<!\\)\|/)
        .map(this.transform)
        .join('|')
    );
  }

  /** Below a paragraph, indented text goes on with it. */
  private isIndentedCode(line: string, content: number | undefined): boolean {
    if (this.paragraph.length > 0 || this.inTable || !line.trim() || isListLine(line)) return false;
    return indentWidth(line) >= (content ?? this.baseIndent) + 4;
  }

  private addToQuote(line: string): boolean {
    if (this.depth >= MAX_QUOTE_DEPTH) return false;
    const isQuoted = QUOTE.test(line);
    if (this.quote.length === 0) {
      if (!isQuoted) return false;
      this.flush();
    } else if (!isQuoted && (!this.quoteEndsInText || endsParagraph(line))) {
      return false;
    }
    const inner = line.replace(QUOTE, '');
    const { kind } = this.trackQuote(inner);
    this.quoteEndsInText = kind === 'text' && !BLANK_OR_HEADING.test(inner) && !RULE.test(inner);
    this.quote.push(line);
    return true;
  }

  private flush(): void {
    if (this.paragraph.length > 0) {
      // No spread here, a long paragraph has more lines than a call can have arguments
      for (const line of this.transform(this.paragraph.join('\n')).split('\n')) {
        this.result.push(line);
      }
    }
    if (this.quote.length > 0) {
      const inner = new ParagraphMapper(this.transform, 0, this.depth + 1).map(
        this.quote.map((line) => line.replace(QUOTE, ''))
      );
      const prefixes = this.quote.map((line) => QUOTE.exec(line)?.[0] ?? '');
      inner.forEach((line, index) => this.result.push(`${prefixes[index] ?? ''}${line}`));
    }
    this.paragraph = [];
    this.inTable = false;
    this.quote = [];
    this.trackQuote = createLineTracker();
  }
}

/**
 * Apply `transform` to every paragraph and table cell outside code blocks. A
 * code span can go over the lines of a paragraph, but not over its end, so a
 * lone backtick has no effect on the text behind it. `transform` must keep the
 * number of lines.
 *
 * Text that is indented by four columns more than `baseIndent`, or than the
 * text of its list item, is code. With `Infinity` there is no code outside lists.
 */
export function mapParagraphs(
  lines: readonly string[],
  transform: Transform,
  baseIndent = 0
): string[] {
  return new ParagraphMapper(transform, baseIndent, 0).map(lines);
}
