import { describe, expect, it, vi } from 'vitest';
import {
  dropInternalSkillKeys,
  withoutInternalSkillKeys,
  withoutResolverData,
} from '../skill-internal-keys.js';
import { blockBodyToContent, createBlockBody, createValueNode } from '../canonical-ast.js';
import type {
  Block,
  BlockBody,
  ExtendBlock,
  OverrideBlock,
  OverrideReplacement,
  Program,
  SourceLocation,
  Value,
} from '../types/index.js';

const loc: SourceLocation = { file: 'p.prs', line: 2, column: 1 };

function program(parts: Partial<Program>): Program {
  return { type: 'Program', uses: [], blocks: [], extends: [], loc, ...parts };
}

function override(targetPath: string): OverrideBlock {
  const value = { type: 'ScalarValueNode', value: 'x', loc } as const;
  return {
    type: 'OverrideBlock',
    targetPath,
    replacement: { type: 'ValueReplacement', value, loc },
    loc,
  };
}

describe('dropInternalSkillKeys', () => {
  it('should return the same program when it has no such key', () => {
    // Arrange: a block without a canonical body, as an API user can build it
    const content = { type: 'ObjectContent', properties: { s: {} }, loc } as const;
    const block: Block = { type: 'Block', name: 'skills', content, loc };
    const ast = program({ blocks: [block] });

    // Act and assert
    expect(dropInternalSkillKeys(ast)).toBe(ast);
  });

  it.each([
    ['skills.s.__a', ['s', '__a'], true],
    ['skills.s.metadata.__a', ['s', 'metadata', '__a'], false],
    ['skills.s', ['s'], false],
    ['skills.__a', ['__a'], false],
  ])('should drop a statement only when its path names a key: %s', (target, path, isDropped) => {
    // Arrange
    const logger = { warn: vi.fn() };
    const statement = override(target);

    // Act
    const result = withoutInternalSkillKeys(statement, path, logger);

    // Assert
    expect(result).toBe(isDropped ? undefined : statement);
    expect(logger.warn.mock.calls).toEqual(
      isDropped ? [[expect.stringContaining('The key "__a" at p.prs:2 is ignored.')]] : []
    );
  });

  const at = (line: number): SourceLocation => ({ ...loc, line });

  /** The body of a block with a text and one field on each line. */
  function body(fields: Record<string, Value>): BlockBody {
    const entries = Object.entries(fields).map(([name, value], index) => {
      const field = at(index + 3);
      return {
        type: 'FieldEntry',
        name,
        value: createValueNode(value, field),
        loc: field,
      } as const;
    });
    return createBlockBody([{ type: 'TextEntry', text: 'T', loc }, ...entries], loc);
  }
  const extend = (canonicalBody: BlockBody): ExtendBlock => ({
    type: 'ExtendBlock',
    targetPath: 'skills',
    content: blockBodyToContent(canonicalBody),
    canonicalBody,
    loc,
  });
  const written = { __a: { __b: '1', metadata: { __c: '2' } }, broken: 'x' };
  const kept = { __a: { metadata: { __c: '2' } }, broken: 'x' };

  it('should remove the keys of each skill of a block and keep the rest', () => {
    // Arrange
    const logger = { warn: vi.fn() };
    const make = (name: string, fields: Record<string, Value>): Block => {
      const { content, canonicalBody } = extend(body(fields));
      return { type: 'Block', name, content, canonicalBody, loc };
    };
    const context = make('context', written);

    // Act
    const result = dropInternalSkillKeys(
      program({ blocks: [make('skills', written), context] }),
      logger
    );

    // Assert
    expect(result.blocks).toEqual([make('skills', kept), context]);
    expect(logger.warn.mock.calls).toEqual([
      [expect.stringContaining('The key "__b" at p.prs:3 is ignored.')],
    ]);
  });

  it('should remove the keys from an @extend of the block and of a skill', () => {
    expect(withoutInternalSkillKeys(extend(body(written)), [])).toEqual(extend(body(kept)));
    expect(withoutInternalSkillKeys(extend(body(written)), ['s'])?.content).toMatchObject({
      properties: { broken: 'x' },
    });
    expect(withoutInternalSkillKeys(extend(body(written)), ['s'])?.content).not.toHaveProperty(
      'properties.__a'
    );
  });

  it('should return the same statement when it has no such key', () => {
    const statement = extend(body(kept));

    expect(withoutInternalSkillKeys(statement, [])).toBe(statement);
  });

  it('should remove the keys from an @override of the block and of a skill', () => {
    // Arrange
    const make = (replacement: OverrideReplacement): OverrideBlock => ({
      ...override('skills'),
      replacement,
    });
    const ofBlock = (fields: Record<string, Value>): OverrideBlock =>
      make({ type: 'BlockReplacement', body: body(fields), loc });
    const ofValue = (value: Value): OverrideBlock =>
      make({ type: 'ValueReplacement', value: createValueNode(value, loc), loc });

    // Act and assert
    expect(withoutInternalSkillKeys(ofBlock(written), [])).toEqual(ofBlock(kept));
    expect(withoutInternalSkillKeys(ofValue({ __a: '1', b: '2' }), ['s'])).toEqual(
      ofValue({ b: '2' })
    );
  });

  describe('withoutResolverData', () => {
    const block = (name: string, properties: Record<string, Value>): Block =>
      ({
        type: 'Block',
        name,
        content: { type: 'ObjectContent', properties, loc },
        loc,
      }) as Block;
    const program = (...blocks: Block[]): Program => ({
      type: 'Program',
      loc,
      uses: [],
      blocks,
      extends: [],
    });

    it('should remove the keys of the resolver from skills and guards only', () => {
      // Arrange
      const ast = program(
        block('skills', {
          __mine: { __baseSource: 'a.prs', __layerTrace: [], metadata: { __m: '1' } },
          text: 'Body',
        }),
        block('guards', { g: { __resolvedRequires: [], __own: '2' } }),
        block('standards', { __team: { __rule: 'r' } })
      );

      // Act
      const result = withoutResolverData(ast);

      // Assert
      expect(result).toEqual(
        program(
          block('skills', { __mine: { metadata: { __m: '1' } }, text: 'Body' }),
          block('guards', { g: { __own: '2' } }),
          block('standards', { __team: { __rule: 'r' } })
        )
      );
      expect(ast.blocks[0]!.content).toHaveProperty('properties.__mine.__baseSource');
    });

    it('should keep a block without properties', () => {
      const text = {
        type: 'Block',
        name: 'skills',
        content: { type: 'TextContent', value: 'Intro', loc },
        loc,
      } as Block;

      expect(withoutResolverData(program(text)).blocks[0]).toBe(text);
    });
  });
});
