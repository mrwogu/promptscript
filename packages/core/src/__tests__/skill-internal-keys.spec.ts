import { describe, expect, it, vi } from 'vitest';
import { dropInternalSkillKeys, withoutInternalSkillKeys } from '../skill-internal-keys.js';
import type { Block, OverrideBlock, Program, SourceLocation } from '../types/index.js';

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
});
