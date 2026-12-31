import { createBlockBody, createValueNode } from '../canonical-ast.js';
import type { Block, BlockContent, BlockEntry, SourceLocation, Value } from '../types/index.js';

export const at = (line: number, file = 'p.prs'): SourceLocation => ({ file, line, column: 1 });

/** A list item with the line at which it is written. */
export type Item = [value: Value, line: number];

export const listOf = (items: Item[]): BlockEntry[] =>
  items.map(([value, line]) => ({
    type: 'ListEntry',
    value: createValueNode(value, at(line)),
    loc: at(line),
  }));

export const fieldOf = (name: string, value: Value, line: number): BlockEntry => ({
  type: 'FieldEntry',
  name,
  value: createValueNode(value, at(line)),
  loc: at(line),
});

export const textOf = (text: string, line: number): BlockEntry => ({
  type: 'TextEntry',
  text,
  loc: at(line),
});

export function block(entries: BlockEntry[], name = 's'): Block {
  const content: BlockContent = { type: 'ObjectContent', properties: {}, loc: at(1) };
  return {
    type: 'Block',
    name,
    content,
    canonicalBody: createBlockBody(entries, at(1)),
    loc: at(1),
  };
}
