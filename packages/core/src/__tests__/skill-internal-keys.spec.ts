import { describe, expect, it, vi } from 'vitest';
import { dropInternalSkillKeys } from '../skill-internal-keys.js';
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
    const ast = program({ blocks: [block], overrides: [override('skills.s.description')] });

    // Act and assert
    expect(dropInternalSkillKeys(ast)).toBe(ast);
  });

  it('should remove only the statements which write such a key on a skill', () => {
    // Arrange
    const logger = { warn: vi.fn() };
    const paths = [
      'skills.s.__a',
      'context.s.__a',
      'skills.s.metadata.__a',
      'skills',
      'skills.__a',
    ];
    const ast = program({ overrides: paths.map(override) });

    // Act
    const result = dropInternalSkillKeys(ast, logger);

    // Assert
    expect(result.overrides).toEqual(ast.overrides!.slice(1));
    expect(logger.warn.mock.calls).toEqual([
      [expect.stringContaining('The key "__a" at p.prs:2 is ignored.')],
    ]);
  });
});
