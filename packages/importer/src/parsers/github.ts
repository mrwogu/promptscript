import { basename } from 'node:path';
import { parse } from 'yaml';
import { parseMarkdownSections } from './markdown.js';
import type { FormatParser } from './types.js';
import type { MarkdownSection } from './markdown.js';

const GITHUB_PATHS = ['copilot-instructions.md', '.github/copilot-instructions.md'];

interface FrontmatterResult {
  applyTo: string[];
  description: string | undefined;
  body: string;
  /** What the import leaves out, for the user to see. */
  warnings: string[];
}

function parseApplyToFrontmatter(content: string): FrontmatterResult | undefined {
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/.exec(content);
  if (!match) return undefined;

  const data = readMapping(match[1]!) ?? {};
  const applyTo = parseGlobs(data['applyTo']);
  if (applyTo.length === 0) return undefined;

  const description = textOf(data['description']);
  const dropped = Object.keys(data).filter(
    (key) => key !== 'applyTo' && (key !== 'description' || description === undefined)
  );
  const warnings = dropped.map((key) => `frontmatter key "${key}" was not imported`);

  return { applyTo, description, body: match[2]!, warnings };
}

/** Trimmed text, an empty string for no value, or undefined for another type. */
function textOf(value: unknown): string | undefined {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value.trim() : undefined;
}

/** The frontmatter as a mapping, or undefined when it is not one. */
function readMapping(yaml: string): Record<string, unknown> | undefined {
  try {
    const data: unknown = parse(yaml);
    return typeof data === 'object' && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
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
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** Globs of a string or a list of strings. Anything else gives none. */
function parseGlobs(value: unknown): string[] {
  const values: unknown[] = Array.isArray(value) ? value : [value];
  return values.every((item) => typeof item === 'string') ? values.flatMap(splitGlobs) : [];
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
      const description =
        frontmatter.description || extractDescription(frontmatter.body, entryName);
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
            warnings: frontmatter.warnings,
          },
        },
      ];
    }

    return parseMarkdownSections(content);
  },
};
