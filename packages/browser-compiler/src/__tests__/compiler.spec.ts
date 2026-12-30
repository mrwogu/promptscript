import { describe, it, expect, vi } from 'vitest';
import {
  compile,
  compileFor,
  VirtualFileSystem,
  BrowserCompiler,
  createBrowserCompiler,
  getBundledRegistryFiles,
} from '../index.js';
import type { Formatter } from '@promptscript/formatters';
import type { CanonicalProgram, OutputConvention } from '@promptscript/core';

describe('compile', () => {
  it('compiles a file that starts with a byte order mark', async () => {
    const result = await compile(
      { 'project.prs': '\uFEFF@meta { id: "a" syntax: "1.0.0" }\n@identity { """x""" }' },
      'project.prs',
      { formatters: [{ name: 'claude' }] }
    );

    expect(result.errors).toEqual([]);
    expect(result.success).toBe(true);
  });

  it('compiles identical composed skill text from different virtual roots', async () => {
    const outputs: string[] = [];
    for (const root of ['first/project', 'second/project']) {
      const result = await compile(
        {
          [`${root}/project.prs`]: `@meta { id: "portable" syntax: "1.2.0" }
@skills {
  deploy: { description: "Deploy" content: "Start deployment." }
  @use ./phases/check
}`,
          [`${root}/phases/check.prs`]: `@meta { id: "check" syntax: "1.2.0" }
@skills { check: { description: "Check" content: "Check the deployment." } }`,
        },
        `${root}/project.prs`,
        { formatters: [{ name: 'claude', config: { version: 'full' } }] }
      );

      expect(result).toMatchObject({ errors: [], success: true });
      const content = result.outputs.get('.claude/skills/deploy/SKILL.md')?.content;
      expect(content).toMatchInlineSnapshot(`
        "---
        name: 'deploy'
        description: 'Deploy'
        ---

        Start deployment.

        ## Phase 1: check

        <!-- composed-from: phases/check.prs -->

        ### Instructions

        Check the deployment.
        "
      `);
      expect(content).not.toContain(root);
      outputs.push(content!);
    }
    expect(outputs[0]).toBe(outputs[1]);
  });

  it('keeps phases with the same file name apart in the marker', async () => {
    const phase = (name: string): string => `@meta { id: "${name}" syntax: "1.2.0" }
@skills { ${name}: { description: "${name}" content: "Run ${name}." } }`;
    const result = await compile(
      {
        'app/project.prs': `@meta { id: "portable" syntax: "1.2.0" }
@skills {
  deploy: { description: "Deploy" content: "Start deployment." }
  @use ./a/check
  @use ./b/check
}`,
        'app/a/check.prs': phase('first'),
        'app/b/check.prs': phase('second'),
      },
      'app/project.prs',
      { formatters: [{ name: 'claude', config: { version: 'full' } }] }
    );

    expect(result).toMatchObject({ errors: [], success: true });
    const content = result.outputs.get('.claude/skills/deploy/SKILL.md')?.content;
    expect(content).toContain('<!-- composed-from: a/check.prs -->');
    expect(content).toContain('<!-- composed-from: b/check.prs -->');
    expect(content).not.toContain('app/');
  });

  it('should compile a simple file', async () => {
    const files = {
      'project.prs': `
        @meta {
          id: "test-project"
          syntax: "1.0.0"
        }
        @identity {
          """You are a helpful assistant."""
        }
      `,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.outputs.size).toBeGreaterThan(0);

    // Check that Claude output exists
    const claudeOutput = result.outputs.get('CLAUDE.md');
    expect(claudeOutput).toBeDefined();
    expect(claudeOutput?.content).toContain('helpful assistant');
  });

  it('should compile a virtual portable script to every native hook target', async () => {
    const files = {
      'project.prs': `@meta {
  id: "portable-script"
  syntax: "1.4.0"
}
@hooks {
  check: {
    event: "post-tool-use"
    script: {
      path: ".promptscript/scripts/check.mjs"
      interpreter: "node"
      args: ["--strict"]
    }
    cwd: "project"
  }
}
`,
      '.promptscript/scripts/check.mjs': 'process.exit(0);\n',
    };

    const result = await compile(files, 'project.prs', {
      formatters: [
        { name: 'claude', config: { version: 'full' } },
        { name: 'cursor', config: { version: 'full' } },
        { name: 'codex', config: { version: 'full' } },
        { name: 'factory', config: { version: 'full' } },
        { name: 'gemini', config: { version: 'full' } },
        { name: 'github', config: { version: 'full' } },
        { name: 'grok', config: { version: 'full' } },
        { name: 'windsurf', config: { version: 'full' } },
      ],
    });

    expect(result.success).toBe(true);
    expect([...result.outputs.keys()]).toEqual(
      expect.arrayContaining([
        '.claude/settings.json',
        '.cursor/hooks.json',
        '.codex/hooks.json',
        '.factory/hooks.json',
        '.gemini/settings.json',
        '.github/hooks/promptscript.json',
        '.grok/hooks/promptscript.json',
        '.windsurf/hooks.json',
      ])
    );
  });

  it('should report missing virtual hook scripts during compilation', async () => {
    const result = await compile(
      {
        'project.prs': `@meta {
  id: "missing-script"
  syntax: "1.4.0"
}
@hooks {
  check: {
    event: "post-tool-use"
    script: {
      path: ".promptscript/scripts/missing.mjs"
      interpreter: "node"
    }
  }
}
`,
      },
      'project.prs'
    );

    expect(result.success).toBe(false);
    expect(result.errors).toEqual([
      expect.objectContaining({
        code: 'PS2001',
        message: expect.stringContaining('script not found'),
      }),
    ]);
  });

  it('should compile hook scripts from an explicit virtual project root', async () => {
    const files = {
      'workspace/config/project.prs': `@meta {
  id: "custom-layout"
  syntax: "1.4.0"
}
@hooks {
  check: {
    event: "post-tool-use"
    script: {
      path: ".promptscript/scripts/check.mjs"
      interpreter: "node"
    }
  }
}
`,
      'workspace/.promptscript/scripts/check.mjs': 'process.exit(0);\n',
    };

    const result = await compile(files, 'workspace/config/project.prs', {
      projectRoot: 'workspace',
      formatters: [{ name: 'factory', config: { version: 'full' } }],
    });

    expect(result.success).toBe(true);
    expect(result.outputs.has('.factory/hooks.json')).toBe(true);
  });

  it('should return errors for invalid syntax', async () => {
    const files = {
      'project.prs': `
        @meta {
          id: "invalid
        }
      `,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('should report replace modifiers declared with syntax 1.2.0 after resolution', async () => {
    const files = {
      'project.prs': `@meta { id: "test" syntax: "1.2.0" }
@standards {
  testing: ["Use Jest"]
}
@extend standards {
  testing!: ["Use Vitest"]
}
`,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(true);
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'PS018',
          message: expect.stringContaining('regular-block-replace'),
        }),
      ])
    );
  });

  it('should report explicit overrides declared below syntax 1.5.0', async () => {
    const files = {
      'project.prs': `@meta { id: "test" syntax: "1.4.0" }
@standards { testing: ["Use Jest"] }
@override standards.testing { ["Use Vitest"] }
`,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(true);
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'PS018',
          message: expect.stringContaining('explicit-override'),
          location: expect.objectContaining({ file: 'project.prs', line: 3, column: 1 }),
        }),
      ])
    );
  });

  it('should retain syntax warnings when explicit override resolution fails', async () => {
    const files = {
      'project.prs': `@meta { id: "test" syntax: "1.4.0" }
@standards { testing: ["Use Jest"] }
@override standards.missing { true }
`,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(false);
    expect(result.errors).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('does not exist at segment "missing"'),
      }),
    ]);
    expect(result.warnings).toEqual([
      expect.objectContaining({
        ruleId: 'PS018',
        message: expect.stringContaining('explicit-override'),
      }),
    ]);
  });

  it('should honor configured syntax compatibility severity on override errors', async () => {
    const files = {
      'project.prs': `@meta { id: "test" syntax: "1.4.0" }
@standards { testing: ["Use Jest"] }
@override standards.missing { true }
`,
    };

    const errorResult = await compile(files, 'project.prs', {
      validator: { rules: { 'syntax-version-compat': 'error' } },
    });
    const offResult = await compile(files, 'project.prs', {
      validator: { rules: { 'syntax-version-compat': 'off' } },
    });

    expect(errorResult.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message: expect.stringContaining('does not exist at segment "missing"'),
        }),
        expect.objectContaining({
          code: 'PS018',
          message: expect.stringContaining('explicit-override'),
        }),
      ])
    );
    expect(errorResult.warnings).toEqual([]);
    expect(offResult.errors).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('does not exist at segment "missing"'),
      }),
    ]);
    expect(offResult.warnings).toEqual([]);
  });

  it('should report and format section header overrides in browser builds', async () => {
    const files = {
      'project.prs': `@meta { id: "test" syntax: "1.4.0" }
@restrictions {
  @header "Forbidden Practices"
  - "No unsafe casts"
}
`,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(true);
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'PS018',
          message: expect.stringContaining('section-header-override'),
          location: expect.objectContaining({
            file: 'project.prs',
            line: 3,
            column: 3,
          }),
        }),
      ])
    );
    expect(result.outputs.get('CLAUDE.md')?.content).toContain('## Forbidden Practices');
    expect(result.outputs.get('CLAUDE.md')?.content).toContain('No unsafe casts');
  });

  it('should consume a registered initial heading once at syntax 1.5.0', async () => {
    const files = {
      'project.prs': `@meta { id: "test" syntax: "1.5.0" }
@identity {
  """## Localized Project
  Project details"""
}
`,
    };

    const result = await compile(files, 'project.prs');
    const content = result.outputs.get('CLAUDE.md')?.content ?? '';

    expect(result.success).toBe(true);
    expect(content.match(/Localized Project/g)).toHaveLength(1);
    expect(content).toContain('Project details');
    expect(content).not.toContain('## Project\n');
  });

  it('should return error for missing entry file', async () => {
    const files = {
      'other.prs': '@meta { id: "other" syntax: "1.0.0" }',
    };

    const result = await compile(files, 'missing.prs');

    expect(result.success).toBe(false);
    expect(result.errors.some((e) => e.message.includes('not found'))).toBe(true);
  });

  it('should support inheritance with bundled registry', async () => {
    const files = {
      'project.prs': `@meta {
  id: "test-project"
  syntax: "1.0.0"
}
@inherit @core/base`,
    };

    const result = await compile(files, 'project.prs', { bundledRegistry: true });

    if (!result.success) {
      console.log('Inheritance test errors:', JSON.stringify(result.errors, null, 2));
    }

    expect(result.success).toBe(true);

    // Should include content from @core/base
    const claudeOutput = result.outputs.get('CLAUDE.md');
    expect(claudeOutput?.content).toContain('helpful, accurate, and thoughtful');
  });

  it('should support @use imports', async () => {
    const files = {
      'project.prs': `@meta {
  id: "test-project"
  syntax: "1.0.0"
}
@use @core/quality`,
    };

    const result = await compile(files, 'project.prs');

    if (!result.success) {
      console.log('Use test errors:', JSON.stringify(result.errors, null, 2));
    }

    expect(result.success).toBe(true);

    // Should include content from @core/quality
    const claudeOutput = result.outputs.get('CLAUDE.md');
    expect(claudeOutput?.content).toContain('code quality');
  });

  it('should compile multi-file projects', async () => {
    const files = {
      'project.prs': `@meta {
  id: "test-project"
  syntax: "1.0.0"
}
@inherit ./base
@identity {
  """Child identity adds to parent."""
}`,
      'base.prs': `@meta {
  id: "base"
  syntax: "1.0.0"
}
@identity {
  """Base assistant identity."""
}`,
    };

    const result = await compile(files, 'project.prs');

    if (!result.success) {
      console.log('Multi-file test errors:', JSON.stringify(result.errors, null, 2));
    }

    expect(result.success).toBe(true);
    const claudeOutput = result.outputs.get('CLAUDE.md');
    // Both parent and child identity should be present (merged)
    expect(claudeOutput?.content).toContain('Base assistant identity');
    expect(claudeOutput?.content).toContain('Child identity');
  });

  it('should accept Map as files input', async () => {
    const files = new Map([
      [
        'project.prs',
        `
        @meta { id: "map-test" syntax: "1.0.0" }
        @identity { """Map test identity.""" }
      `,
      ],
    ]);

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(true);
    expect(result.outputs.get('CLAUDE.md')?.content).toContain('Map test identity');
  });
});

describe('compileFor', () => {
  it('should compile for a specific formatter', async () => {
    const files = {
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test identity.""" }
      `,
    };

    const result = await compileFor(files, 'project.prs', 'claude');

    expect(result.success).toBe(true);
    expect(result.outputs.has('CLAUDE.md')).toBe(true);
    // Should only have claude output, not all formatters
    // (Note: some formatters may produce additional files)
  });
});

describe('BrowserCompiler', () => {
  it('should allow creating compiler with custom formatters', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    const compiler = new BrowserCompiler({
      fs,
      formatters: ['claude', 'github'],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    expect(result.outputs.has('CLAUDE.md')).toBe(true);
    // GitHub produces multiple files
    expect(Array.from(result.outputs.keys()).some((k) => k.includes('copilot'))).toBe(true);
  });

  it('should track compilation stats', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    const compiler = new BrowserCompiler({ fs });
    const result = await compiler.compile('project.prs');

    expect(result.stats.resolveTime).toBeGreaterThanOrEqual(0);
    expect(result.stats.validateTime).toBeGreaterThanOrEqual(0);
    expect(result.stats.formatTime).toBeGreaterThanOrEqual(0);
    expect(result.stats.totalTime).toBeGreaterThanOrEqual(0);
  });

  it('should reject formatter paths that escape the virtual project', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': '@meta { id: "test" syntax: "1.0.0" }',
    });
    const formatter: Formatter = {
      name: 'invalid',
      outputPath: '../outside.md',
      description: 'Invalid path formatter',
      defaultConvention: 'markdown',
      format: vi.fn(() => ({ path: '../outside.md', content: '# Invalid' })),
      getSkillBasePath: () => null,
      getSkillFileName: () => null,
      referencesMode: () => 'none',
    };

    const compiler = new BrowserCompiler({ fs, formatters: [formatter] });
    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(false);
    expect(result.errors[0]?.message).toContain(
      'Output planning failed: Output path must be project-relative and contained'
    );
    expect(result.outputPlan?.files).toEqual([]);
  });
});

describe('BrowserCompiler advanced', () => {
  it('should handle formatter config objects', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    const compiler = new BrowserCompiler({
      fs,
      formatters: [{ name: 'claude', config: { enabled: true, version: 'full' } }],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    expect(result.outputs.has('CLAUDE.md')).toBe(true);
  });

  it('should compile Factory split rules in the browser', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "factory-split" syntax: "1.0.0" }
        @identity { """You are a Factory assistant.""" }
        @standards {
          security: ["Validate all inputs"]
          git: { format: "Conventional Commits" }
        }
      `,
    });
    const compiler = new BrowserCompiler({
      fs,
      formatters: [
        {
          name: 'factory',
          config: { version: 'multifile', rulesMode: 'split' },
        },
      ],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    expect(result.outputs.has('AGENTS.md')).toBe(true);
    expect(result.outputs.has('.factory/rules/standards/security.md')).toBe(true);
    expect(result.outputs.has('.factory/rules/git-workflows.md')).toBe(true);
    expect(result.outputOwners?.get('.factory/rules/standards/security.md')).toBe('factory');
  });

  it('should report an actionable error for Factory simple split rules', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': '@meta { id: "factory-split" syntax: "1.0.0" }',
    });
    const compiler = new BrowserCompiler({
      fs,
      formatters: [
        {
          name: 'factory',
          config: { version: 'simple', rulesMode: 'split' },
        },
      ],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(false);
    expect(result.errors[0]?.message).toContain(
      "Factory rulesMode 'split' requires version 'multifile' or 'full'"
    );
  });

  it('should preserve hook compatibility warnings from formatters', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "github-hooks" syntax: "1.4.0" }
        @hooks {
          validate: {
            event: "pre-tool-use"
            command: ["pnpm", "run", "typecheck"]
          }
        }
      `,
    });
    const compiler = new BrowserCompiler({
      fs,
      formatters: [{ name: 'github', config: { version: 'simple' } }],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: 'PS4002',
          message: 'Target "github" version "simple" cannot emit @hooks and will omit them.',
        }),
      ])
    );
  });

  it('should throw for unknown formatter name', () => {
    const fs = new VirtualFileSystem({});

    expect(() => {
      new BrowserCompiler({
        fs,
        formatters: ['unknown-formatter'],
      });
    }).toThrow('Unknown formatter');
  });

  it('should use default formatters when none specified', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    const compiler = new BrowserCompiler({ fs });
    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    // Should have multiple formatter outputs
    expect(result.outputs.size).toBeGreaterThan(1);
  });

  it('should return configured formatters via getFormatters', () => {
    const fs = new VirtualFileSystem({});

    const compiler = new BrowserCompiler({
      fs,
      formatters: ['claude', 'github'],
    });

    const formatters = compiler.getFormatters();

    expect(formatters).toHaveLength(2);
    expect(formatters.map((f) => f.name)).toContain('claude');
    expect(formatters.map((f) => f.name)).toContain('github');
  });

  it('should clear cache via clearCache method', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "test" syntax: "1.0.0" }`,
    });

    const compiler = new BrowserCompiler({ fs, cache: true });

    await compiler.compile('project.prs');
    compiler.clearCache();
    // Should not throw and should work normally after clearing cache
    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
  });

  it('should handle convention name in config', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    // Use a built-in convention name
    const compiler = new BrowserCompiler({
      fs,
      formatters: [{ name: 'claude', config: { convention: 'xml' } }],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
  });

  it('should handle output path in config', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    const compiler = new BrowserCompiler({
      fs,
      formatters: [{ name: 'claude', config: { output: 'custom/CLAUDE.md' } }],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
  });

  it('should handle prettier options', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    const compiler = new BrowserCompiler({
      fs,
      formatters: ['claude'],
      prettier: {
        tabWidth: 4,
        proseWrap: 'always',
        printWidth: 100,
      },
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
  });

  it('should handle validation errors', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    const compiler = new BrowserCompiler({ fs });
    const result = await compiler.compile('project.prs');

    // Empty id should trigger validation error
    expect(result.success).toBe(false);
    expect(result.errors.some((e) => e.code !== 'PS0000')).toBe(true);
  });

  it('should include warnings from validation', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    const compiler = new BrowserCompiler({ fs });
    const result = await compiler.compile('project.prs');

    // Warnings array should exist even if empty
    expect(Array.isArray(result.warnings)).toBe(true);
  });

  it('should report resolve stage errors with timing', async () => {
    const fs = new VirtualFileSystem({});

    const compiler = new BrowserCompiler({ fs });
    const result = await compiler.compile('missing.prs');

    expect(result.success).toBe(false);
    expect(result.stats.resolveTime).toBeGreaterThanOrEqual(0);
    expect(result.stats.totalTime).toBeGreaterThanOrEqual(0);
  });

  it('should handle circular dependencies during compile', async () => {
    const fs = new VirtualFileSystem({
      'a.prs': `@meta { id: "a" syntax: "1.0.0" }
@inherit ./b`,
      'b.prs': `@meta { id: "b" syntax: "1.0.0" }
@inherit ./a`,
    });

    const compiler = new BrowserCompiler({ fs });
    const result = await compiler.compile('a.prs');

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('Circular');
  });

  it('should disable caching when cache option is false', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "test" syntax: "1.0.0" }`,
    });

    const compiler = new BrowserCompiler({ fs, cache: false });

    const result1 = await compiler.compile('project.prs');
    const result2 = await compiler.compile('project.prs');

    expect(result1.success).toBe(true);
    expect(result2.success).toBe(true);
  });

  it('should use custom logger', async () => {
    const logs: string[] = [];
    const logger = {
      debug: (msg: string) => logs.push(`debug: ${msg}`),
      verbose: (msg: string) => logs.push(`verbose: ${msg}`),
      info: (msg: string) => logs.push(`info: ${msg}`),
      warn: (msg: string) => logs.push(`warn: ${msg}`),
      error: (msg: string) => logs.push(`error: ${msg}`),
    };

    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "test" syntax: "1.0.0" }`,
    });

    const compiler = new BrowserCompiler({ fs, logger });
    await compiler.compile('project.prs');

    expect(logs.some((l) => l.includes('verbose'))).toBe(true);
  });

  it('should accept formatter instance directly', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    // Create a mock formatter instance
    const mockFormatter: Formatter = {
      name: 'mock',
      outputPath: 'mock.md',
      description: 'Mock formatter',
      defaultConvention: 'markdown',
      format: vi.fn().mockReturnValue({
        path: 'mock.md',
        content: '# Mock output',
      }),
    };

    const compiler = new BrowserCompiler({
      fs,
      formatters: [mockFormatter],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    expect(result.outputs.has('mock.md')).toBe(true);
    expect(mockFormatter.format).toHaveBeenCalled();
  });

  it('should invoke canonical formatter capabilities', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @context {
          first: "one"
          """Middle."""
          second: "two"
        }
      `,
    });
    const formatCanonical = vi.fn((program: CanonicalProgram) => ({
      path: 'canonical.md',
      content: program.type,
    }));
    const formatter: Formatter & {
      formatCanonical: typeof formatCanonical;
    } = {
      name: 'canonical',
      outputPath: 'canonical.md',
      description: 'Canonical formatter',
      defaultConvention: 'markdown',
      format: vi.fn(() => {
        throw new Error('Legacy formatter path should not run');
      }),
      formatCanonical,
    };
    const compiler = new BrowserCompiler({
      fs,
      formatters: [formatter],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    expect(formatCanonical).toHaveBeenCalledOnce();
    expect(result.outputs.get('canonical.md')?.content).toContain('CanonicalProgram');
    const canonical = formatCanonical.mock.calls[0]![0];
    expect(canonical.blocks[0]!.body.entries.map((entry) => entry.type)).toEqual([
      'FieldEntry',
      'TextEntry',
      'FieldEntry',
    ]);
  });

  it('should handle formatter that produces additional files', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    // Create a mock formatter that returns additional files
    const mockFormatter: Formatter = {
      name: 'multi-file',
      outputPath: 'main.md',
      description: 'Multi-file formatter',
      defaultConvention: 'markdown',
      format: vi.fn().mockReturnValue({
        path: 'main.md',
        content: '# Main',
        additionalFiles: [
          { path: 'additional1.md', content: '# Additional 1' },
          { path: 'additional2.md', content: '# Additional 2' },
        ],
      }),
    };

    const compiler = new BrowserCompiler({
      fs,
      formatters: [mockFormatter],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    expect(result.outputs.has('main.md')).toBe(true);
    expect(result.outputs.has('additional1.md')).toBe(true);
    expect(result.outputs.has('additional2.md')).toBe(true);
  });

  it('should handle formatter that throws error', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    // Create a mock formatter that throws
    const mockFormatter: Formatter = {
      name: 'failing',
      outputPath: 'fail.md',
      description: 'Failing formatter',
      defaultConvention: 'markdown',
      format: vi.fn().mockImplementation(() => {
        throw new Error('Formatter crashed');
      }),
    };

    const compiler = new BrowserCompiler({
      fs,
      formatters: [mockFormatter],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(false);
    expect(result.errors.some((e) => e.code === 'PS4000')).toBe(true);
    expect(result.errors.some((e) => e.message.includes('Formatter crashed'))).toBe(true);
  });

  it('should handle custom conventions from customConventions option', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    const customConvention: OutputConvention = {
      name: 'custom',
      description: 'Custom convention',
      section: {
        start: '## {{name}}',
        end: '',
      },
    };

    const compiler = new BrowserCompiler({
      fs,
      formatters: [{ name: 'claude', config: { convention: 'myCustom' } }],
      customConventions: { myCustom: customConvention },
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
  });

  it('should handle version in target config', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    const compiler = new BrowserCompiler({
      fs,
      formatters: [{ name: 'claude', config: { version: 'lite' } }],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
  });
});

describe('createBrowserCompiler', () => {
  it('should create a BrowserCompiler instance', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "test" syntax: "1.0.0" }`,
    });

    const compiler = createBrowserCompiler({ fs });

    expect(compiler).toBeInstanceOf(BrowserCompiler);

    const result = await compiler.compile('project.prs');
    expect(result.success).toBe(true);
  });

  it('should accept formatter constructor function', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `
        @meta { id: "test" syntax: "1.0.0" }
        @identity { """Test.""" }
      `,
    });

    // Create a formatter constructor function
    const FormatterClass = function (this: Formatter) {
      this.name = 'constructor-test';
      this.outputPath = 'constructor.md';
      this.description = 'Constructor test formatter';
      this.defaultConvention = 'markdown';
      this.format = () => ({
        path: 'constructor.md',
        content: '# From Constructor',
      });
    } as unknown as new () => Formatter;

    const compiler = new BrowserCompiler({
      fs,
      formatters: [FormatterClass],
    });

    const result = await compiler.compile('project.prs');

    expect(result.success).toBe(true);
    expect(result.outputs.has('constructor.md')).toBe(true);
    expect(result.outputs.get('constructor.md')?.content).toBe('# From Constructor');
  });
});

describe('getBundledRegistryFiles', () => {
  it('should return all bundled files', () => {
    const files = getBundledRegistryFiles();

    expect(files['@core/base.prs']).toBeDefined();
    expect(files['@core/quality.prs']).toBeDefined();
    expect(files['@core/security.prs']).toBeDefined();
  });

  it('should contain valid PRS content', () => {
    const files = getBundledRegistryFiles();

    expect(files['@core/base.prs']).toContain('@meta');
    expect(files['@core/base.prs']).toContain('@identity');
  });
});

describe('envVars interpolation', () => {
  it('should interpolate environment variables when envVars option is provided', async () => {
    const files = {
      'project.prs': `
        @meta {
          id: "test-project"
          syntax: "1.0.0"
        }
        @identity {
          """
          API Key: \${API_KEY}
          Project: \${PROJECT_NAME}
          """
        }
      `,
    };

    const result = await compile(files, 'project.prs', {
      envVars: {
        API_KEY: 'sk-test-123',
        PROJECT_NAME: 'my-project',
      },
    });

    expect(result.success).toBe(true);
    const claudeOutput = result.outputs.get('CLAUDE.md');
    expect(claudeOutput?.content).toContain('API Key: sk-test-123');
    expect(claudeOutput?.content).toContain('Project: my-project');
  });

  it('should use default values for missing env vars', async () => {
    const files = {
      'project.prs': `
        @meta {
          id: "test-project"
          syntax: "1.0.0"
        }
        @identity {
          """
          apiKey: \${API_KEY:-default-key}
          timeout: \${TIMEOUT:-30}
          """
        }
      `,
    };

    const result = await compile(files, 'project.prs', {
      envVars: {
        API_KEY: 'provided-key',
        // TIMEOUT is not provided, should use default
      },
    });

    expect(result.success).toBe(true);
    const claudeOutput = result.outputs.get('CLAUDE.md');
    expect(claudeOutput?.content).toContain('provided-key');
    expect(claudeOutput?.content).toContain('timeout: 30');
  });

  it('should not interpolate when envVars is not provided', async () => {
    const files = {
      'project.prs': `
        @meta {
          id: "test-project"
          syntax: "1.0.0"
        }
        @identity {
          """
          Value is: \${SOME_VAR}
          """
        }
      `,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(true);
    const claudeOutput = result.outputs.get('CLAUDE.md');
    // Without envVars, the ${SOME_VAR} should remain unchanged
    expect(claudeOutput?.content).toContain('${SOME_VAR}');
  });

  it('should not interpolate when envVars is empty', async () => {
    const files = {
      'project.prs': `
        @meta {
          id: "test-project"
          syntax: "1.0.0"
        }
        @identity {
          """
          Value is: \${EMPTY_VAR}
          """
        }
      `,
    };

    const result = await compile(files, 'project.prs', {
      envVars: {},
    });

    expect(result.success).toBe(true);
    const claudeOutput = result.outputs.get('CLAUDE.md');
    // With empty envVars object, interpolation should not happen
    expect(claudeOutput?.content).toContain('${EMPTY_VAR}');
  });

  it('should interpolate in inherited files', async () => {
    const files = {
      'base.prs': `
        @meta { id: "base" syntax: "1.0.0" }
        @identity {
          """Base with \${BASE_VAR}"""
        }
      `,
      'project.prs': `
        @meta { id: "project" syntax: "1.0.0" }
        @inherit ./base
        @identity {
          """Child with \${CHILD_VAR}"""
        }
      `,
    };

    const result = await compile(files, 'project.prs', {
      envVars: {
        BASE_VAR: 'base-value',
        CHILD_VAR: 'child-value',
      },
    });

    expect(result.success).toBe(true);
    const claudeOutput = result.outputs.get('CLAUDE.md');
    // When inheriting, base content comes first, child content follows
    expect(claudeOutput?.content).toContain('base-value');
    expect(claudeOutput?.content).toContain('child-value');
  });

  it('should interpolate template variables in inherited files', async () => {
    const files = {
      'base.prs': `
        @meta {
          id: "base"
          syntax: "1.0.0"
          params: {
            projectName: string
            port: number = 3000
            testFramework: enum("vitest", "jest") = "vitest"
          }
        }
        @identity {
          """Working on {{projectName}}."""
        }
        @context {
          project: {{projectName}}
          port: {{port}}
          testing: {{testFramework}}
        }
      `,
      'project.prs': `
        @meta {
          id: "project"
          syntax: "1.0.0"
        }
        @inherit ./base(projectName: "MyApp", port: 8080)
      `,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(true);
    const claudeOutput = result.outputs.get('CLAUDE.md');
    // Template interpolation: {{projectName}} should become "MyApp"
    expect(claudeOutput?.content).toContain('MyApp');
    // Template variables should not remain
    expect(claudeOutput?.content).not.toContain('{{projectName}}');
  });

  it('should interpolate template variables in @use imports', async () => {
    const files = {
      'fragment.prs': `
        @meta {
          id: "fragment"
          syntax: "1.0.0"
          params: {
            componentName: string
          }
        }
        @identity {
          """Building {{componentName}} component."""
        }
      `,
      'project.prs': `
        @meta {
          id: "project"
          syntax: "1.0.0"
        }
        @use ./fragment(componentName: "Button")
      `,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(true);
    const claudeOutput = result.outputs.get('CLAUDE.md');
    expect(claudeOutput?.content).toContain('Button');
    expect(claudeOutput?.content).not.toContain('{{componentName}}');
  });

  it('should report error for missing required template parameter', async () => {
    const files = {
      'base.prs': `
        @meta {
          id: "base"
          syntax: "1.0.0"
          params: {
            projectName: string
          }
        }
        @identity {
          """Working on {{projectName}}."""
        }
      `,
      'project.prs': `
        @meta {
          id: "project"
          syntax: "1.0.0"
        }
        @inherit ./base
      `,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]?.message).toContain('projectName');
  });

  it('should report error for unknown template parameter', async () => {
    const files = {
      'base.prs': `
        @meta {
          id: "base"
          syntax: "1.0.0"
          params: {
            projectName: string
          }
        }
        @identity {
          """Working on {{projectName}}."""
        }
      `,
      'project.prs': `
        @meta {
          id: "project"
          syntax: "1.0.0"
        }
        @inherit ./base(projectName: "App", unknownParam: "value")
      `,
    };

    const result = await compile(files, 'project.prs');

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]?.message).toContain('unknownParam');
  });
});
