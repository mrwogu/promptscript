import { basename, resolve } from 'node:path';
import type { ScoredSection } from './confidence.js';
import { stripImportedReferences } from './file-references.js';
import {
  importContent,
  isLowConfidence,
  readInstructionFile,
  type LowConfidence,
} from './importer.js';
import { mergeSections, type SourcedSection } from './merger.js';
import { emitModularFiles, type ModularEmitOptions } from './emitter.js';

export interface MultiImportOptions extends ModularEmitOptions {
  /** The only targets which get a rule file of rulesync, by its path. The others go to all. */
  onlyFor?: Readonly<Record<string, readonly string[]>>;
}

export interface FileReport {
  file: string;
  sectionCount: number;
  confidence: number;
  /**
   * Set when the file only references other files of the same import (`@AGENTS.md`), so it
   * has no sections of its own. Holds the paths of those files.
   */
  pointsTo?: string[];
  /** Set when the file has frontmatter and no text, so there is nothing to import. */
  empty?: boolean;
  /** The sections under 50%, each with its text in the warnings of the result. */
  lowConfidence?: LowConfidence[];
}

export interface MultiImportResult {
  files: Map<string, string>;
  perFileReports: FileReport[];
  deduplicatedCount: number;
  overallConfidence: number;
  warnings: string[];
  /** The `@guards` entries with their source files. */
  scopedRules: { name: string; file: string; onlyFor?: readonly string[] }[];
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
  const { onlyFor = {} } = options;
  const importedPaths = collectImportablePaths(filePaths, sources, onlyFor);

  for (const [index, filePath] of filePaths.entries()) {
    try {
      const read = sources[index]!;
      if (read.status === 'rejected') throw read.reason;
      const file = importSource(read.value, filePath, importedPaths, onlyFor[filePath]);
      allSections.push(...file.sections);
      perFileReports.push(file.report);
      warnings.push(...file.warnings);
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

  const mergeResult = mergeSections(allSections, options.blockFor);
  const files = emitModularFiles(mergeResult.merged, options);

  return {
    files,
    perFileReports,
    deduplicatedCount: mergeResult.deduplicatedCount,
    overallConfidence: mergeResult.overallConfidence,
    warnings,
    scopedRules: allSections
      .filter((section) => section.targetBlock === 'guards')
      .map((section) => ({
        name: section.heading,
        file: section.path!,
        ...(onlyFor[section.path!] && { onlyFor: onlyFor[section.path!]! }),
      })),
  };
}

/** The sections of one file, without its references to other imported files. */
function importSource(
  content: string,
  filePath: string,
  importedPaths: ReadonlySet<string>,
  targets?: readonly string[]
): { sections: SourcedSection[]; report: FileReport; warnings: string[] } {
  const options = targets ? { onlyFor: targets } : {};
  const stripped = stripImportedReferences(content, filePath, importedPaths);
  const before =
    stripped.references.length > 0 ? importContent(content, filePath, options).sections : [];
  // A scoped rule is imported also without text of its own, because it has a scope
  if (stripped.isPointer && !before.some((section) => section.targetBlock === 'guards')) {
    return {
      sections: [],
      report: { file: filePath, sectionCount: 0, confidence: 1, pointsTo: stripped.references },
      warnings: lostHeadingWarnings(filePath, stripped.lostHeadings),
    };
  }
  const result = importContent(stripped.content, filePath, options);
  const { sections, emptied } =
    stripped.references.length > 0
      ? dropEmptied(result.sections, before)
      : { sections: result.sections, emptied: [] };
  const source = basename(filePath);
  // Both lists have the sections in the same order
  const low = result.sections.filter(isLowConfidence);
  const isKept = (_low: LowConfidence, index: number): boolean => sections.includes(low[index]!);
  const lowConfidence = result.lowConfidence.filter(isKept);
  const warnings = [...result.warnings];
  for (const { warning } of result.lowConfidence.filter((entry, i) => !isKept(entry, i))) {
    warnings.splice(warnings.indexOf(warning), 1);
  }
  return {
    sections: sections.map((section) => ({ ...section, source, path: filePath })),
    report: {
      file: filePath,
      sectionCount: sections.length,
      confidence: result.totalConfidence,
      ...(result.sections.length === 0 && { empty: true }),
      ...(lowConfidence.length > 0 && { lowConfidence }),
    },
    warnings: [...lostHeadingWarnings(filePath, emptied), ...warnings],
  };
}

/**
 * A reference may only be removed when the text of its target is always loaded in the output.
 * Headings are never written and guards load only for matching paths.
 */
function collectImportablePaths(
  filePaths: string[],
  sources: PromiseSettledResult<string>[],
  onlyFor: Readonly<Record<string, readonly string[]>>
): Set<string> {
  const importable = filePaths.filter((filePath, index) => {
    const source = sources[index]!;
    if (source.status === 'rejected' || source.value.trim() === '') return false;
    // It becomes an entry, which is not always loaded
    if (onlyFor[filePath]) return false;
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

/**
 * A section that held only a reference has nothing to write and must not count. Its heading is
 * reported. `before` holds the sections of the same file with its references.
 */
function dropEmptied(
  sections: ScoredSection[],
  before: ScoredSection[]
): { sections: ScoredSection[]; emptied: string[] } {
  // A reference line is never a heading, so both lists have the same headings in order
  const headed = before.filter((section) => section.heading !== '');
  let index = 0;
  const emptiedByReference = new Set(
    sections.filter((section) => {
      const original = section.heading === '' ? undefined : headed[index++];
      return (
        section.targetBlock !== 'guards' &&
        section.content.trim() === '' &&
        original?.content.trim() !== ''
      );
    })
  );
  return {
    sections: sections.filter((section) => !emptiedByReference.has(section)),
    emptied: [...emptiedByReference].filter((s) => s.headingLine).map((s) => s.heading),
  };
}

function emitEmptyProject(options: MultiImportOptions): string {
  return `@meta {\n  id: ${JSON.stringify(options.projectName)}\n  syntax: "${options.syntaxVersion ?? '1.0.0'}"\n}\n\n@identity {\n  """\n  [No content could be imported. Edit this file manually.]\n  """\n}\n`;
}
