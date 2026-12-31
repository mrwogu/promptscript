import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatSource } from '../format.js';

const printOverride = vi.hoisted(() => ({ output: undefined as string | undefined }));

vi.mock('../printer.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../printer.js')>();
  return {
    ...actual,
    printProgram: (...args: Parameters<typeof actual.printProgram>): string =>
      printOverride.output ?? actual.printProgram(...args),
  };
});

const MESSY = '@meta{id:"a" syntax:"1.0.0"}\n\n\n@identity{\n"""\nHi\n"""\n}';
const CLEAN = '@meta {\n  id: "a"\n  syntax: "1.0.0"\n}\n\n@identity {\n  """\n    Hi\n  """\n}\n';

describe('formatSource', () => {
  afterEach(() => {
    printOverride.output = undefined;
  });

  it('prints the canonical form', () => {
    expect(formatSource(MESSY)).toEqual({ ok: true, formatted: CLEAN });
  });

  it('returns a canonical source as it is', () => {
    expect(formatSource(CLEAN)).toEqual({ ok: true, formatted: CLEAN });
  });

  it('keeps the byte order mark', () => {
    expect(formatSource(`\uFEFF${MESSY}`)).toEqual({ ok: true, formatted: `\uFEFF${CLEAN}` });
  });

  it('does not format a source with errors', () => {
    const result = formatSource('@meta {', 'a.prs');

    expect(result).toMatchObject({ ok: false, problem: 'syntax' });
    expect(result.ok === false && result.problem === 'syntax' && result.errors[0]?.location).toEqual(
      expect.objectContaining({ file: 'a.prs' })
    );
  });

  it('refuses output that does not parse', () => {
    printOverride.output = '@meta {{{ garbage';

    expect(formatSource(MESSY)).toEqual({ ok: false, problem: 'unparseable' });
  });

  it('refuses output that parses to a different program', () => {
    printOverride.output = '@meta {\n  id: "a"\n  syntax: "1.0.0"\n}\n@identity {\n  x: 1\n}\n';

    expect(formatSource(MESSY)).toEqual({ ok: false, problem: 'changed' });
  });

  it('refuses output that adds a syntax feature', () => {
    printOverride.output = '@identity {\n  a: ${A}\n}\n';

    expect(formatSource('@identity { a: "${A}" }')).toEqual({ ok: false, problem: 'changed' });
  });
});
