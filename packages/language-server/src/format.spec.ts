import { describe, expect, it } from 'vitest';
import { formatEdits } from './format.js';

const CLEAN = '@meta {\n  id: "a"\n  syntax: "1.0.0"\n}\n';

describe('formatEdits', () => {
  it('replaces the whole document with the canonical form', () => {
    expect(formatEdits('@meta{id:"a" syntax:"1.0.0"}\n# end', 'a.prs')).toEqual([
      {
        range: { start: { line: 0, character: 0 }, end: { line: 1, character: 5 } },
        newText: `${CLEAN}# end\n`,
      },
    ]);
  });

  it('gives no edit for a canonical document, also with CRLF', () => {
    expect(formatEdits(CLEAN, 'a.prs')).toEqual([]);
    expect(formatEdits(CLEAN.replaceAll('\n', '\r\n'), 'a.prs')).toEqual([]);
  });

  it('does not format a file with errors', () => {
    expect(formatEdits('@meta {', 'a.prs')).toEqual([]);
  });
});
