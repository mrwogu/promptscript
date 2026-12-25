import { describe, expect, it, vi } from 'vitest';
import {
  consumeInlineUses,
  hasPendingComposition,
  inlineUseSkillNames,
  type Block,
  type InlineUseDeclaration,
  type Program,
} from '../index.js';

const LOC = { file: 'inline.prs', line: 1, column: 1, offset: 0 };

function program(blocks: Block[]): Program {
  return {
    type: 'Program',
    uses: [],
    blocks,
    extends: [],
    overrides: [],
    loc: LOC,
  };
}

const INLINE_USE: InlineUseDeclaration = {
  type: 'InlineUseDeclaration',
  path: {
    type: 'PathReference',
    raw: './phase',
    segments: ['phase'],
    isRelative: true,
    loc: LOC,
  },
  loc: LOC,
};

describe('consumeInlineUses', () => {
  it('returns the original program when no inline uses are pending', () => {
    const ast = program([
      {
        type: 'Block',
        name: 'standards',
        content: { type: 'ObjectContent', properties: {}, loc: LOC },
        loc: LOC,
      },
    ]);

    expect(consumeInlineUses(ast)).toBe(ast);
  });

  it('clears pending skill uses without changing unrelated blocks', () => {
    const standards: Block = {
      type: 'Block',
      name: 'standards',
      content: { type: 'ObjectContent', properties: { testing: true }, loc: LOC },
      loc: LOC,
    };
    const ast = program([
      {
        type: 'Block',
        name: 'skills',
        content: {
          type: 'ObjectContent',
          properties: { review: { content: 'Review' } },
          inlineUses: [INLINE_USE],
          loc: LOC,
        },
        loc: LOC,
      },
      standards,
    ]);

    const result = consumeInlineUses(ast);

    expect(result).not.toBe(ast);
    expect(result.blocks[0]?.content).toMatchObject({
      properties: { review: { content: 'Review' } },
      inlineUses: undefined,
    });
    expect(result.blocks[1]).toBe(standards);
    expect((ast.blocks[0]?.content as { inlineUses?: InlineUseDeclaration[] }).inlineUses).toEqual([
      INLINE_USE,
    ]);
  });
});

const skills = (names: string[], inlineUses?: InlineUseDeclaration[]): Block => ({
  type: 'Block',
  name: 'skills',
  content: {
    type: 'ObjectContent',
    properties: Object.fromEntries(names.map((name) => [name, {}])),
    ...(inlineUses ? { inlineUses } : {}),
    loc: LOC,
  },
  loc: LOC,
});

describe('hasPendingComposition', () => {
  it.each([
    ['no inline @use', [skills(['a']), skills(['a'], [])], false],
    ['an inline @use of another block', [{ ...skills([], [INLINE_USE]), name: 'context' }], false],
    ['an inline @use in @skills', [skills(['a']), skills(['a'], [INLINE_USE])], true],
  ])('should look at @skills blocks: %s', (_name, blocks, expected) => {
    expect(hasPendingComposition(blocks)).toBe(expected);
  });
});

describe('inlineUseSkillNames', () => {
  it('should give the skills of the blocks with an inline @use only', () => {
    const warn = vi.fn();

    const names = inlineUseSkillNames([skills(['a']), skills(['b', 'c'], [INLINE_USE])], { warn });

    expect(names).toEqual(new Set(['b', 'c']));
    expect(warn).not.toHaveBeenCalled();
  });

  it('should give nothing when no @skills block has an inline @use', () => {
    const other: Block = { ...skills(['a'], [INLINE_USE]), name: 'context' };

    expect(inlineUseSkillNames([other, skills(['a']), skills(['b'], [])])).toBeUndefined();
  });

  it('should warn about an inline @use in a block which names no skill', () => {
    const warn = vi.fn();

    const names = inlineUseSkillNames([skills([], [INLINE_USE])], { warn });

    expect(names).toEqual(new Set());
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Inline @use "./phase" has no effect (inline.prs:1)')
    );
  });
});
