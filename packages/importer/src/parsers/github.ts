import { basename } from 'node:path';
import { parseMarkdownSections } from './markdown.js';
import type { FormatParser } from './types.js';
import type { MarkdownSection } from './markdown.js';

const GITHUB_PATHS = ['copilot-instructions.md', '.github/copilot-instructions.md'];

interface FrontmatterResult {
  applyTo: string[];
  body: string;
}

function parseApplyToFrontmatter(content: string): FrontmatterResult | undefined {
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(content);
  if (!match) return undefined;

  const yaml = match[1]!;
  const body = match[2]!;

  const applyTo = parseGlobs(yaml);
  if (applyTo.length === 0) return undefined;

  return { applyTo, body };
}

/** Commas separate globs, except inside braces. */
function splitGlobs(value: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const char of value) {
    if (char === '{') depth++;
    if (char === '}') depth--;
    if (char === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim().replaceAll(/^["']|["']$/g, '')).filter(Boolean);
}

/** Read `applyTo` as a scalar, an inline list or a block list. */
function parseGlobs(yaml: string): string[] {
  const lines = yaml.split('\n');
  const start = lines.findIndex((line) => line.startsWith('applyTo:'));
  if (start < 0) return [];

  const inline = lines[start]!.slice('applyTo:'.length).trim();
  if (inline) {
    const isList = inline.startsWith('[') && inline.endsWith(']');
    return splitGlobs(isList ? inline.slice(1, -1) : inline);
  }

  const globs: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const item = line.trim();
    if (!item.startsWith('- ')) break;
    globs.push(
      item
        .slice(2)
        .trim()
        .replaceAll(/^["']|["']$/g, '')
    );
  }
  return globs;
}

function deriveEntryName(filename: string): string {
  return basename(filename).replace(/\.instructions\.md$/i, '');
}

function extractDescription(body: string, entryName: string): string {
  const headingMatch = /^#\s+(.+)$/m.exec(body);
  return headingMatch ? headingMatch[1]!.trim() : `${entryName} rules`;
}

export const githubParser: FormatParser = {
  name: 'github',

  canParse(filename: string, content: string): boolean {
    const normalized = filename.replace(/\\/g, '/').toLowerCase();
    if (GITHUB_PATHS.some((p) => normalized.endsWith(p))) return true;
    if (normalized.includes('.github/instructions/')) return true;
    if (content && /^---\s*\n[\s\S]*?applyTo:/m.test(content)) return true;
    return false;
  },

  parse(content: string, filename?: string): MarkdownSection[] {
    const frontmatter = parseApplyToFrontmatter(content);

    if (frontmatter && filename) {
      const entryName = deriveEntryName(filename);
      const description = extractDescription(frontmatter.body, entryName);
      const bodyContent = frontmatter.body.trim();

      return [
        {
          heading: entryName,
          level: 1,
          content: bodyContent,
          rawLines: bodyContent.split('\n'),
          metadata: {
            type: 'instruction',
            applyTo: frontmatter.applyTo,
            description,
            entryName,
          },
        },
      ];
    }

    return parseMarkdownSections(content);
  },
};
