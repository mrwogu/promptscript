import { indentWidth, LIST_MARKERS } from '@promptscript/core';
import { createLineTracker, isListLine } from './code-fences.js';

type Transform = (text: string) => string;

/** Also a heading in a list item, such as `- # Title`. */
const BLANK_OR_HEADING = /^\s*(?:$|(?:(?:[-*+]|\d{1,9}[.)])\s+)*#{1,6}(?:\s|$))/;
/** A thematic break, or the line below a setext heading. */
const RULE = /^([-*_=])(?:[ \t]*\1){2,}$/;
const QUOTE = /^\s*> ?/;
/** Deeper quotes are read as text, so a line of `>` cannot exhaust the stack. */
const MAX_QUOTE_DEPTH = 20;

/** Whether the line is a rule, also in a list item, such as `- ___`. */
function isRule(line: string): boolean {
  const text = line.trim();
  return RULE.test(text) || RULE.test(text.replace(LIST_MARKERS, ''));
}

/** Whether the line is the delimiter row of a table, such as `--|:-:`. */
function isDelimiterRow(line: string): boolean {
  if (!line.includes('|') || !line.includes('-')) return false;
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
  return cells.every((cell) => /^:?-+:?$/.test(cell.trim()));
}

/** Whether a line without `>` below a quoted paragraph starts something else. */
function endsParagraph(line: string): boolean {
  return BLANK_OR_HEADING.test(line) || isRule(line) || isListLine(line);
}

/** Splits Markdown into the parts in which inline code can start and end. */
class ParagraphMapper {
  private readonly result: string[] = [];
  private track = createLineTracker();
  private paragraph: string[] = [];
  private inTable = false;
  /** The quote around the last line, and what stood before the text of its lines. */
  private quote?: { mapper: ParagraphMapper; prefixes: string[] };

  constructor(
    private readonly transform: Transform,
    private readonly baseIndent: number,
    private readonly depth: number
  ) {}

  map(lines: readonly string[]): string[] {
    this.track = createLineTracker(lines);
    for (const [index, line] of lines.entries()) this.add(line, index);
    return this.finish();
  }

  private finish(): string[] {
    this.flush();
    return this.result;
  }

  /**
   * Take a line without `>` that goes on with the paragraph of a quote. Such a
   * line is only text, it cannot start code or a table.
   */
  private addLazy(line: string): boolean {
    if (this.quote) {
      const isAdded = this.quote.mapper.addLazy(line);
      if (isAdded) this.quote.prefixes.push('');
      return isAdded;
    }
    if (this.paragraph.length === 0) return false;
    this.paragraph.push(line);
    return true;
  }

  private add(line: string, index?: number): void {
    const { kind, content } = this.track(line, index);
    if (kind === 'text' && this.addToQuote(line)) return;
    if (this.quote) this.flush();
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
    if (isRule(line)) {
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
    const prefix = QUOTE.exec(line)?.[0];
    if (prefix === undefined) {
      return this.quote !== undefined && !endsParagraph(line) && this.addLazy(line);
    }
    if (!this.quote) {
      this.flush();
      const mapper = new ParagraphMapper(this.transform, 0, this.depth + 1);
      this.quote = { mapper, prefixes: [] };
    }
    this.quote.mapper.add(line.slice(prefix.length));
    this.quote.prefixes.push(prefix);
    return true;
  }

  private flush(): void {
    if (this.paragraph.length > 0) {
      // No spread here, a long paragraph has more lines than a call can have arguments
      for (const line of this.transform(this.paragraph.join('\n')).split('\n')) {
        this.result.push(line);
      }
    }
    if (this.quote) {
      const { mapper, prefixes } = this.quote;
      const lines = mapper.finish();
      lines.forEach((line, index) => this.result.push(`${prefixes[index] ?? ''}${line}`));
    }
    this.paragraph = [];
    this.inTable = false;
    this.quote = undefined;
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
