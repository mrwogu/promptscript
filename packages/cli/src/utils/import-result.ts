import type { MultiImportResult } from '@promptscript/importer';

/**
 * Check that every selected instruction file was imported. A file that only points at another
 * selected file (`@AGENTS.md`) has no sections of its own, but at least one file must have some.
 * @throws Error with the reason when a file is missing or empty, or no file has rules.
 */
export function assertCompleteImport(result: MultiImportResult, selectedCount: number): void {
  const { perFileReports, warnings } = result;
  const complete =
    perFileReports.length === selectedCount &&
    perFileReports.every(
      (report) => report.sectionCount > 0 || report.pointsTo !== undefined || report.empty
    ) &&
    perFileReports.some((report) => report.sectionCount > 0);
  if (complete) return;
  const reasons = [...warnings];
  if (perFileReports.length > 0 && perFileReports.every((report) => report.pointsTo)) {
    const files = perFileReports.map((report) => report.file).join(', ');
    reasons.unshift(`${files} only reference each other, so there are no rules to import.`);
  }
  const details = reasons.map((reason) => ` ${reason}`).join('');
  throw new Error(`Not all selected instruction files could be imported.${details}`);
}
