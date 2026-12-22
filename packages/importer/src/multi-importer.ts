import { basename, resolve } from 'node:path';
import type { ScoredSection } from './confidence.js';
import { stripImportedReferences } from './file-references.js';
import { importContent, readInstructionFile } from './importer.js';
import { mergeSections, moveLosingIdentities, type SourcedSection } from './merger.js';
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
}

export async function importMultipleFiles(
  filePaths: string[],
  options: MultiImportOptions
): Promise<MultiImportResult> {
  const allSections: SourcedSection[] = [];
  const perFileReports: FileReport[] = [];
  const warnings: string[] = [];
  const sectionPaths = new Map<SourcedSection, string>();
  const references: string[] = [];

  const sources = await Promise.allSettled(
    filePaths.map((filePath) => readInstructionFile(filePath))
  );
  const importedPaths = collectImportablePaths(filePaths, sources);

  for (const [index, filePath] of filePaths.entries()) {
    try {
      const read = sources[index]!;
      if (read.status === 'rejected') throw read.reason;
      const stripped = stripImportedReferences(read.value, filePath, importedPaths);
      references.push(...stripped.references);
      if (stripped.isPointer) {
        perFileReports.push({
          file: filePath,
          sectionCount: 0,
          confidence: 1,
          pointsTo: stripped.references,
        });
        continue;
      }
      const result = importContent(stripped.content, filePath);
      const source = basename(filePath);
      const sections = dropEmptied(result.sections, stripped.references);
      for (const section of sections) {
        const sourced = { ...section, source };
        sectionPaths.set(sourced, resolve(filePath));
        allSections.push(sourced);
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
    };
  }

  const referenced = new Set(
    allSections.filter((section) => references.includes(sectionPaths.get(section)!))
  );
  const mergeResult = mergeSections(moveLosingIdentities(allSections, referenced));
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
  };
}

/**
 * A reference may only be removed when the text of its target reaches the output. Headings are
 * never written and neither are guards, so such a file is still loaded through the reference.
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

/** A section that held only a reference would be written as an empty block. */
function dropEmptied(sections: ScoredSection[], references: string[]): ScoredSection[] {
  if (references.length === 0) return sections;
  return sections.filter(
    (section) => section.targetBlock === 'guards' || section.content.trim() !== ''
  );
}

function emitEmptyProject(options: MultiImportOptions): string {
  return `@meta {\n  id: ${JSON.stringify(options.projectName)}\n  syntax: "${options.syntaxVersion ?? '1.0.0'}"\n}\n\n@identity {\n  """\n  [No content could be imported. Edit this file manually.]\n  """\n}\n`;
}
