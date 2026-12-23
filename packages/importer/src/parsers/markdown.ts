import { scanLines } from '../markdown-fence.js';

export interface MarkdownSection {
  heading: string;
  level: number;
  content: string;
  rawLines: string[];
  /** Optional metadata for specialized parsers. */
  metadata?: Record<string, unknown>;
}

/** With four spaces, the line would be code. */
const HEADING_REGEX = /^ {0,3}(#{1,6})\s(.+)$/;

export interface HeadingLine {
  level: number;
  text: string;
}

/**
 * The heading of each line, or undefined for another line. A # line inside a code fence, a comment
 * or a list item is not a heading of the document.
 */
export function readHeadings(lines: string[]): (HeadingLine | undefined)[] {
  const states = scanLines(lines);
  return lines.map((line, index) => {
    const { inside, open, nested } = states[index]!;
    const match = inside || open || nested ? null : HEADING_REGEX.exec(line);
    return match ? { level: match[1]!.length, text: match[2]!.trim() } : undefined;
  });
}

export function parseMarkdownSections(content: string): MarkdownSection[] {
  if (!content.trim()) return [];

  const lines = content.split('\n');
  const sections: MarkdownSection[] = [];
  let currentHeading = '';
  let currentLevel = 0;
  let currentLines: string[] = [];
  const headings = readHeadings(lines);

  for (const [index, line] of lines.entries()) {
    const heading = headings[index];
    if (heading) {
      // Save previous section if it has content
      if (currentLines.length > 0 || sections.length > 0 || currentHeading !== '') {
        sections.push(buildSection(currentHeading, currentLevel, currentLines));
      }
      currentHeading = heading.text;
      currentLevel = heading.level;
      currentLines = [];
      continue;
    }

    currentLines.push(line);
  }

  // Save the last section
  if (currentLines.length > 0 || currentHeading !== '') {
    sections.push(buildSection(currentHeading, currentLevel, currentLines));
  }

  // Handle case where there are no headings — treat entire content as preamble
  if (sections.length === 0 && content.trim()) {
    sections.push(buildSection('', 0, lines));
  }

  return sections;
}

/** Keeps the indent of the first line, or an indented list would become nested. */
export function trimBlankLines(text: string): string {
  return text.replace(/^(?:[ \t\r]*\n)+/, '').trimEnd();
}

function buildSection(heading: string, level: number, rawLines: string[]): MarkdownSection {
  return {
    heading,
    level,
    content: trimBlankLines(rawLines.join('\n')),
    rawLines,
  };
}
