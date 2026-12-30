/**
 * Regression tests for browser-compiler parity bugs.
 *
 * Each test demonstrates a specific parity gap between the browser compiler
 * and the CLI resolver/compiler, then verifies the fix.
 */

import { describe, it, expect, vi } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { BrowserCompiler } from '../compiler.js';
import { VirtualFileSystem } from '../virtual-fs.js';
import { resolveGuardRequires, TEXT_PARTS } from '@promptscript/core';
import type { ObjectContent, TextContent, Value, ResolveError } from '@promptscript/core';
import type { Formatter, FormatterOutput, FormatOptions } from '@promptscript/formatters';
import type { Program } from '@promptscript/core';

describe('Issue #330: shared block merge engine', () => {
  it('uses imported scalar values while preserving local-only fields', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @use ./shared
        @context {
          runtime: "local"
          localOnly: true
        }
      `,
      'shared.prs': `
        @context {
          runtime: "imported"
          importedOnly: true
        }
      `,
    });
    const resolver = new BrowserResolver({ fs });

    const result = await resolver.resolve('project.prs');

    expect(result.errors).toEqual([]);
    const context = result.ast?.blocks.find((block) => block.name === 'context');
    expect(context?.content.type).toBe('ObjectContent');
    if (context?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for context block');
    }
    expect(context.content.properties).toMatchObject({
      runtime: 'imported',
      localOnly: true,
      importedOnly: true,
    });
  });

  it('keeps explicit items fields separate from extension dash lists', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@restrictions {
  items: ["field"]
}
@extend restrictions {
  - "list"
}`,
    });
    const resolver = new BrowserResolver({ fs });

    const result = await resolver.resolve('project.prs');
    const restrictions = result.ast?.blocks.find((block) => block.name === 'restrictions');

    expect(result.errors).toEqual([]);
    expect(restrictions?.content.type).toBe('ObjectContent');
    if (restrictions?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for restrictions block');
    }
    expect(restrictions.content.properties['items']).toEqual(['field']);
    expect(restrictions.content.listItems).toEqual(['list']);
  });
});

// ============================================================
// Issue 1: Inline @use declarations (inlineUses) are never
// processed by the browser resolver.
// ============================================================

describe('Issue 1: skill composition (inlineUses) processing', () => {
  it('should compose inline @use sub-skills into parent skill content', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "parent" syntax: "1.2.0" }
@skills {
  deploy: {
    description: "Deploy skill"
    content: """Base deploy instructions"""
  }
  @use ./sub-skill
}`,
      'sub-skill.prs': `@meta { id: "sub" syntax: "1.2.0" }
@skills {
  sub-skill: {
    description: "Sub-skill"
    content: """Sub-skill instructions"""
  }
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.ast).not.toBeNull();
    expect(result.errors).toEqual([]);

    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    expect(skillsBlock).toBeDefined();
    if (skillsBlock?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for skills block');
    }

    const deploy = skillsBlock.content.properties['deploy'] as Record<string, unknown>;
    expect(deploy).toBeDefined();

    // The composed content should include the sub-skill's instructions as a phase
    const content = deploy['content'];
    const contentValue =
      typeof content === 'string' ? content : ((content as { value?: string })?.value ?? '');
    expect(contentValue).toContain('Base deploy instructions');
    expect(contentValue).toContain('Phase 1');
    expect(contentValue).toContain('Sub-skill instructions');
  });

  it('should clear inlineUses after processing', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "parent" syntax: "1.2.0" }
@skills {
  ops: {
    description: "Ops"
    content: """Base"""
  }
  @use ./helper
}`,
      'helper.prs': `@meta { id: "helper" syntax: "1.2.0" }
@skills {
  helper: {
    description: "Helper"
    content: """Helper instructions"""
  }
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.ast).not.toBeNull();
    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    if (skillsBlock?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for skills block');
    }
    // inlineUses should be consumed (undefined) after composition
    expect(skillsBlock.content.inlineUses).toBeUndefined();
  });

  it('should store __composedFrom metadata on composed skills', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "parent" syntax: "1.2.0" }
@skills {
  audit: {
    description: "Audit"
    content: """Base audit"""
  }
  @use ./checker
}`,
      'checker.prs': `@meta { id: "checker" syntax: "1.2.0" }
@skills {
  checker: {
    description: "Checker"
    content: """Checker instructions"""
  }
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.ast).not.toBeNull();
    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    if (skillsBlock?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for skills block');
    }
    const audit = skillsBlock.content.properties['audit'] as Record<string, unknown>;
    const composedFrom = audit['__composedFrom'];
    expect(Array.isArray(composedFrom)).toBe(true);
    if (Array.isArray(composedFrom)) {
      const first = composedFrom[0] as Record<string, unknown>;
      expect(first['name']).toBe('checker');
    }
  });
});

// ============================================================
// Issue 2: Guard dependency resolution (__resolvedRequires) is
// never injected by the browser resolver.
// ============================================================

describe('Issue 2: guard requires resolution', () => {
  it('should inject __resolvedRequires for guards with requires deps', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "guards-test" syntax: "1.2.0" }
@guards {
  auth-check: {
    content: """Check authentication"""
    requires: ["logging"]
  }
  logging: {
    content: """Enable logging"""
  }
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.ast).not.toBeNull();
    expect(result.errors).toEqual([]);

    const guardsBlock = result.ast?.blocks.find((b) => b.name === 'guards');
    expect(guardsBlock).toBeDefined();
    if (guardsBlock?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for guards block');
    }

    const authCheck = guardsBlock.content.properties['auth-check'] as Record<string, unknown>;
    expect(authCheck).toBeDefined();
    const resolvedRequires = authCheck['__resolvedRequires'];
    expect(Array.isArray(resolvedRequires)).toBe(true);
    if (Array.isArray(resolvedRequires)) {
      expect(resolvedRequires).toHaveLength(1);
      const dep = resolvedRequires[0] as Record<string, unknown>;
      expect(dep['name']).toBe('logging');
      expect(dep['content']).toBe('Enable logging');
    }
  });

  it('should resolve transitive guard dependencies', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "transitive" syntax: "1.2.0" }
@guards {
  a: {
    content: """Guard A"""
    requires: ["b"]
  }
  b: {
    content: """Guard B"""
    requires: ["c"]
  }
  c: {
    content: """Guard C"""
  }
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.ast).not.toBeNull();
    const guardsBlock = result.ast?.blocks.find((b) => b.name === 'guards');
    if (guardsBlock?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for guards block');
    }
    const a = guardsBlock.content.properties['a'] as Record<string, unknown>;
    const resolvedRequires = a['__resolvedRequires'];
    expect(Array.isArray(resolvedRequires)).toBe(true);
    if (Array.isArray(resolvedRequires)) {
      // Should contain c (transitive) and b (direct)
      const names = resolvedRequires.map((r) => (r as Record<string, unknown>)['name'] as string);
      expect(names).toContain('b');
      expect(names).toContain('c');
    }
  });

  it('should not inject __resolvedRequires when guard has no requires', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "no-requires" syntax: "1.2.0" }
@guards {
  standalone: {
    content: """Standalone guard"""
  }
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.ast).not.toBeNull();
    const guardsBlock = result.ast?.blocks.find((b) => b.name === 'guards');
    if (guardsBlock?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for guards block');
    }
    const standalone = guardsBlock.content.properties['standalone'] as Record<string, unknown>;
    expect(standalone['__resolvedRequires']).toBeUndefined();
  });

  it('resolveGuardRequires should work standalone', () => {
    // Direct unit test of the shared guard requires resolution
    const ast: Program = {
      type: 'Program',
      blocks: [
        {
          type: 'Block',
          name: 'guards',
          content: {
            type: 'ObjectContent',
            properties: {
              'auth-check': {
                content: 'Check auth',
                requires: ['logging'],
              } as unknown as Value,
              logging: {
                content: 'Enable logging',
              } as unknown as Value,
            },
            loc: { file: 'test.prs', line: 1, column: 1, offset: 0 },
          },
          loc: { file: 'test.prs', line: 1, column: 1, offset: 0 },
        },
      ],
      uses: [],
      extends: [],
      loc: { file: 'test.prs', line: 1, column: 1, offset: 0 },
    };

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    const guardsBlock = result.blocks[0]!;
    const props = (guardsBlock.content as ObjectContent).properties;
    const authCheck = props['auth-check'] as Record<string, unknown>;
    expect(authCheck['__resolvedRequires']).toEqual([
      { name: 'logging', content: 'Enable logging' },
    ]);
  });
});

// ============================================================
// Issue 3: Sealed skill properties can be overridden because
// mergeSkillValue doesn't check the `sealed` set.
// ============================================================

describe('Issue 3: sealed property enforcement in @extend', () => {
  it('should throw ResolveError when extending a sealed property', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "sealed-test" syntax: "1.2.0" }
@skills {
  expert: {
    description: "Base expert"
    content: """Critical instructions"""
    sealed: ["content"]
  }
}
@extend skills.expert {
  content: """Override attempt"""
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    // The resolver should surface a ResolveError about the sealed property
    expect(result.errors.length).toBeGreaterThan(0);
    const sealedError = result.errors.find((e: ResolveError) => e.message.includes('sealed'));
    expect(sealedError).toBeDefined();
    expect(sealedError?.message).toContain("Cannot override sealed property 'content'");
  });

  it.each(['["content"]', '["""content"""]', '"content"', '"""content"""'])(
    'should seal the property which sealed: %s names',
    async (sealed) => {
      const fs = new VirtualFileSystem({
        'project.prs': `@meta { id: "t" syntax: "1.7.0" }
@skills { s: { description: "d" content: "c" sealed: ${sealed} } }
@extend skills.s { content: "n" }`,
      });

      const { errors } = await new BrowserResolver({ fs }).resolve('project.prs');

      expect(errors.map(({ message }) => message)).toEqual([
        expect.stringContaining("Cannot override sealed property 'content'"),
      ]);
    }
  );

  it('should throw when sealed: true and any replace-strategy property is overridden', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "sealed-true" syntax: "1.2.0" }
@skills {
  expert: {
    description: "Base expert"
    content: """Instructions"""
    sealed: true
  }
}
@extend skills.expert {
  description: "Override attempt"
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.errors.length).toBeGreaterThan(0);
    const sealedError = result.errors.find((e: ResolveError) => e.message.includes('sealed'));
    expect(sealedError).toBeDefined();
    expect(sealedError?.message).toContain("Cannot override sealed property 'description'");
  });

  it('should NOT block append-strategy properties even when sealed: true', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "sealed-append" syntax: "1.2.0" }
@skills {
  expert: {
    description: "Base expert"
    references: ["./base.md"]
    sealed: true
  }
}
@extend skills.expert {
  references: ["./overlay.md"]
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.errors).toEqual([]);
    expect(result.ast).not.toBeNull();
    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    if (skillsBlock?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for skills block');
    }
    const expert = skillsBlock.content.properties['expert'] as Record<string, unknown>;
    const refs = expert['references'] as unknown[];
    const refStrings = refs.map(String);
    expect(refStrings).toContain('./base.md');
    expect(refStrings).toContain('./overlay.md');
  });

  it('should preserve sealed through multiple extends', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "multi-extend" syntax: "1.2.0" }
@skills {
  expert: {
    description: "Base expert"
    content: """Critical"""
    sealed: ["content"]
  }
}
@extend skills.expert {
  references: ["./layer2.md"]
}
@extend skills.expert {
  content: """Override by layer 3"""
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.errors.length).toBeGreaterThan(0);
    const sealedError = result.errors.find((e: ResolveError) => e.message.includes('sealed'));
    expect(sealedError).toBeDefined();
    expect(sealedError?.message).toContain("Cannot override sealed property 'content'");
  });
});

describe('Issue #958: examples in @extend of a skill', () => {
  const example = (text: string): string => `{ input: "${text}" output: "${text}" }`;

  async function resolveExamples(base: string, extend: string): Promise<unknown> {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "examples" syntax: "1.2.0" }
@skills { expert: { description: "Base" ${base} } }
${extend}`,
    });
    const result = await new BrowserResolver({ fs }).resolve('project.prs');
    expect(result.errors).toEqual([]);
    const content = result.canonicalAst?.blocks.find(({ name }) => name === 'skills')?.content;
    if (content?.type !== 'ObjectContent') throw new Error('expected ObjectContent');
    return (content.properties['expert'] as Record<string, Value>)['examples'];
  }

  const base = `examples: { same: { description: "old" input: "a" output: "a" } kept: ${example('k')} }`;
  const extension = `{ examples: { same: ${example('x')} added: ${example('n')} } }`;
  const same = { input: 'x', output: 'x' };
  const added = { input: 'n', output: 'n' };

  it.each([
    ['skills', `@extend skills { expert: ${extension} }`],
    ['a skill', `@extend skills.expert ${extension}`],
  ])('keeps the examples of both sides when it extends %s', async (_name, extend) => {
    expect(await resolveExamples(base, extend)).toEqual({
      same,
      kept: { input: 'k', output: 'k' },
      added,
    });
  });

  it.each([
    ['nothing', ''],
    ['a list', 'examples: ["one"]'],
  ])('takes the named examples over %s', async (_name, other) => {
    expect(await resolveExamples(other, `@extend skills.expert ${extension}`)).toEqual({
      same,
      added,
    });
  });

  it('takes a list over named examples and appends a list to a list', async () => {
    const extend = '@extend skills.expert { examples: ["two"] }';

    expect(await resolveExamples(base, extend)).toEqual(['two']);
    expect(await resolveExamples('examples: ["one"]', extend)).toEqual(['one', 'two']);
  });
});

describe.each(['params', 'inputs', 'outputs'])(
  'Issue #914: %s in @extend of a skill',
  (property) => {
    async function resolveFields(base: string, extension: string): Promise<unknown> {
      const fs = new VirtualFileSystem({
        'project.prs': `@meta { id: "fields" syntax: "1.6.0" }
@skills { expert: { description: "Base" ${property}: ${base} } }
@extend skills.expert { ${property}: ${extension} }`,
      });
      const result = await new BrowserResolver({ fs }).resolve('project.prs');
      expect(result.errors).toEqual([]);
      const content = result.canonicalAst?.blocks.find(({ name }) => name === 'skills')?.content;
      if (content?.type !== 'ObjectContent') throw new Error('expected ObjectContent');
      return (content.properties['expert'] as unknown as Record<string, unknown>)[property];
    }

    it('merges the fields of both sides', async () => {
      const base = '{ type: "a" log: { description: "Log" type: "string" } kept: "k" }';

      expect(
        await resolveFields(base, '{ type: "b" log: { description: "New" } added: "n" }')
      ).toEqual({ type: 'b', log: { description: 'New' }, kept: 'k', added: 'n' });
    });

    it('takes a value that is not an object as it is', async () => {
      expect(await resolveFields('{ a: "1" }', '["b"]')).toEqual(['b']);
      expect(await resolveFields('{ a: "1" }', '{{slot}}')).toMatchObject({
        type: 'TemplateExpression',
        name: 'slot',
      });
      expect(await resolveFields('{{slot}}', '{ a: "1" }')).toEqual({ a: '1' });
    });
  }
);

// ============================================================
// Issue 4: Colliding formatter output paths silently overwrite.
// ============================================================

/**
 * Minimal formatter that always outputs to a fixed path.
 * Used to simulate two formatters writing to the same file.
 */
function createStubFormatter(name: string, outputPath: string, content: string): Formatter {
  return {
    name,
    outputPath,
    description: `Stub formatter ${name}`,
    defaultConvention: 'markdown',
    format: (_ast: Program, _options?: FormatOptions): FormatterOutput => ({
      path: outputPath,
      content,
    }),
    getSupportedVersions: () => ({
      default: {
        name: 'default',
        description: 'Default version',
        outputPath,
      },
    }),
  };
}

describe('Issue 4: colliding formatter output paths', () => {
  it('should warn when two formatters write to the same output path', async () => {
    const warnCalls: string[] = [];
    const logger = {
      debug: vi.fn(),
      verbose: vi.fn(),
      info: vi.fn(),
      warn: (msg: string) => warnCalls.push(msg),
      error: vi.fn(),
    };

    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "collision" syntax: "1.0.0" }
@identity { """Test.""" }`,
    });

    // Two formatters that both output to OUTPUT.md
    const formatterA = createStubFormatter('formatter-a', 'OUTPUT.md', 'Content A');
    const formatterB = createStubFormatter('formatter-b', 'OUTPUT.md', 'Content B');

    const compiler = new BrowserCompiler({
      fs,
      formatters: [formatterA, formatterB],
      logger,
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    // A warning should have been logged about the collision
    const collisionWarn = warnCalls.find((m) => m.includes('OUTPUT.md') && m.includes('collision'));
    expect(collisionWarn).toBeDefined();
    expect(result.warnings).toEqual([
      expect.objectContaining({
        ruleId: 'PS4001',
        ruleName: 'output-path-collision',
        message: expect.stringContaining('OUTPUT.md'),
      }),
    ]);
  });

  it('should use the file with the better rank, as the CLI does', async () => {
    const compiler = new BrowserCompiler({
      fs: new VirtualFileSystem({
        'project.prs': `@meta { id: "rank" syntax: "1.0.0" }
@identity { """Test.""" }`,
      }),
      formatters: [
        { ...createStubFormatter('formatter-a', 'OUTPUT.md', 'Content A'), sharedFileRank: 1 },
        createStubFormatter('formatter-b', 'OUTPUT.md', 'Content B'),
      ],
    });

    const result = await compiler.compile('project.prs');

    expect(result.outputs.get('OUTPUT.md')?.content).toContain('Content A');
    expect(result.warnings[0]?.message).toContain("The file of 'formatter-a' is used");
  });

  it('should track which formatter owns each path in the result', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "collision-track" syntax: "1.0.0" }
@identity { """Test.""" }`,
    });

    const formatterA = createStubFormatter('formatter-a', './SHARED.md', 'Content A');
    const formatterB = createStubFormatter('formatter-b', './SHARED.md', 'Content B');

    const compiler = new BrowserCompiler({
      fs,
      formatters: [formatterA, formatterB],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    // The output map should still contain the path (last formatter wins)
    expect(result.outputs.has('SHARED.md')).toBe(true);
    expect(result.outputs.has('./SHARED.md')).toBe(false);
    expect(result.outputs.get('SHARED.md')?.path).toBe('SHARED.md');
    expect(result.outputPlan?.outputs.has('SHARED.md')).toBe(true);
    // outputOwners should track the last formatter that wrote to each path
    expect(result.outputOwners.get('SHARED.md')).toBe('formatter-b');
  });

  it('should not warn when formatters write to different paths', async () => {
    const warnCalls: string[] = [];
    const logger = {
      debug: vi.fn(),
      verbose: vi.fn(),
      info: vi.fn(),
      warn: (msg: string) => warnCalls.push(msg),
      error: vi.fn(),
    };

    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "no-collision" syntax: "1.0.0" }
@identity { """Test.""" }`,
    });

    const formatterA = createStubFormatter('formatter-a', 'A.md', 'Content A');
    const formatterB = createStubFormatter('formatter-b', 'B.md', 'Content B');

    const compiler = new BrowserCompiler({
      fs,
      formatters: [formatterA, formatterB],
      logger,
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    const collisionWarn = warnCalls.find((m) => m.includes('collision'));
    expect(collisionWarn).toBeUndefined();
  });

  it('should warn on additional file output path collisions', async () => {
    // Covers compiler.ts lines 287-288: additional file collision detection
    const warnCalls: string[] = [];
    const logger = {
      debug: vi.fn(),
      verbose: vi.fn(),
      info: vi.fn(),
      warn: (msg: string) => warnCalls.push(msg),
      error: vi.fn(),
    };

    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "addl-collision" syntax: "1.0.0" }
@identity { """Test.""" }`,
    });

    // Formatter A outputs to OUTPUT.md and an additional file EXTRA.md
    const formatterA: Formatter = {
      name: 'formatter-a',
      outputPath: 'OUTPUT.md',
      description: 'Formatter A',
      defaultConvention: 'markdown',
      format: (_ast: Program, _options?: FormatOptions): FormatterOutput => ({
        path: 'OUTPUT.md',
        content: 'Content A',
        additionalFiles: [{ path: 'EXTRA.md', content: 'Extra A' }],
      }),
      getSupportedVersions: () => ({
        default: { name: 'default', description: 'Default', outputPath: 'OUTPUT.md' },
      }),
    };

    // Formatter B outputs to OUTPUT2.md but also writes EXTRA.md as additional
    const formatterB: Formatter = {
      name: 'formatter-b',
      outputPath: 'OUTPUT2.md',
      description: 'Formatter B',
      defaultConvention: 'markdown',
      format: (_ast: Program, _options?: FormatOptions): FormatterOutput => ({
        path: 'OUTPUT2.md',
        content: 'Content B',
        additionalFiles: [{ path: 'EXTRA.md', content: 'Extra B' }],
      }),
      getSupportedVersions: () => ({
        default: { name: 'default', description: 'Default', outputPath: 'OUTPUT2.md' },
      }),
    };

    const compiler = new BrowserCompiler({
      fs,
      formatters: [formatterA, formatterB],
      logger,
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    // Should warn about EXTRA.md collision (additional file)
    const addlCollisionWarn = warnCalls.find(
      (m) => m.includes('EXTRA.md') && m.includes('collision')
    );
    expect(addlCollisionWarn).toBeDefined();
  });
});

// ============================================================
// Issue: Sub-skill resolution with errors (codecov lines 626, 629, 635, 636)
// ============================================================

describe('Sub-skill resolution with errors', () => {
  it('pushes sub-skill sources and errors to parent, then catches composition error', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "parent" syntax: "1.2.0" }
@skills {
  deploy: {
    description: "Deploy"
    content: """Base"""
  }
  @use ./missing-sub
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    // The sub-skill file doesn't exist, so resolveFile returns errors
    // and the composition error is caught
    expect(result.errors.length).toBeGreaterThan(0);
    const errorMsg = result.errors.map((e) => e.message).join('\n');
    expect(errorMsg).toContain('sub-skill');
  });
});

// ============================================================
// Issue: applyExtends throws non-ResolveError (codecov line 382)
// ============================================================

describe('applyExtends non-ResolveError handling', () => {
  it('wraps non-ResolveError from applyExtends into ResolveError', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "test" syntax: "1.2.0" }
@skills {
  deploy: {
    content: """test"""
  }
}`,
    });
    const resolver = new BrowserResolver({ fs });
    // Mock applyExtends to throw a non-ResolveError
    vi.spyOn(
      resolver as unknown as { applyExtends: (...args: unknown[]) => unknown },
      'applyExtends'
    ).mockImplementation(() => {
      throw new TypeError('extend processing error');
    });
    const result = await resolver.resolve('project.prs');

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]!.message).toContain('Extension resolution failed');
    expect(result.errors[0]!.message).toContain('extend processing error');
  });
});

// ============================================================
// Issue #290: Skill composition with @use params doesn't work
// ============================================================

describe('Skill composition with @use params (issue #290)', () => {
  it('interpolates params from @use ./sub(severity: "critical") into sub-skill content', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "parent" syntax: "1.1.0" }
@skills {
  ops: {
    description: "Ops"
    content: """Base ops instructions"""
  }
  @use ./phases/triage(severity: "critical")
}`,
      'phases/triage.prs': `@meta {
  id: "triage"
  syntax: "1.1.0"
  params: {
    severity: string = "all"
  }
}
@restrictions {
  - "Never classify severity higher than {{severity}} threshold"
}
@skills {
  triage: {
    description: "Triage"
    content: """Classify findings at {{severity}} level."""
  }
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.ast).not.toBeNull();
    expect(result.errors).toEqual([]);

    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    if (skillsBlock?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for skills block');
    }

    const ops = skillsBlock.content.properties['ops'] as Record<string, unknown>;
    const content = ops['content'];
    const contentValue =
      typeof content === 'string' ? content : ((content as { value?: string })?.value ?? '');

    // The {{severity}} should be interpolated to "critical"
    expect(contentValue).toContain('critical');
    expect(contentValue).not.toContain('{{severity}}');
    // Phase should contain interpolated restriction
    expect(contentValue).toContain('critical threshold');
  });

  it('interpolates params with alias @use ./sub(level: 5) as phase', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "parent" syntax: "1.1.0" }
@skills {
  deploy: {
    description: "Deploy"
    content: """Base deploy"""
  }
  @use ./scanner(depth: "full") as deepscan
}`,
      'scanner.prs': `@meta {
  id: "scanner"
  syntax: "1.1.0"
  params: {
    depth: string = "shallow"
  }
}
@skills {
  scanner: {
    description: "Scanner"
    content: """Scan at {{depth}} depth."""
  }
}`,
    });
    const resolver = new BrowserResolver({ fs });
    const result = await resolver.resolve('project.prs');

    expect(result.ast).not.toBeNull();
    expect(result.errors).toEqual([]);

    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    if (skillsBlock?.content.type !== 'ObjectContent') {
      throw new Error('expected ObjectContent for skills block');
    }

    const deploy = skillsBlock.content.properties['deploy'] as Record<string, unknown>;
    const content = deploy['content'];
    const contentValue =
      typeof content === 'string' ? content : ((content as { value?: string })?.value ?? '');

    // The {{depth}} should be interpolated to "full"
    expect(contentValue).toContain('full');
    expect(contentValue).not.toContain('{{depth}}');
    // Phase name should use alias
    expect(contentValue).toContain('deepscan');
  });

  async function composeFrom(files: Record<string, string>): Promise<{
    errors: readonly { message: string }[];
    text: string;
  }> {
    const resolver = new BrowserResolver({ fs: new VirtualFileSystem(files) });
    const result = await resolver.resolve('project.prs');
    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    let text = '';
    if (skillsBlock?.content.type === 'ObjectContent') {
      const ops = skillsBlock.content.properties['ops'] as Record<string, unknown>;
      text = (ops['content'] as { value?: string } | undefined)?.value ?? '';
    }
    return { errors: result.errors, text };
  }

  it('applies param defaults when @use passes no args', async () => {
    const { errors, text } = await composeFrom({
      'project.prs': `@meta { id: "parent" syntax: "1.1.0" }
@skills {
  ops: { description: "Ops" content: """Base""" }
  @use ./phases/triage
}`,
      'phases/triage.prs': `@meta {
  id: "triage"
  syntax: "1.1.0"
  params: {
    severity: string = "all"
  }
}
@skills {
  triage: { description: "Triage" content: """Classify at {{severity}} level.""" }
}`,
    });

    expect(errors).toEqual([]);
    expect(text).toContain('Classify at all level.');
    expect(text).not.toContain('{{severity}}');
  });

  it('reports a missing required param when @use passes no args', async () => {
    const { errors } = await composeFrom({
      'project.prs': `@meta { id: "parent" syntax: "1.1.0" }
@skills {
  ops: { description: "Ops" content: """Base""" }
  @use ./phases/scan
}`,
      'phases/scan.prs': `@meta {
  id: "scan"
  syntax: "1.1.0"
  params: {
    scope: string
  }
}
@skills {
  scan: { description: "Scan" content: """Scan {{scope}} only.""" }
}`,
    });

    expect(errors.some((e) => e.message.includes('Failed to bind params for sub-skill'))).toBe(
      true
    );
  });

  it('keeps interpolating params in phase @restrictions (regression guard)', async () => {
    const { errors, text } = await composeFrom({
      'project.prs': `@meta { id: "parent" syntax: "1.1.0" }
@skills {
  ops: { description: "Ops" content: """Base""" }
  @use ./phases/triage(severity: "critical")
}`,
      'phases/triage.prs': `@meta {
  id: "triage"
  syntax: "1.1.0"
  params: {
    severity: string = "all"
  }
}
@restrictions {
  - "Never rank above {{severity}} threshold"
}
@skills {
  triage: { description: "Triage" content: """Classify.""" }
}`,
    });

    expect(errors).toEqual([]);
    expect(text).toContain('Never rank above critical threshold');
    expect(text).not.toContain('{{severity}}');
  });
});

describe('@extend with a path into a skill, as in the CLI resolver', () => {
  const BASE = `@meta { id: "t" syntax: "1.6.0" }
@skills {
  s: {
    description: "d"
    references: ["./a.md", "./b.md"]
    examples: ["one"]
    requires: ["lint"]
    scripts: ["a.sh"]
    allowedTools: ["Read"]
    inputs: { log: { description: "Log" options: ["a"] } }
  }
  map: { description: "d" metadata: { references: ["m"] l: ["m"] sub: { examples: ["m"] l: ["m"] } } }
  named: { description: "d" examples: { one: { input: "i" output: "o" } } }
}
`;

  const warn = vi.fn();

  async function skill(extend: string, name = 's'): Promise<Record<string, Value>> {
    warn.mockClear();
    const fs = new VirtualFileSystem({ 'project.prs': `${BASE}${extend}\n` });
    const logger = { verbose: vi.fn(), debug: vi.fn(), warn };
    const result = await new BrowserResolver({ fs, logger }).resolve('project.prs');
    expect(result.errors).toEqual([]);
    const content = result.canonicalAst?.blocks.find((block) => block.name === 'skills')?.content;
    if (content?.type !== 'ObjectContent') throw new Error('expected ObjectContent for skills');
    return content.properties[name] as Record<string, Value>;
  }

  const lists = [
    { property: 'references', written: ['./c.md'], merged: ['./a.md', './b.md', './c.md'] },
    { property: 'references', written: ['!./a.md', './c.md'], merged: ['./b.md', './c.md'] },
    { property: 'examples', written: ['two'], merged: ['one', 'two'] },
    { property: 'requires', written: ['test'], merged: ['lint', 'test'] },
    { property: 'scripts', written: ['b.sh'], merged: ['a.sh', 'b.sh'] },
    { property: 'allowedTools', written: ['Bash'], merged: ['Bash'] },
    { property: 'allowedTools', written: ['!Read', 'Bash'], merged: ['Bash'] },
  ];

  it.each(lists)(
    'should merge the list $written into $property',
    async ({ property, written, merged }) => {
      const dashes = written.map((item) => `- "${item}"`).join('\n');

      const byPath = await skill(`@extend skills.s.${property} {\n${dashes}\n}`);

      expect(byPath[property]).toEqual(merged);
      expect(byPath).toEqual(
        await skill(`@extend skills.s { ${property}: ${JSON.stringify(written)} }`)
      );
    }
  );

  it('should remove a tool of a base until the project adds it again', async () => {
    const removed = '@extend skills.s { allowedTools: ["!Read"] }\n';

    const { allowedTools } = await skill(removed);
    const again = await skill(`${removed}@extend skills.s { allowedTools: ["!Else", "Read"] }`);

    expect(allowedTools).toEqual([]);
    expect(again['allowedTools']).toEqual(['Read']);
  });

  it('should replace named examples with a list, as without a path', async () => {
    const { examples } = await skill('@extend skills.named.examples {\n  - "two"\n}', 'named');

    expect(examples).toEqual(['two']);
  });

  it('should keep a list when the body is empty, and add to one below a property', async () => {
    const { references, inputs } = await skill(
      '@extend skills.s.references { }\n@extend skills.s.inputs.log.options {\n  - "b"\n}'
    );

    expect(references).toEqual(['./a.md', './b.md']);
    expect(inputs).toEqual({ log: { description: 'Log', options: ['a', 'b'] } });
  });

  it('should append lists in an object body like the @extend of the skill', async () => {
    const byPath = await skill(
      `@extend skills.map.metadata { references: ["n"] l: ["n"] }
@extend skills.map.metadata.sub { examples: ["n"] l: ["n"] }`,
      'map'
    );
    const byName = await skill(
      `@extend skills.map {
  metadata: { references: ["n"] l: ["n"] sub: { examples: ["n"] l: ["n"] } }
}`,
      'map'
    );

    const both = ['m', 'n'];
    expect(byPath['metadata']).toEqual({
      references: both,
      l: both,
      sub: { examples: both, l: both },
    });
    // The history holds one entry for each `@extend`, as in the CLI
    const change = {
      property: 'metadata',
      source: 'project.prs',
      strategy: 'unknown',
      action: 'merged',
    };
    const { __layerTrace: twice, ...pathFields } = byPath;
    const { __layerTrace: once, ...nameFields } = byName;
    expect(pathFields).toEqual(nameFields);
    expect(twice).toEqual([change, change]);
    expect(once).toEqual([change]);
  });

  it('should keep contract fields called constructor and prototype', async () => {
    const added = '{ constructor: { description: "c" } prototype: { description: "p" } }';
    const names = ['log', 'constructor', 'prototype', 'b'];

    for (const extend of [`skills.s.inputs ${added}`, `skills.s { inputs: ${added} }`]) {
      const next = '@extend skills.s.inputs { b: { description: "b" } }';
      const { inputs } = await skill(`@extend ${extend}\n${next}`);
      expect(Object.keys(inputs as Record<string, Value>)).toEqual(names);
      expect(inputs).toMatchObject({ constructor: { description: 'c' }, b: { description: 'b' } });
    }
  });

  it('should not write the data of the resolver', async () => {
    const plain = await skill('');

    for (const key of ['__layerTrace', '__baseSource', '__referenceSources', '__rawFrontmatter']) {
      expect(await skill(`@extend skills.s.${key} { a: "b" }`)).toEqual(plain);
      expect(await skill(`@extend skills.s { ${key}: "b" }`)).toEqual(plain);
    }
  });

  it('should keep values of another type in a list', async () => {
    const numbers = '@extend skills.s.inputs.log { options: [1, 1] }';
    const list = await skill(`${numbers}\n@extend skills.s.inputs.log.options {\n  - "1"\n}`);
    const map = await skill(`${numbers}\n@extend skills.s.inputs.log { options: ["1", "a"] }`);

    expect(list['inputs']).toEqual({ log: { description: 'Log', options: ['a', 1, '1'] } });
    expect(map).toEqual(list);
  });

  it.each([
    ['@extend skills.named.examples {\n  - "two"\n}', 'named', ['two']],
    ['@extend skills.named { examples: ["two"] }', 'named', ['two']],
    ['@extend skills.s.examples { two: { input: "i" } }', 's', { two: { input: 'i' } }],
    ['@extend skills.s { examples: { two: { input: "i" } } }', 's', { two: { input: 'i' } }],
  ])('should warn about the lost examples: %s', async (statement, name, examples) => {
    expect((await skill(statement, name))['examples']).toEqual(examples);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/^@extend at project\.prs:\d+ replaces the "examples"/)
    );
  });

  it('should merge into maps, texts and texts with fields like the CLI', async () => {
    const own = '@extend skills.s { own: { type: "TextContent" a: "1" } }\n';
    const text = '@extend skills.s { own: { t: """T""" a: "1" } }\n';
    const mixed = '@extend skills.s { own: { a: "1" } }\n@extend skills.s.own { """T""" b: "2" }\n';

    for (const write of ['@extend skills.s { own: X }', '@extend skills.s.own X']) {
      const added = async (base: string, value: string): Promise<Value | undefined> =>
        (await skill(base + write.replace('X', value)))['own'];

      const kept = { type: 'TextContent', a: '1', c: '3' };
      const list = { type: 'ArrayContent', elements: ['x'] };
      const plain = '@extend skills.s { own: { a: "1" } }\n';
      expect(await added(plain, '{ type: "ArrayContent" elements: ["x"] }')).toEqual({
        a: '1',
        ...list,
      });
      expect(await added(own, '{ c: "3" }')).toEqual(kept);
      expect(await added(text, '{ t: { c: "3" } }')).toEqual({ t: { c: '3' }, a: '1' });
      expect(await added(mixed, '{ c: "3" }')).toMatchObject({
        type: 'MixedContent',
        text: { value: 'T' },
        properties: { a: '1', b: '2', c: '3' },
      });
    }
  });

  it('should write each item of a new list once', async () => {
    const { requires } = await skill('@extend skills.named { requires: ["a", "a"] }', 'named');

    expect(requires).toEqual(['a']);
  });

  it('should warn about a negation without an entry', async () => {
    const { references } = await skill('@extend skills.s { references: ["!../a.md"] }');

    expect(references).toEqual(['./a.md', './b.md']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Negation "!../a.md" did not match'));
  });

  it('should not warn about examples below another property', async () => {
    await skill('@extend skills.map.metadata.sub.examples { a: "1" }', 'map');

    expect(warn).not.toHaveBeenCalled();
  });

  it('should take no key of the resolver into a new skill', async () => {
    const fields = '{ description: "N" __layerTrace: "x" sealed: ["description"] }';

    for (const statement of [`@extend skills.new ${fields}`, `@extend skills { new: ${fields} }`]) {
      expect(await skill(statement, 'new')).toEqual({ description: 'N', sealed: ['description'] });
    }
  });

  it('should replace a list with a value of another shape', async () => {
    const { requires } = await skill('@extend skills.s { requires: { a: "1" } }');

    expect(requires).toEqual({ a: '1' });
  });

  it('should keep the places in a text with a parameter', async () => {
    const line = '  note: """{{team}} new"""';
    const base = `@meta { id: "b" syntax: "1.6.0" params: { team: string } }
@skills { s: { description: "d" note: """old""" } }
@extend skills.s {
${line}
}`;
    const project = '@meta { id: "p" syntax: "1.6.0" }\n@inherit ./base(team: "T")';
    const fs = new VirtualFileSystem({ 'base.prs': base, 'project.prs': project });

    const { canonicalAst } = await new BrowserResolver({ fs }).resolve('project.prs');

    const skills = canonicalAst?.blocks.find((block) => block.name === 'skills')
      ?.content as ObjectContent;
    const note = (skills.properties['s'] as Record<string, Value>)['note'] as TextContent;
    const place = { file: 'base.prs', line: 4, column: line.indexOf('"""') + 4 };
    expect(note).toMatchObject({ value: 'T new', loc: place });
    expect(note.loc[TEXT_PARTS]).toEqual([
      expect.objectContaining({ text: 'T new', loc: expect.objectContaining(place) }),
    ]);
  });

  it('should compare the paths of a negation without their notation', async () => {
    const { references } = await skill(
      '@extend skills.s { references: ["!a.md", "!./docs//../b.md", "c.md"] }'
    );

    expect(references).toEqual(['c.md']);
  });

  it.each(['sealed', 'composedFrom', 'references', 'content'])(
    'should keep a contract field with the name %s',
    async (name) => {
      const { inputs } = await skill(
        `@extend skills.s.inputs { ${name}: { description: "first" type: string } }
@extend skills.s.inputs { ${name}: { description: "second" } }`
      );

      expect(inputs).toMatchObject({
        log: { description: 'Log' },
        [name]: { description: 'second', type: expect.anything() },
      });
    }
  );
});
