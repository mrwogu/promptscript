import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { stripImportedReferences } from './file-references.js';
import { importContent } from './importer.js';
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
}

export async function importMultipleFiles(
  filePaths: string[],
  options: MultiImportOptions
): Promise<MultiImportResult> {
  const allSections: SourcedSection[] = [];
  const perFileReports: FileReport[] = [];
  const warnings: string[] = [];

  const sources = await Promise.allSettled(
    filePaths.map((filePath) => readFile(filePath, 'utf-8'))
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
        continue;
      }
      const result = importContent(stripped.content, filePath);
      const source = basename(filePath);
      for (const section of result.sections) {
        allSections.push({ ...section, source });
      }
      perFileReports.push({
        file: filePath,
        sectionCount: result.sections.length,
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

  const mergeResult = mergeSections(allSections);
  const files = emitModularFiles(mergeResult.merged, options);

  return {
    files,
    perFileReports,
    deduplicatedCount: mergeResult.deduplicatedCount,
    overallConfidence: mergeResult.overallConfidence,
    warnings,
  };
}

/** A reference to a file that cannot be imported must stay, so only readable files count. */
function collectImportablePaths(
  filePaths: string[],
  sources: PromiseSettledResult<string>[]
): Set<string> {
  const readable = filePaths.filter((_, index) => {
    const source = sources[index]!;
    return source.status === 'fulfilled' && source.value.trim() !== '';
  });
  return new Set(readable.map((filePath) => resolve(filePath)));
}

function emitEmptyProject(options: MultiImportOptions): string {
  return `@meta {\n  id: "${options.projectName}"\n  syntax: "${options.syntaxVersion ?? '1.0.0'}"\n}\n\n@identity {\n  """\n  [No content could be imported. Edit this file manually.]\n  """\n}\n`;
}
