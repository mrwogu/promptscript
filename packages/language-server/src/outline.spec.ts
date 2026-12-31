import { SymbolKind, type DocumentSymbol } from 'vscode-languageserver';
import { describe, expect, it } from 'vitest';
import { clampSymbols, outline } from './outline.js';

const TEXT = `@meta {
  id: "a"
  syntax: "1.5.0"
}

@use ./other

# about the skills
@skills {
  review: {
    content: "x"
  }
  "test it": { content: "y" }
}

# commands
@commands {
  "/a": "x"
}
@identity {
  """
  Hi
  """
}
@extend standards.code {
  style: ["b"]
}
`;

const shape = (symbols: DocumentSymbol[]): unknown[] =>
  symbols.map(({ name, range, children }) => [
    name,
    range.start.line,
    range.end.line,
    ...(children?.length ? [shape(children)] : []),
  ]);

describe('outline', () => {
  it('lists the blocks and the entries of named definitions', () => {
    const { symbols, complete } = outline(TEXT, 'a.prs');

    expect(complete).toBe(true);
    expect(shape(symbols)).toEqual([
      ['@meta', 0, 3],
      [
        '@skills',
        8,
        13,
        [
          ['review', 9, 11],
          ['test it', 12, 13],
        ],
      ],
      ['@commands', 16, 18, [['/a', 17, 18]]],
      ['@identity', 19, 23],
      ['@extend standards.code', 24, 26],
    ]);
  });

  it('selects the name inside the range', () => {
    const [meta] = outline(TEXT, 'a.prs').symbols;

    expect(meta).toMatchObject({
      kind: SymbolKind.Module,
      selectionRange: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } },
    });
  });

  it('keeps a range around the name when two blocks share a line', () => {
    const { symbols } = outline('@identity { a: "x" } @context { b: "y" }', 'a.prs');

    expect(symbols.map((symbol) => symbol.range.start.character)).toEqual([0, 21]);
    expect(symbols[0]!.range.end.character).toBe(21);
  });

  it('names an override', () => {
    const { symbols } = outline('@override standards {\n  a: ["b"]\n}\n', 'a.prs');

    expect(symbols.map((symbol) => symbol.name)).toEqual(['@override standards']);
  });

  it('shows what it can of a broken file and says so', () => {
    expect(outline('@identity {\n  "a"\n}\n@standards {', 'a.prs').complete).toBe(false);
  });

  it('is empty when there is no tree at all', () => {
    expect(outline('@meta {\n  id: "', 'a.prs')).toEqual({ symbols: [], complete: false });
  });

  it('outlines a file with very many entries in linear time', { timeout: 120_000 }, () => {
    // A fixed limit would measure the runner, so two sizes are compared
    const time = (count: number): number => {
      const entries = Array.from({ length: count }, (_, i) => `  s${i}: "x"`).join('\n');
      const text = `@skills {\n${entries}\n}\n@identity {\n  a: "b"\n}\n`;
      const runs = [0, 1].map(() => {
        const started = performance.now();
        const { symbols } = outline(text, 'a.prs');
        const passed = performance.now() - started;
        expect(symbols[0]?.children).toHaveLength(count);
        return passed;
      });
      return Math.min(...runs);
    };

    // Four times the entries: about 4 when linear, about 16 when quadratic
    expect(time(60_000) / time(15_000)).toBeLessThan(10);
  });

  it('shows no entry without a name and ends a block before an import', () => {
    const { symbols } = outline('@inherit ./base\n@skills {\n  "": "x"\n  a: "y"\n}\n', 'a.prs');

    expect(symbols[0]?.children?.map((child) => child.name)).toEqual(['a']);
  });

  it('clamps a symbol without children', () => {
    const at = { start: { line: 3, character: 0 }, end: { line: 3, character: 9 } };
    const symbol = { name: 'a', kind: SymbolKind.Field, range: at, selectionRange: at };

    expect(clampSymbols([symbol], ['ab'])[0]?.range.end).toEqual({ line: 0, character: 2 });
  });
});
