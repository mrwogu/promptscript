import { basename, resolve } from 'node:path';
import type { ScoredSection } from './confidence.js';
import { stripImportedReferences } from './file-references.js';
import { importContent, readInstructionFile } from './importer.js';
import { mergeSections, type SourcedSection } from './merger.js';
import { emitModularFiles, type ModularEmitOptions } from './emitter.js';

export type MultiImportOptions = ModularEmitOptions;

export interface FileReport {
  file: string;
  sectionCount: number;
  confidence: number;
  /**
   * Set when the file only references other files of the same import (`@AGENTS.md`), so it
   * has no sections of its own. Holds the paths of those files.
   */
  pointsTo?: string[];
}

export interface MultiImportResult {
  files: Map<string, string>;
  perFileReports: FileReport[];
  deduplicatedCount: number;
  overallConfidence: number;
  warnings: string[];
  /** The `@guards` entries with their source files. */
  scopedRules: { name: string; file: string }[];
}

export async function importMultipleFiles(
  filePaths: string[],
  options: MultiImportOptions
): Promise<MultiImportResult> {
  const allSections: SourcedSection[] = [];
  const perFileReports: FileReport[] = [];
  const warnings: string[] = [];

  const sources = await Promise.allSettled(
    filePaths.map((filePath) => readInstructionFile(filePath))
  );
  const importedPaths = collectImportablePaths(filePaths, sources);

  for (const [index, filePath] of filePaths.entries()) {
    try {
      const read = sources[index]!;
      if (read.status === 'rejected') throw read.reason;
      const stripped = stripImportedReferences(read.value, filePath, importedPaths);
      if (stripped.isPointer) {
        perFileReports.push({
          file: filePath,
          sectionCount: 0,
          confidence: 1,
          pointsTo: stripped.references,
        });
        warnings.push(...lostHeadingWarnings(filePath, stripped.lostHeadings));
        continue;
      }
      const result = importContent(stripped.content, filePath);
      const source = basename(filePath);
      const { sections, emptied } = dropEmptied(result.sections, stripped.references);
      warnings.push(...lostHeadingWarnings(filePath, emptied));
      for (const section of sections) {
        allSections.push({ ...section, source, path: filePath });
      }
      perFileReports.push({
        file: filePath,
        sectionCount: sections.length,
        confidence: result.totalConfidence,
      });
      warnings.push(...result.warnings);
    } catch (error) {
      warnings.push(
        `Could not import ${filePath}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  if (allSections.length === 0) {
    return {
      files: new Map([['project.prs', emitEmptyProject(options)]]),
      perFileReports,
      deduplicatedCount: 0,
      overallConfidence: 0,
      warnings,
      scopedRules: [],
    };
  }

  const mergeResult = mergeSections(allSections);
  const files = emitModularFiles(mergeResult.merged, {
    ...options,
    onReplacedQuotes: (block, file) => {
      const sources = [...new Set(mergeResult.merged.get(block)!.sources)].join(', ');
      warnings.push(
        `@${block} in ${file} held three or more double quotes in a row. ` +
          `They were written as single quotes, check that block. Sources: ${sources}`
      );
    },
  });

  return {
    files,
    perFileReports,
    deduplicatedCount: mergeResult.deduplicatedCount,
    overallConfidence: mergeResult.overallConfidence,
    warnings,
    scopedRules: allSections
      .filter((section) => section.targetBlock === 'guards')
      .map((section) => ({
        name: String(section.metadata?.['entryName'] ?? section.heading),
        file: section.path!,
      })),
  };
}

/**
 * A reference may only be removed when the text of its target is always loaded in the output.
 * Headings are never written and guards load only for matching paths.
 */
function collectImportablePaths(
  filePaths: string[],
  sources: PromiseSettledResult<string>[]
): Set<string> {
  const importable = filePaths.filter((filePath, index) => {
    const source = sources[index]!;
    if (source.status === 'rejected' || source.value.trim() === '') return false;
    const { sections } = importContent(source.value, filePath);
    return (
      sections.some((section) => section.content.trim() !== '') &&
      sections.every((section) => section.targetBlock !== 'guards')
    );
  });
  return new Set(importable.map((filePath) => resolve(filePath)));
}

function lostHeadingWarnings(filePath: string, headings: string[]): string[] {
  const texts = headings.map((heading) => JSON.stringify(heading)).join(', ');
  return headings.length > 0 ? [`${filePath}: heading text was not imported: ${texts}`] : [];
}

/** A section that held only a reference has nothing to write and must not count. */
function dropEmptied(
  sections: ScoredSection[],
  references: string[]
): { sections: ScoredSection[]; emptied: string[] } {
  if (references.length === 0) return { sections, emptied: [] };
  const isEmpty = (section: ScoredSection): boolean =>
    section.targetBlock !== 'guards' && section.content.trim() === '';
  return {
    sections: sections.filter((section) => !isEmpty(section)),
    emptied: sections
      .filter((section) => isEmpty(section) && section.headingLine)
      .map((s) => s.heading),
  };
}

function emitEmptyProject(options: MultiImportOptions): string {
  return `@meta {\n  id: ${JSON.stringify(options.projectName)}\n  syntax: "${options.syntaxVersion ?? '1.0.0'}"\n}\n\n@identity {\n  """\n  [No content could be imported. Edit this file manually.]\n  """\n}\n`;
}
