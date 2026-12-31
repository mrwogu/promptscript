import type { CstNode, IToken } from 'chevrotain';
import { textBlockStart } from './grammar/text-block-value.js';

/**
 * A part of the source. Both ends are 0-based offsets in UTF-16 code units, as the index of a
 * JavaScript string, and `end` is not included. They count a byte order mark and each character
 * of a CRLF.
 */
export interface OffsetRange {
  readonly start: number;
  readonly end: number;
}

/** The places of a node and of its parts. Parts which the source does not have are left out. */
export interface NodeRanges {
  /** The whole node, with its quotes or brackets. */
  readonly full: OffsetRange;
  /** Name of a block, field, argument or parameter, or the target of `@extend` and `@override`. */
  readonly name?: OffsetRange;
  /** The path of `@inherit` and `@use`. */
  readonly path?: OffsetRange;
  /** The alias behind `as`. */
  readonly alias?: OffsetRange;
  /** Value of a field, argument or list item, type of a parameter, title of `@header`. */
  readonly value?: OffsetRange;
  /** Default behind `=`. */
  readonly defaultValue?: OffsetRange;
  /** The body of a block with its braces. */
  readonly body?: OffsetRange;
}

const KEYS = ['Identifier', 'StringLiteral', 'StringType', 'NumberType', 'BooleanType'];
const EMPTY: OffsetRange = { start: Infinity, end: -Infinity };

const tokenRange = ({ startOffset, endOffset }: IToken): OffsetRange => ({
  start: startOffset,
  end: endOffset! + 1,
});

/** Leave out the parts which are not there. */
function present(parts: Record<string, OffsetRange | undefined>): Partial<NodeRanges> {
  return Object.fromEntries(
    Object.entries(parts).filter(([, range]) => range && range.end >= range.start)
  );
}

/** The ranges of all nodes of a syntax tree, by the offset in the `loc` of the node. */
export function collectRanges(cst: CstNode): Map<number, NodeRanges> {
  const ranges = new Map<number, NodeRanges>();

  const read = (node: CstNode): OffsetRange => {
    const { name, children } = node;
    const parts: Record<string, OffsetRange[]> = {};
    let full = EMPTY;
    for (const [key, elements] of Object.entries(children)) {
      parts[key] = elements.map((element) => {
        const range = 'children' in element ? read(element) : tokenRange(element);
        full = { start: Math.min(full.start, range.start), end: Math.max(full.end, range.end) };
        return range;
      });
    }
    const first = (key: string): OffsetRange | undefined => parts[key]?.[0];

    switch (name) {
      case 'metaBlock':
      case 'block':
      case 'extendBlock':
      case 'overrideBlock': {
        const brace = (children['LBrace'] as IToken[] | undefined)?.[0];
        const body = brace?.image === '{' ? { start: brace.startOffset, end: full.end } : undefined;
        const target = first('dotPath') ?? first('Meta') ?? first('Identifier');
        ranges.set(full.start, { full, ...present({ name: target, body }) });
        break;
      }
      case 'inheritDecl':
      case 'useDecl':
      case 'inlineUse':
        ranges.set(full.start, {
          full,
          ...present({ path: first('pathRef'), alias: first('Identifier') }),
        });
        break;
      case 'field':
      case 'paramArg':
      case 'paramDef': {
        const key = KEYS.map(first).find(Boolean);
        const [value, second] = [...(parts['paramType'] ?? []), ...(parts['value'] ?? [])];
        ranges.set(full.start, { full, ...present({ name: key, value, defaultValue: second }) });
        const mark = first('Bang');
        if (mark) ranges.set(mark.start, { full: mark });
        break;
      }
      case 'headerDirective':
        ranges.set(full.start, {
          full,
          ...present({ name: parts['Identifier']?.[1], value: first('StringLiteral') }),
        });
        break;
      case 'restrictionItem': {
        const value = first('StringLiteral')!;
        ranges.set(full.start, { full, value });
        ranges.set(value.start, { full: value });
        break;
      }
      case 'pathRef':
      case 'value':
        ranges.set(full.start, { full });
        break;
    }
    // The place of a text is its first character, not its quotes
    if (name === 'value' || name === 'blockContent') {
      for (const token of (children['TextBlock'] ?? []) as IToken[]) {
        ranges.set(textBlockStart(token), { full: tokenRange(token) });
      }
    }
    return full;
  };

  read(cst);
  return ranges;
}
