import { describe, expect, it } from 'vitest';
import { hasWrittenLocField, isSourceLocation, reconcileValueNode } from '../canonical-ast.js';
import type { SourceLocation, ValueNode } from '../types/index.js';
import { deepMerge } from '../utils/merge.js';

const at = (line: number): SourceLocation => ({ file: 'a.prs', line, column: 1 });

function textLiteral(locLine: number): ValueNode {
  const field = (name: string, line: number) => ({
    type: 'ObjectFieldNode' as const,
    name,
    value: { type: 'ScalarValueNode' as const, value: name, loc: at(line) },
    loc: at(line),
  });
  return { type: 'ObjectValueNode', fields: [field('type', 1), field('loc', locLine)], loc: at(1) };
}

describe('a loc key of a text content value', () => {
  const value = { type: 'TextContent', value: 'text', loc: { ...at(9) } };

  it('is recognized when it has its own position', () => {
    expect(hasWrittenLocField(textLiteral(2))).toBe(true);
    expect(hasWrittenLocField(textLiteral(1))).toBe(false);
    expect(hasWrittenLocField(undefined)).toBe(false);
  });

  it('needs a type or a loc key', () => {
    const empty: ValueNode = { type: 'ObjectValueNode', fields: [], loc: at(1) };

    expect(hasWrittenLocField(empty)).toBe(false);
  });

  it('takes a node with only one of the two keys as written', () => {
    const node = textLiteral(1) as ValueNode & { type: 'ObjectValueNode' };

    for (const field of node.fields) {
      expect(hasWrittenLocField({ ...node, fields: [field] })).toBe(true);
    }
  });

  it('keeps the object node when the key was written', () => {
    expect(reconcileValueNode(textLiteral(2), value).type).toBe('ObjectValueNode');
    expect(reconcileValueNode(textLiteral(1), value).type).toBe('TextValueNode');
  });

  it('accepts only the fields of a source location', () => {
    expect(isSourceLocation(at(1))).toBe(true);
    expect(isSourceLocation({ file: 'a.prs', line: '1', column: 1 })).toBe(false);
  });
});

describe('merging a loc key into a text value', () => {
  const text = { type: 'TextContent', value: 'text', loc: at(2) };

  it('keeps the position of the text', () => {
    expect(deepMerge({ a: text }, { a: { loc: at(9) } as never }).a.loc).toEqual(at(2));
  });

  it('merges the loc of any other object', () => {
    const merged = deepMerge({ a: { type: 'x', loc: at(2) } }, { a: { loc: at(9) } as never });

    expect(merged.a.loc).toEqual(at(9));
  });
});

describe('merging new text into a text value', () => {
  const text = { type: 'TextContent', value: 'old', loc: at(2) };
  const merge = (child: Record<string, unknown>) =>
    deepMerge({ a: text }, { a: child as never }, { childLoc: at(9) }).a;

  it('moves the node to where the new text was written', () => {
    expect(merge({ value: 'new' })).toEqual({ ...text, value: 'new', loc: at(9) });
  });

  it('ignores a written type', () => {
    expect(merge({ type: 'other' })).toEqual(text);
  });
});
