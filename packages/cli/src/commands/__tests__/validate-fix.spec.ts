import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  realpathSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fixSyntaxVersion, discoverPrsFiles, validateCommand } from '../validate.js';

describe('fixSyntaxVersion', () => {
  it('should update syntax version when target is higher', () => {
    const content = `@meta {
  id: "test"
  syntax: "1.0.0"
}

@agents {
  helper: { description: "test" content: "test" }
}
`;
    const result = fixSyntaxVersion(content, '1.0.0', '1.1.0');
    expect(result).toContain('syntax: "1.1.0"');
    expect(result).not.toContain('syntax: "1.0.0"');
  });

  it('should not downgrade syntax version', () => {
    const content = `@meta {
  id: "test"
  syntax: "1.1.0"
}
`;
    const result = fixSyntaxVersion(content, '1.1.0', '1.0.0');
    expect(result).toBeNull();
  });

  it('should return null when versions are equal', () => {
    const content = `@meta {
  id: "test"
  syntax: "1.0.0"
}
`;
    const result = fixSyntaxVersion(content, '1.0.0', '1.0.0');
    expect(result).toBeNull();
  });

  it('should only replace syntax within @meta block', () => {
    const content = `@meta {
  id: "test"
  syntax: "1.0.0"
}

@context {
  "The syntax: \\"1.0.0\\" is the old format"
}
`;
    const result = fixSyntaxVersion(content, '1.0.0', '1.1.0');
    expect(result).toContain('syntax: "1.1.0"');
    expect(result).toContain('The syntax: \\"1.0.0\\" is the old format');
  });

  it('should return null when no @meta block', () => {
    const content = `@identity { "test" }`;
    const result = fixSyntaxVersion(content, '1.0.0', '1.1.0');
    expect(result).toBeNull();
  });

  it('should handle braces inside strings in @meta block', () => {
    const content = `@meta {
  id: "test-{project}"
  syntax: "1.0.0"
}
`;
    const result = fixSyntaxVersion(content, '1.0.0', '1.1.0');
    expect(result).toContain('syntax: "1.1.0"');
    expect(result).toContain('id: "test-{project}"');
  });

  it('should ignore comment braces and escaped backslashes', () => {
    const content = `@meta # { ignored
{
  id: "test\\\\"
  # } ignored
  syntax: "1.0.0"
}
`;

    const result = fixSyntaxVersion(content, '1.0.0', '1.1.0', 0);

    expect(result).toContain('id: "test\\\\"');
    expect(result).toContain('syntax: "1.1.0"');
  });

  it('should ignore text blocks and nested objects before the syntax field', () => {
    const content = `@meta {
  description: """
  syntax: "1.0.0"
  """
  nested: { syntax: "1.0.0" }
  syntax: "1.0.0"
}
`;

    const result = fixSyntaxVersion(content, '1.0.0', '1.1.0');

    expect(result).toBe(`@meta {
  description: """
  syntax: "1.0.0"
  """
  nested: { syntax: "1.0.0" }
  syntax: "1.1.0"
}
`);
  });

  it('should ignore syntax text embedded in field names', () => {
    const content = `@meta {
  presyntax: "1.0.0"
  syntax-extra: "1.0.0"
  syntax: "1.0.0"
}
`;

    const result = fixSyntaxVersion(content, '1.0.0', '1.1.0');

    expect(result).toContain('presyntax: "1.0.0"');
    expect(result).toContain('syntax-extra: "1.0.0"');
    expect(result).toContain('syntax: "1.1.0"');
  });

  it.each([
    '@meta { syntax = "1.0.0" }',
    '@meta { syntax: 1.0.0 }',
    '@meta { syntax: "2.0.0" }',
    '@meta { syntax: "1.0.0 }',
    '@meta # no opening brace',
  ])('should reject malformed or mismatched syntax fields: %s', (content) => {
    expect(fixSyntaxVersion(content, '1.0.0', '1.1.0')).toBeNull();
  });

  it('should not read triple quotes inside a long fence as a delimiter', () => {
    const fence = '""""';
    const content = `@meta {
  id: "t"
  note: ${fence}
  one ${'"'.repeat(3)} } syntax: "1.0.0"
  ${fence}
  syntax: "1.0.0"
}
`;

    const result = fixSyntaxVersion(content, '1.0.0', '1.7.0');

    expect(result).toBe(content.replace('  syntax: "1.0.0"\n}', '  syntax: "1.7.0"\n}'));
  });
});

describe('discoverPrsFiles', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'prs-test-'));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('should find .prs files in a directory', () => {
    writeFileSync(join(tmpDir, 'project.prs'), '@meta { id: "test" syntax: "1.0.0" }');
    writeFileSync(join(tmpDir, 'context.prs'), '@context { "test" }');
    writeFileSync(join(tmpDir, 'readme.md'), '# Readme');

    const files = discoverPrsFiles(tmpDir);
    expect(files).toHaveLength(2);
    expect(files.every((f) => f.endsWith('.prs'))).toBe(true);
  });

  it('should find .prs files in subdirectories', () => {
    mkdirSync(join(tmpDir, 'sub'));
    writeFileSync(join(tmpDir, 'project.prs'), 'root');
    writeFileSync(join(tmpDir, 'sub', 'child.prs'), 'child');

    const files = discoverPrsFiles(tmpDir);
    expect(files).toHaveLength(2);
    expect(files.some((f) => f.includes('sub'))).toBe(true);
  });

  it('should return empty array for non-existent directory', () => {
    const files = discoverPrsFiles(join(tmpDir, 'nonexistent'));
    expect(files).toHaveLength(0);
  });

  it('should return empty array for directory with no .prs files', () => {
    writeFileSync(join(tmpDir, 'readme.md'), '# Readme');

    const files = discoverPrsFiles(tmpDir);
    expect(files).toHaveLength(0);
  });

  it('should not discover symbolic links by default', () => {
    const outsidePath = join(tmpDir, 'outside.txt');
    writeFileSync(outsidePath, '@meta { id: "outside" syntax: "1.0.0" }');
    symlinkSync(outsidePath, join(tmpDir, 'linked.prs'));

    const files = discoverPrsFiles(tmpDir);

    expect(files).toHaveLength(0);
  });

  it('should include symbolic links when requested', () => {
    const outsidePath = join(tmpDir, 'outside.txt');
    const linkedPath = join(tmpDir, 'linked.prs');
    writeFileSync(outsidePath, '@meta { id: "outside" syntax: "1.0.0" }');
    symlinkSync(outsidePath, linkedPath);

    expect(discoverPrsFiles(tmpDir, false, true)).toEqual([linkedPath]);
  });

  it('should propagate non-missing directory errors in strict mode', () => {
    const filePath = join(tmpDir, 'not-a-directory');
    writeFileSync(filePath, 'content');

    expect(() => discoverPrsFiles(filePath, true)).toThrow();
  });
});

describe('validateCommand --fix', () => {
  let tmpDir: string;
  let origCwd: string;
  let origExitCode: typeof process.exitCode;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'prs-fix-'));
    origCwd = process.cwd();
    process.chdir(tmpDir);
    origExitCode = process.exitCode;
    process.exitCode = undefined;
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    process.chdir(origCwd);
    process.exitCode = origExitCode;
    rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('should reject --fix with --format json', async () => {
    const logSpy = vi.spyOn(console, 'log');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await validateCommand({ fix: true, format: 'json' });

    expect(logSpy).not.toHaveBeenCalled();
    expect(errorSpy.mock.calls.join(' ')).toContain('--fix cannot be combined with --format json');
    expect(process.exitCode).toBe(1);
  });

  it('should reject an unknown --format before anything runs', async () => {
    const logSpy = vi.spyOn(console, 'log');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await validateCommand({ format: 'xml' });

    expect(logSpy).not.toHaveBeenCalled();
    expect(errorSpy.mock.calls.join(' ')).toContain('Invalid output format: xml');
    expect(process.exitCode).toBe(1);
  });

  it('should fix syntax version when blocks require higher version', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta {
  id: "test"
  syntax: "1.0.0"
}

@agents {
  helper: {
    description: "A helper"
    content: """
    You are a helper.
    """
  }
}
`
    );

    await validateCommand({ fix: true });

    const content = readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8');
    expect(content).toContain('syntax: "1.1.0"');
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Fixed'));
  });

  it('should raise the syntax version to 1.6.0 for prompt definitions', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta {
  id: "test"
  syntax: "1.5.0"
}

@prompts {
  review: {
    description: "Review a change"
    user: "Review this change."
  }
}
`
    );

    await validateCommand({ fix: true });

    const content = readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8');
    expect(content).toContain('syntax: "1.6.0"');
  });

  it('should only fix explicitly requested files', async () => {
    mkdirSync(join(tmpDir, 'custom'), { recursive: true });
    const requestedPath = join(tmpDir, 'custom', 'requested.prs');
    const otherPath = join(tmpDir, 'custom', 'other.prs');
    const content = `@meta {
  id: "test"
  syntax: "1.0.0"
}

@agents {
  helper: {
    description: "A helper"
    content: "You are a helper."
  }
}
`;
    writeFileSync(requestedPath, content);
    writeFileSync(otherPath, content);

    await validateCommand({ fix: true, files: ['custom/requested.prs'] });

    expect(readFileSync(requestedPath, 'utf-8')).toContain('syntax: "1.1.0"');
    expect(readFileSync(otherPath, 'utf-8')).toContain('syntax: "1.0.0"');
  });

  it('should fix syntax version when the replace modifier requires 1.3.0', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta {
  id: "test"
  syntax: "1.2.0"
}

@standards {
  testing: ["Use Jest"]
}

@extend standards {
  testing!: ["Use Vitest"]
}
`
    );

    await validateCommand({ fix: true });

    const content = readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8');
    expect(content).toContain('syntax: "1.3.0"');
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Fixed'));
  });

  it('should fix syntax version for inherited replacement usage', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'base.prs'),
      `@meta { id: "base" syntax: "1.3.0" }
@standards { testing: ["Use Jest"] }
@extend standards { testing!: ["Use Vitest"] }
`
    );
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta { id: "project" syntax: "1.2.0" }
@inherit ./base
`
    );

    await validateCommand({ fix: true });

    const content = readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8');
    expect(content).toContain('syntax: "1.3.0"');
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('project.prs'));
  });

  it('should fix syntax version for replacement usage from a composed skill', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'phase.prs'),
      `@meta { id: "phase" syntax: "1.3.0" }
@skills {
  phase: {
    description: "Run a phase"
    content: "Run phase instructions"
  }
}
@standards { testing: ["Use Jest"] }
@extend standards { testing!: ["Use Vitest"] }
`
    );
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta { id: "project" syntax: "1.2.0" }
@skills {
  project: {
    description: "Run project"
    content: "Run project instructions"
  }
  @use ./phase
}
`
    );

    await validateCommand({ fix: true });

    const content = readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8');
    expect(content).toContain('syntax: "1.3.0"');
  });

  it('should fix syntax version for direct and inherited section header overrides', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'base.prs'),
      `@meta { id: "base" syntax: "1.4.0" }
@standards {
  @header "Shared Rules"
  code: ["Use strict TypeScript"]
}
`
    );
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta { id: "project" syntax: "1.4.0" }
@inherit ./base
`
    );
    writeFileSync(
      join(tmpDir, '.promptscript', 'direct.prs'),
      `@meta { id: "direct" syntax: "1.4.0" }
@restrictions {
  @header "Forbidden Practices"
  - "No unsafe casts"
}
`
    );

    await validateCommand({ fix: true });

    expect(readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8')).toContain(
      'syntax: "1.5.0"'
    );
    expect(readFileSync(join(tmpDir, '.promptscript', 'direct.prs'), 'utf-8')).toContain(
      'syntax: "1.5.0"'
    );
  });

  it('should fix syntax version for explicit overrides', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta { id: "project" syntax: "1.5.0" }
@standards { testing: ["Use Jest"] }
@override standards.testing { ["Use Vitest"] }
`
    );

    await validateCommand({ fix: true });

    expect(readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8')).toContain(
      'syntax: "1.5.0"'
    );
  });

  it('should report no fixes needed when syntax is correct', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta {
  id: "test"
  syntax: "1.1.0"
}

@agents {
  helper: {
    description: "A helper"
    content: """
    You are a helper.
    """
  }
}
`
    );

    await validateCommand({ fix: true });

    expect(console.log).toHaveBeenCalledWith('No syntax version fixes needed.');
  });

  it('should handle empty .promptscript directory', async () => {
    await validateCommand({ fix: true });

    expect(console.log).toHaveBeenCalledWith('No syntax version fixes needed.');
  });

  it('should skip files without syntax field', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'context.prs'),
      `@context {
  """
  Some context
  """
}
`
    );

    await validateCommand({ fix: true });

    expect(console.log).toHaveBeenCalledWith('No syntax version fixes needed.');
  });

  it('should skip a file with a non-semver syntax version and keep fixing other files', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(join(tmpDir, '.promptscript', 'env.prs'), '@meta { id: "e" syntax: "${V}" }\n');
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta {
  id: "test"
  syntax: "1.0.0"
}

@agents {
  helper: {
    description: "A helper"
    content: "You are a helper."
  }
}
`
    );

    await validateCommand({ fix: true });

    expect(readFileSync(join(tmpDir, '.promptscript', 'env.prs'), 'utf-8')).toBe(
      '@meta { id: "e" syntax: "${V}" }\n'
    );
    expect(readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8')).toContain(
      'syntax: "1.1.0"'
    );
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Skipping'));
    expect(console.log).toHaveBeenCalledWith('\n1 file(s) skipped.');
    expect(console.log).not.toHaveBeenCalledWith('No syntax version fixes needed.');
  });

  it.each(['01.0.0', '1.0.0+', '1.0.0-01'])(
    'should skip syntax "%s" even when the file has an @agents block',
    async (syntax) => {
      mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
      const source = `@meta {
  id: "test"
  syntax: "${syntax}"
}

@agents {
  helper: {
    description: "A helper"
    content: "You are a helper."
  }
}
`;
      writeFileSync(join(tmpDir, '.promptscript', 'project.prs'), source);

      await validateCommand({ fix: true });

      expect(readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8')).toBe(source);
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Skipping'));
      expect(console.log).toHaveBeenCalledWith('\n1 file(s) skipped.');
      expect(console.log).not.toHaveBeenCalledWith('No syntax version fixes needed.');
    }
  );

  it.each([
    '1.0',
    '1',
    '0',
    'true',
    'false',
    'null',
    '["1.0.0"]',
    '{{version}}',
    '"""\n    1.0.0\n  """',
  ])('should skip and name a file with syntax %s', async (syntax) => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    const file = join(tmpDir, '.promptscript', 'project.prs');
    const source = `@meta {\n  id: "test"\n  syntax: ${syntax}\n}\n@agents {\n  helper: { description: "A helper" content: "Help." }\n}\n`;
    writeFileSync(file, source);

    await validateCommand({ fix: true });

    expect(readFileSync(file, 'utf-8')).toBe(source);
    expect(console.log).toHaveBeenCalledWith(
      expect.stringMatching(/^Skipping: .*project\.prs has a syntax version which is not a string$/)
    );
    expect(console.log).toHaveBeenCalledWith('\n1 file(s) skipped.');
    expect(console.log).not.toHaveBeenCalledWith('No syntax version fixes needed.');
  });

  it('should skip and name a file with an empty syntax version', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    const file = join(tmpDir, '.promptscript', 'project.prs');
    const source = '@meta {\n  id: "test"\n  syntax: ""\n}\n';
    writeFileSync(file, source);

    await validateCommand({ fix: true });

    expect(readFileSync(file, 'utf-8')).toBe(source);
    expect(console.log).toHaveBeenCalledWith(
      expect.stringMatching(/^Skipping: .*project\.prs has an invalid syntax version ""$/)
    );
    expect(console.log).toHaveBeenCalledWith('\n1 file(s) skipped.');
    expect(console.log).not.toHaveBeenCalledWith('No syntax version fixes needed.');
  });

  it('should fix a valid syntax version with build metadata', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta {
  id: "test"
  syntax: "1.0.0+build.1"
}

@agents {
  helper: {
    description: "A helper"
    content: "You are a helper."
  }
}
`
    );

    await validateCommand({ fix: true });

    expect(readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8')).toContain(
      'syntax: "1.1.0"'
    );
    expect(console.log).not.toHaveBeenCalledWith(expect.stringContaining('Skipping'));
  });

  it('should report an invalid lockfile before fixing files', async () => {
    writeFileSync(join(tmpDir, 'promptscript.lock'), 'version: 1');

    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    await validateCommand({ fix: true });

    expect(process.exitCode).toBe(1);
    expect(errors.mock.calls.join('\n')).toContain('Invalid lockfile');
  });

  it('should load a valid lockfile when no files need fixes', async () => {
    writeFileSync(
      join(tmpDir, 'promptscript.lock'),
      JSON.stringify({ version: 1, dependencies: {} })
    );

    await validateCommand({ fix: true });

    expect(console.log).toHaveBeenCalledWith('No syntax version fixes needed.');
  });

  it.each([
    ['reads another way', '@identity {\n""""\nt\n"""\n}\n@context {\n""""} # """ }\n'],
    ['stops parsing', '@identity {\n""""\nHello\n"""\n}\n@context {\n""""\nWorld\n"""\n}\n'],
  ])('should not raise the version of a file that then %s', async (_name, body) => {
    const dir = join(tmpDir, '.promptscript');
    mkdirSync(dir, { recursive: true });
    const source = `@meta {\n  id: "main"\n  syntax: "1.6.0"\n}\n@use ./fenced\n${body}`;
    writeFileSync(join(dir, 'main.prs'), source);
    writeFileSync(
      join(dir, 'fenced.prs'),
      '@meta { id: "fenced" syntax: "1.7.0" }\n@standards {\n  a: """"\n  x """\n  """"\n}\n'
    );

    await validateCommand({ fix: true, files: [join(dir, 'main.prs')] });

    expect(readFileSync(join(dir, 'main.prs'), 'utf-8')).toBe(source);
    const output = vi.mocked(console.log).mock.calls.join('\n');
    expect(output).toContain('main.prs');
    expect(output).toContain('quote fences');
    expect(output).toContain('declare syntax "1.7.0"');
    expect(output).not.toContain('No syntax version fixes needed.');
  });

  it('should report a broken config without a stack trace and write nothing', async () => {
    // Arrange
    const dir = join(tmpDir, '.promptscript');
    mkdirSync(dir, { recursive: true });
    const source = '@meta {\n  id: "main"\n  syntax: "1.0.0"\n}\n@agents {\n}\n';
    writeFileSync(join(dir, 'main.prs'), source);
    writeFileSync(join(tmpDir, 'promptscript.yaml'), 'id: p\n  bad: [unclosed\n');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Act
    await validateCommand({ fix: true });

    // Assert
    expect(process.exitCode).toBe(1);
    const output = errors.mock.calls.join('\n');
    expect(output).toContain('Failed to parse promptscript.yaml');
    expect(output).not.toMatch(/^\s*at /m);
    expect(readFileSync(join(dir, 'main.prs'), 'utf-8')).toBe(source);
  });

  it.skipIf(process.platform === 'win32')(
    'should read the imports of a file named through a link to the project',
    async () => {
      mkdirSync(join(tmpDir, '.promptscript'));
      writeFileSync(
        join(tmpDir, '.promptscript', 'main.prs'),
        '@meta { id: "main" syntax: "1.0.0" }\n@use ./agents\n'
      );
      writeFileSync(
        join(tmpDir, '.promptscript', 'agents.prs'),
        '@meta { id: "agents" syntax: "1.1.0" }\n@agents { a: { description: "d" content: "c" } }\n'
      );
      const outside = mkdtempSync(join(tmpdir(), 'prs-fix-link-'));
      symlinkSync(tmpDir, join(outside, 'project'));
      try {
        await validateCommand({
          fix: true,
          files: [join(outside, 'project', '.promptscript', 'main.prs')],
        });
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }

      const fixed = readFileSync(join(tmpDir, '.promptscript', 'main.prs'), 'utf-8');
      expect(fixed).toContain('syntax: "1.1.0"');
    }
  );

  it.skipIf(process.platform === 'win32').each([
    ['a folder link', 'in/main.prs'],
    ['a file link', 'f.prs'],
  ])(
    'should skip %s out of the project when the project is named through a link',
    async (_what, named) => {
      const source = '@meta { id: "main" syntax: "1.0.0" }\n@agents { a: { description: "d" } }\n';
      const outside = mkdtempSync(join(tmpdir(), 'prs-fix-link-'));
      writeFileSync(join(outside, 'main.prs'), source);
      symlinkSync(outside, join(tmpDir, 'in'));
      symlinkSync(join(outside, 'main.prs'), join(tmpDir, 'f.prs'));
      symlinkSync(tmpDir, join(outside, 'via'));
      try {
        await validateCommand({ fix: true, files: [join(outside, 'via', named)] });

        expect(readFileSync(join(outside, 'main.prs'), 'utf-8')).toBe(source);
        expect(vi.mocked(console.log).mock.calls.join('\n')).toContain('link leads out');
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    }
  );

  it('should fix a file outside of the project which is named without a link', async () => {
    const outside = realpathSync(mkdtempSync(join(tmpdir(), 'prs-fix-outside-')));
    const file = join(outside, 'main.prs');
    writeFileSync(
      file,
      '@meta { id: "main" syntax: "1.0.0" }\n@agents { a: { description: "d" } }\n'
    );
    try {
      await validateCommand({ fix: true, files: [file] });

      expect(readFileSync(file, 'utf-8')).toContain('syntax: "1.1.0"');
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
