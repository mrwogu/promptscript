import { describe, it, expect } from 'vitest';
import type { FileReport, MultiImportResult } from '@promptscript/importer';
import { assertCompleteImport } from '../import-result.js';

function result(perFileReports: FileReport[], warnings: string[] = []): MultiImportResult {
  return {
    files: new Map(),
    perFileReports,
    deduplicatedCount: 0,
    scopedRules: [],
    overallConfidence: 1,
    warnings,
  };
}

function report(file: string, sectionCount: number, pointsTo?: string[]): FileReport {
  return { file, sectionCount, confidence: 1, pointsTo };
}

describe('assertCompleteImport', () => {
  it('accepts a pointer next to a file with sections', () => {
    const imported = result([report('CLAUDE.md', 0, ['AGENTS.md']), report('AGENTS.md', 2)]);

    expect(() => assertCompleteImport(imported, 2)).not.toThrow();
  });

  it('names the files that only reference each other', () => {
    const imported = result([
      report('CLAUDE.md', 0, ['AGENTS.md']),
      report('AGENTS.md', 0, ['CLAUDE.md']),
    ]);

    expect(() => assertCompleteImport(imported, 2)).toThrow(
      'CLAUDE.md, AGENTS.md only reference each other, so there are no rules to import.'
    );
  });

  it('reports the warnings when a file is missing', () => {
    const imported = result([], ['Could not import CLAUDE.md: unreadable']);

    expect(() => assertCompleteImport(imported, 1)).toThrow(
      'Not all selected instruction files could be imported. Could not import CLAUDE.md: unreadable'
    );
  });

  it('accepts an empty file next to a file with sections', () => {
    const empty = { ...report('base.mdc', 0), empty: true };

    expect(() => assertCompleteImport(result([empty, report('AGENTS.md', 2)]), 2)).not.toThrow();
  });

  it('rejects a file without sections that points nowhere', () => {
    const imported = result([report('CLAUDE.md', 0), report('AGENTS.md', 2)]);

    expect(() => assertCompleteImport(imported, 2)).toThrow(
      /^Not all selected instruction files could be imported\.$/
    );
  });
});
