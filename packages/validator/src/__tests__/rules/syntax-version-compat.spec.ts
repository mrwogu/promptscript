import { describe, it, expect } from 'vitest';
import { syntaxVersionCompat } from '../../rules/syntax-version-compat.js';
import type { Program, SourceLocation } from '@promptscript/core';

const loc: SourceLocation = { file: 'test.prs', line: 1, column: 1 };

function makeAst(syntaxVersion: string, blockNames: string[] = []): Program {
  return {
    type: 'Program',
    loc,
    meta: {
      type: 'MetaBlock',
      loc,
      fields: { id: 'test', syntax: syntaxVersion },
    },
    blocks: blockNames.map((name) => ({
      type: 'Block' as const,
      name,
      loc,
      content: { type: 'TextContent' as const, value: '', loc },
    })),
    extends: [],
    uses: [],
    inherit: undefined,
  };
}

function validate(
  ast: Program
): { message: string; suggestion?: string; location?: SourceLocation }[] {
  const messages: { message: string; suggestion?: string; location?: SourceLocation }[] = [];
  syntaxVersionCompat.validate({
    ast,
    report: (msg) => messages.push(msg),
    config: {},
  });
  return messages;
}

describe('PS018: syntax-version-compat', () => {
  it('should have correct metadata', () => {
    expect(syntaxVersionCompat.id).toBe('PS018');
    expect(syntaxVersionCompat.name).toBe('syntax-version-compat');
    expect(syntaxVersionCompat.defaultSeverity).toBe('warning');
  });

  it('should pass for known version with compatible blocks', () => {
    const messages = validate(makeAst('1.0.0', ['identity', 'skills']));
    expect(messages).toHaveLength(0);
  });

  it('should pass for 1.1.0 with agents', () => {
    const messages = validate(makeAst('1.1.0', ['agents']));
    expect(messages).toHaveLength(0);
  });

  it('should warn for unknown syntax version', () => {
    const messages = validate(makeAst('1.5.7'));
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('Unknown syntax version "1.5.7"');
    expect(messages[0]!.message).toContain('1.7.0');
  });

  it('names the highest known version for a version above all known ones', () => {
    const messages = validate(makeAst('1.8.0'));
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('Latest known version is "1.7.0"');
  });

  it('should warn about a long text fence below 1.7.0', () => {
    const location = { file: 'test.prs', line: 1, column: 1, offset: 0 };
    const withFence = (version: string): Program => ({
      ...makeAst(version),
      syntaxFeatures: [{ feature: 'long-text-fence', location }],
    });

    expect(validate(withFence('1.6.0'))[0]!.message).toContain(
      '"long-text-fence" requires syntax >= 1.7.0'
    );
    expect(validate(withFence('1.7.0'))).toHaveLength(0);
  });

  it('should warn when block requires higher version', () => {
    const messages = validate(makeAst('1.0.0', ['identity', 'agents']));
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('@agents');
    expect(messages[0]!.message).toContain('1.1.0');
    expect(messages[0]!.message).toContain('1.0.0');
  });

  it('should skip unknown block names (defers to PS019)', () => {
    const messages = validate(makeAst('1.0.0', ['my-custom-block']));
    expect(messages).toHaveLength(0);
  });

  it('should skip when syntax is not a string', () => {
    const ast = makeAst('1.0.0');
    ast.meta!.fields['syntax'] = 123 as unknown as string;
    const messages = validate(ast);
    expect(messages).toHaveLength(0);
  });

  it('should skip when syntax is invalid semver', () => {
    const ast = makeAst('not-a-version');
    const messages = validate(ast);
    expect(messages).toHaveLength(0);
  });

  it('should skip when no meta block', () => {
    const ast = makeAst('1.0.0');
    ast.meta = undefined as unknown as Program['meta'];
    const messages = validate(ast);
    expect(messages).toHaveLength(0);
  });

  it('should check blocks in extends too', () => {
    const ast = makeAst('1.0.0');
    ast.extends = [
      {
        type: 'ExtendBlock',
        targetPath: 'agents',
        loc,
        content: { type: 'TextContent' as const, value: '', loc },
      },
    ];
    const messages = validate(ast);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('@agents');
  });

  it('should warn when the replace modifier requires a higher syntax version', () => {
    const ast = makeAst('1.2.0');
    ast.extends = [
      {
        type: 'ExtendBlock',
        targetPath: 'standards',
        loc,
        content: {
          type: 'ObjectContent',
          properties: { testing: ['Use Vitest'] },
          loc,
        },
        replacements: [{ type: 'ReplaceModifier', property: 'testing', loc }],
      },
    ];

    const messages = validate(ast);

    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('regular-block-replace');
    expect(messages[0]!.message).toContain('1.3.0');
    expect(messages[0]!.suggestion).toContain('validate --fix');
  });

  it('should accept the replace modifier with syntax 1.3.0', () => {
    const ast = makeAst('1.3.0');
    ast.extends = [
      {
        type: 'ExtendBlock',
        targetPath: 'standards',
        loc,
        content: {
          type: 'ObjectContent',
          properties: { testing: ['Use Vitest'] },
          loc,
        },
        replacements: [{ type: 'ReplaceModifier', property: 'testing', loc }],
      },
    ];

    expect(validate(ast)).toHaveLength(0);
  });

  it('should report explicit override usage at its directive location', () => {
    const overrideLoc = { ...loc, line: 4, column: 1, offset: 72 };
    const ast = makeAst('1.4.0');
    ast.syntaxFeatures = [
      {
        feature: 'explicit-override',
        location: overrideLoc,
      },
    ];

    const messages = validate(ast);

    expect(messages).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('explicit-override'),
        location: overrideLoc,
      }),
    ]);
  });

  it('should report unquoted environment variables below their minimum version', () => {
    const usageLoc = { file: 'env.prs', line: 5, column: 12, offset: 96 };
    const ast = makeAst('1.4.0');
    ast.syntaxFeatures = [
      {
        feature: 'env-var-value',
        location: usageLoc,
      },
    ];

    const messages = validate(ast);

    expect(messages).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('env-var-value'),
        location: usageLoc,
      }),
    ]);
  });

  it('should accept unquoted environment variables at the minimum version', () => {
    const ast = makeAst('1.5.0');
    ast.syntaxFeatures = [
      {
        feature: 'env-var-value',
        location: { file: 'env.prs', line: 5, column: 12, offset: 96 },
      },
    ];

    expect(validate(ast)).toHaveLength(0);
  });

  it('should report section header overrides at their exact usage location', () => {
    const ast = makeAst('1.4.0');
    const usageLoc = { file: 'headers.prs', line: 7, column: 5, offset: 82 };
    ast.syntaxFeatures = [
      {
        feature: 'section-header-override',
        location: usageLoc,
      },
    ];

    const messages = validate(ast);

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      message: expect.stringContaining('requires syntax >= 1.5.0'),
      location: usageLoc,
    });
  });

  describe('prompt definitions', () => {
    const promptsAst = (version: string): Program => {
      const ast = makeAst(version);
      ast.blocks = [
        {
          type: 'Block',
          name: 'prompts',
          loc,
          content: {
            type: 'ObjectContent',
            properties: { review: { description: 'Review' } },
            loc,
          },
        },
      ];
      return ast;
    };

    it('warns below 1.6.0 and points to the fix command', () => {
      const messages = validate(promptsAst('1.5.0'));

      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({
        message: expect.stringContaining('"prompt-definitions" requires syntax >= 1.6.0'),
        suggestion: expect.stringContaining('prs validate --fix'),
      });
    });

    it('accepts 1.6.0', () => {
      expect(validate(promptsAst('1.6.0'))).toHaveLength(0);
    });
  });

  it('returns normally for a malformed prerelease suffix instead of throwing', () => {
    expect(validate(makeAst('1.0.0-alpha..1', ['agents']))).toHaveLength(0);
  });

  it('treats valid build metadata as an unknown version instead of throwing', () => {
    const messages = validate(makeAst('1.0.0+build.1'));
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('Unknown syntax version "1.0.0+build.1"');
  });
});
