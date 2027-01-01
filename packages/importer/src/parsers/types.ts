import type { MarkdownSection } from './markdown.js';

export interface FormatParser {
  name: string;
  canParse(filename: string, content: string): boolean;
  /**
   * @param onlyFor - Targets of the only ones which get the file. Rule files of rulesync are a
   *   `@guards` entry then, because other text goes to every target.
   */
  parse(content: string, filename?: string, onlyFor?: readonly string[]): MarkdownSection[];
}
