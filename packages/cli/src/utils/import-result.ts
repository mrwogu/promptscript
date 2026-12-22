import type { MultiImportResult } from '@promptscript/importer';

/**
 * Check that every selected instruction file was imported. A file that only points at another
 * selected file (`@AGENTS.md`) has no sections of its own, but at least one file must have some.
 * @throws Error with the importer warnings when a file is missing or empty.
 */
export function assertCompleteImport(result: MultiImportResult, selectedCount: number): void {
  const { perFileReports, warnings } = result;
  const complete =
    perFileReports.length === selectedCount &&
    perFileReports.every((report) => report.sectionCount > 0 || report.pointsTo !== undefined) &&
    perFileReports.some((report) => report.sectionCount > 0);
  if (complete) return;
  const details = warnings.length > 0 ? ` ${warnings.join(' ')}` : '';
  throw new Error(`Not all selected instruction files could be imported.${details}`);
}
