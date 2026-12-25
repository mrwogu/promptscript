import { describe, it, expect } from 'vitest';
import { editGuard, isUneditedGeneratedFile } from '../utils/markers.js';

const MARKER = '# promptscript-generated: static | source: a.prs | target: codex';
const BODY = 'max_threads = 4\n';
const FILE = `${MARKER}\n${editGuard(BODY)}\n${BODY}`;

describe('edit guard of a generated file', () => {
  it('should accept the file as written, also with CRLF and a BOM', () => {
    expect(isUneditedGeneratedFile(FILE)).toBe(true);
    expect(isUneditedGeneratedFile(`\uFEFF${FILE.replaceAll('\n', '\r\n')}`)).toBe(true);
  });

  it('should refuse an added line, a changed value and a missing header', () => {
    expect(isUneditedGeneratedFile(`${FILE}model = "x"\n`)).toBe(false);
    expect(isUneditedGeneratedFile(FILE.replace('= 4', '= 8'))).toBe(false);
    expect(isUneditedGeneratedFile(`${MARKER}\n${BODY}`)).toBe(false);
    expect(isUneditedGeneratedFile(BODY)).toBe(false);
  });
});
