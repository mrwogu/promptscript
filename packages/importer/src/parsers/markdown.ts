import { scanLines } from '../markdown-fence.js';

export interface MarkdownSection {
  heading: string;
  level: number;
  content: string;
  rawLines: string[];
  /** Optional metadata for specialized parsers. */
  metadata?: Record<string, unknown>;
}

const HEADING_REGEX = /^(#{1,6})\s(.+)$/;

/** The level of a heading line, or undefined for another line. */
export function headingLevel(line: string): number | undefined {
  return HEADING_REGEX.exec(line)?.[1]!.length;
}

export function parseMarkdownSections(content: string): MarkdownSection[] {
  if (!content.trim()) return [];

  const lines = content.split('\n');
  const sections: MarkdownSection[] = [];
  let currentHeading = '';
  let currentLevel = 0;
  let currentLines: string[] = [];
  const states = scanLines(lines);

  for (const [index, line] of lines.entries()) {
    // A # line inside a code fence or a comment is not a heading
    if (!states[index]!.inside && !states[index]!.open) {
      const match = HEADING_REGEX.exec(line);
      if (match) {
        // Save previous section if it has content
        if (currentLines.length > 0 || sections.length > 0 || currentHeading !== '') {
          sections.push(buildSection(currentHeading, currentLevel, currentLines));
        }
        currentHeading = match[2]!.trim();
        currentLevel = match[1]!.length;
        currentLines = [];
        continue;
      }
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
