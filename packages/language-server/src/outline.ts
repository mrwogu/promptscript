import { getCanonicalBlockName, type BaseNode, type Program } from '@promptscript/core';
import { parse } from '@promptscript/parser';
import { SymbolKind, type DocumentSymbol, type Position, type Range } from 'vscode-languageserver';
import { splitLines, toRange } from './range.js';

/** Blocks whose entries are shown below them. */
const BLOCKS_WITH_ENTRIES: ReadonlySet<string> = new Set([
  'skills',
  'agents',
  'shortcuts',
  'guards',
  'prompts',
]);

export interface Outline {
  symbols: DocumentSymbol[];
  /** False when the text has errors, so parts of the outline can be missing. */
  complete: boolean;
}

interface Entry {
  name: string;
  node: BaseNode;
}

interface Declaration {
  name: string;
  node: BaseNode;
  entries: Entry[];
}

function isBefore(left: Position, right: Position): boolean {
  return left.line < right.line || (left.line === right.line && left.character < right.character);
}

/** The first of the sorted positions behind `start`. A file can have thousands of them. */
function firstAfter(positions: readonly Position[], start: Position): Position | undefined {
  let low = 0;
  let high = positions.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (isBefore(start, positions[middle]!)) high = middle;
    else low = middle + 1;
  }
  return positions[low];
}

/** Move the positions of an older text into the given one. */
export function clampSymbols(
  symbols: readonly DocumentSymbol[],
  lines: readonly string[]
): DocumentSymbol[] {
  const clamp = ({ line, character }: Position): Position => {
    const last = lines.length - 1;
    if (line > last) return { line: last, character: lines[last]!.length };
    return { line, character: Math.min(character, lines[line]!.length) };
  };
  const clampRange = ({ start, end }: Range): Range => ({ start: clamp(start), end: clamp(end) });
  return symbols.map((symbol) => ({
    ...symbol,
    range: clampRange(symbol.range),
    selectionRange: clampRange(symbol.selectionRange),
    children: clampSymbols(symbol.children ?? [], lines),
  }));
}

/**
 * From the start of a declaration to the next one, without the empty lines and
 * comments in between. The parser gives no end position yet.
 */
function extent(start: Range, next: Position | undefined, lines: readonly string[]): Range {
  let line = next ? next.line : lines.length - 1;
  let character = next ? next.character : lines[line]!.length;
  while (line > start.start.line && /^\s*(?:#.*)?$/.test(lines[line]!.slice(0, character))) {
    line--;
    character = lines[line]!.length;
  }
  // The range has to hold the selection
  const least = line === start.end.line ? start.end.character : 0;
  return { start: start.start, end: { line, character: Math.max(character, least) } };
}

function toSymbols(
  declarations: readonly Declaration[],
  boundaries: readonly Position[],
  limit: Position | undefined,
  kind: SymbolKind,
  lines: readonly string[]
): DocumentSymbol[] {
  return declarations.map(({ name, node, entries }) => {
    const selectionRange = toRange(node.loc, lines);
    const next = firstAfter(boundaries, selectionRange.start) ?? limit;
    const range = extent(selectionRange, next, lines);
    const children = entries.map((entry) => ({ ...entry, entries: [] }));
    const starts = children.map((child) => toRange(child.node.loc, lines).start);
    return {
      name,
      kind,
      range,
      selectionRange,
      children: toSymbols(children, starts, range.end, SymbolKind.Field, lines),
    };
  });
}

function entriesOf(blockName: string, block: Program['blocks'][number]): Entry[] {
  if (!BLOCKS_WITH_ENTRIES.has(getCanonicalBlockName(blockName))) return [];
  return block.canonicalBody!.entries.flatMap((entry) =>
    // The outline cannot show an empty name
    entry.type === 'FieldEntry' && entry.name ? [{ name: entry.name, node: entry }] : []
  );
}

function declarationsOf(ast: Program): Declaration[] {
  const plain = (name: string, node: BaseNode): Declaration => ({ name, node, entries: [] });
  return [
    ...(ast.meta ? [plain('@meta', ast.meta)] : []),
    ...ast.blocks.map((block) => ({
      name: `@${block.name}`,
      node: block,
      entries: entriesOf(block.name, block),
    })),
    ...ast.extends.map((block) => plain(`@extend ${block.targetPath}`, block)),
    ...ast.overrides!.map((block) => plain(`@override ${block.targetPath}`, block)),
  ];
}

/** The blocks of a file, and the entries of the blocks of named definitions. */
export function outline(text: string, fileName: string): Outline {
  const lines = splitLines(text);
  const { ast, errors } = parse(text, { filename: fileName, tolerant: true });
  const complete = errors.length === 0;
  if (!ast) return { symbols: [], complete };

  const declarations = declarationsOf(ast);
  // Imports are not shown, but they also end the declaration before them
  const boundaries = [
    ...declarations.map(({ node }) => node),
    ...ast.uses,
    ...(ast.inherit ? [ast.inherit] : []),
  ]
    .map((node) => toRange(node.loc, lines).start)
    .sort((a, b) => a.line - b.line || a.character - b.character);
  declarations.sort((a, b) => a.node.loc.line - b.node.loc.line);

  return {
    symbols: toSymbols(declarations, boundaries, undefined, SymbolKind.Module, lines),
    complete,
  };
}
