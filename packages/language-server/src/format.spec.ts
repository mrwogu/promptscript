import { formatSource } from '@promptscript/parser';
import { describe, expect, it, vi } from 'vitest';
import { formatEdits } from './format.js';

vi.mock('@promptscript/parser', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@promptscript/parser')>();
  return { ...actual, formatSource: vi.fn(actual.formatSource) };
});

const CLEAN = '@meta {\n  id: "a"\n  syntax: "1.0.0"\n}\n';

describe('formatEdits', () => {
  it('replaces the whole document with the canonical form', () => {
    expect(formatEdits('@meta{id:"a" syntax:"1.0.0"}\n# end', 'a.prs').edits).toEqual([
      {
        range: { start: { line: 0, character: 0 }, end: { line: 1, character: 5 } },
        newText: `${CLEAN}# end\n`,
      },
    ]);
  });

  it('gives no edit for a canonical document, also with CRLF', () => {
    expect(formatEdits(CLEAN, 'a.prs')).toEqual({ edits: [] });
    expect(formatEdits(CLEAN.replaceAll('\n', '\r\n'), 'a.prs')).toEqual({ edits: [] });
  });

  it('says nothing about a file with syntax errors, which the diagnostics show', () => {
    expect(formatEdits('@meta {', 'a.prs')).toEqual({ edits: [], broken: true });
  });

  it('says why output with another meaning is not used', () => {
    vi.mocked(formatSource).mockReturnValueOnce({ ok: false, problem: 'changed' });

    expect(formatEdits(CLEAN, 'a.prs').refusal).toContain('would not mean the same');
  });

  it('says where a value would get lost', () => {
    expect(formatEdits('@meta{id:"keep" id:"replace"}', 'a.prs')).toEqual({
      edits: [],
      refusal: expect.stringContaining('line 1, column'),
    });
  });
});
