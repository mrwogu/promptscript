import { describe, it, expect, vi, beforeEach } from 'vitest';
import { join, resolve, dirname } from 'node:path';

const {
  mockSucceed,
  mockFail,
  mockWarn,
  mockSpinner,
  mockLoadConfig,
  mockFindConfigFile,
  mockExistsSync,
  mockWriteFile,
  mockReadFile,
  mockReaddir,
  mockMkdtemp,
  mockRm,
  mockRename,
  mockChmod,
  mockOpen,
  mockLstat,
  mockStat,
  mockCp,
  mockMkdir,
  mockHomedir,
  mockLockFile,
  mockValidateRemoteAccess,
  mockValidateSkillFrontmatter,
  mockFormatSkillValidationIssues,
  mockHashContent,
  mockCreateGitRegistry,
  mockCloneAtTag,
  mockCheckoutCommit,
  mockResolveRemoteDependency,
  mockCollectRemoteImports,
  mockConsoleWarn,
  mockConsoleError,
  mockParse,
  mockDefaultGitTimeoutMs,
} = vi.hoisted(() => {
  const mockStart = vi.fn().mockReturnThis();
  const mockSucceed = vi.fn().mockReturnThis();
  const mockFail = vi.fn().mockReturnThis();
  const mockWarn = vi.fn().mockReturnThis();
  const mockSpinner = {
    start: mockStart,
    succeed: mockSucceed,
    fail: mockFail,
    warn: mockWarn,
    text: '',
  };
  const mockLoadConfig = vi.fn();
  const mockFindConfigFile = vi.fn();
  const mockExistsSync = vi.fn().mockReturnValue(false);
  const mockWriteFile = vi.fn().mockResolvedValue(undefined);
  const mockReadFile = vi.fn();
  const mockReaddir = vi.fn();
  const mockMkdtemp = vi.fn().mockResolvedValue('/tmp/prs-skill-default');
  const mockRm = vi.fn().mockResolvedValue(undefined);
  const mockRename = vi.fn().mockResolvedValue(undefined);
  const mockChmod = vi.fn().mockResolvedValue(undefined);
  const mockLockFile = {
    close: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
  };
  const mockOpen = vi.fn().mockResolvedValue(mockLockFile);
  const mockLstat = vi
    .fn()
    .mockRejectedValue(Object.assign(new Error('not found'), { code: 'ENOENT' }));
  const mockStat = vi
    .fn()
    .mockRejectedValue(Object.assign(new Error('not found'), { code: 'ENOENT' }));
  const mockCp = vi.fn().mockResolvedValue(undefined);
  const mockMkdir = vi.fn().mockResolvedValue(undefined);
  const mockHomedir = vi.fn().mockReturnValue('/home/testuser');
  const mockValidateRemoteAccess = vi.fn().mockResolvedValue({
    accessible: true,
    headCommit: 'abc1234567890123456789012345678901234567890'.slice(0, 40),
  });
  const mockValidateSkillFrontmatter = vi.fn().mockReturnValue({ valid: true, issues: [] });
  const mockFormatSkillValidationIssues = vi.fn().mockReturnValue('');
  const mockHashContent = vi.fn().mockReturnValue('sha256-deadbeef');
  const mockCloneAtTag = vi.fn().mockResolvedValue(undefined);
  const mockCheckoutCommit = vi.fn().mockResolvedValue(undefined);
  const mockCreateGitRegistry = vi.fn(() => ({
    cloneAtTag: mockCloneAtTag,
    checkoutCommit: mockCheckoutCommit,
  }));
  const mockResolveRemoteDependency = vi.fn(
    (
      _repoUrl: string,
      versions: string[],
      existing?: { integrity?: string }
    ): Promise<{ version: string; commit: string; integrity: string }> =>
      Promise.resolve({
        version: versions[0] ?? 'latest',
        commit: 'abc1234567890123456789012345678901234567',
        integrity: existing?.integrity ?? 'sha256-pending',
      })
  );
  const mockCollectRemoteImports = vi.fn().mockResolvedValue([]);
  const mockConsoleWarn = vi.fn();
  const mockConsoleError = vi.fn();
  const mockParse = vi.fn();
  const mockDefaultGitTimeoutMs = 60_000;
  return {
    mockSucceed,
    mockFail,
    mockWarn,
    mockSpinner,
    mockLoadConfig,
    mockFindConfigFile,
    mockExistsSync,
    mockWriteFile,
    mockReadFile,
    mockReaddir,
    mockValidateRemoteAccess,
    mockValidateSkillFrontmatter,
    mockFormatSkillValidationIssues,
    mockHashContent,
    mockCreateGitRegistry,
    mockCloneAtTag,
    mockCheckoutCommit,
    mockResolveRemoteDependency,
    mockCollectRemoteImports,
    mockConsoleWarn,
    mockConsoleError,
    mockParse,
    mockDefaultGitTimeoutMs,
    mockMkdtemp,
    mockRm,
    mockRename,
    mockChmod,
    mockOpen,
    mockLstat,
    mockStat,
    mockCp,
    mockMkdir,
    mockHomedir,
    mockLockFile,
  };
});

import type { LockfileDependency } from '@promptscript/core';

import { ConsoleOutput } from '../../output/console.js';

const mockIsRealPathInside = vi.hoisted(() => vi.fn(async () => true));

vi.mock('../../output/console.js', () => ({
  createSpinner: vi.fn(() => mockSpinner),
  ConsoleOutput: {
    success: vi.fn(),
    error: mockConsoleError,
    muted: vi.fn(),
    newline: vi.fn(),
    info: vi.fn(),
    dryRun: vi.fn(),
    warn: mockConsoleWarn,
    warning: mockConsoleWarn,
  },
}));

vi.mock('../../config/loader.js', () => ({
  loadConfig: mockLoadConfig,
  // The project config, unless a test adds a user config
  loadEffectiveConfig: (): unknown => mockUserConfig() ?? mockLoadConfig(),
  findConfigFile: mockFindConfigFile,
}));
const mockUserConfig = vi.hoisted(() => vi.fn());

vi.mock('../lock.js', () => ({
  LOCKFILE_PATH: 'promptscript.lock',
  resolveRemoteDependency: mockResolveRemoteDependency,
}));

vi.mock('../lock-scanner.js', () => ({
  collectRemoteImports: mockCollectRemoteImports,
}));

vi.mock('node:fs', () => ({ existsSync: mockExistsSync }));

vi.mock('node:fs/promises', () => ({
  writeFile: mockWriteFile,
  readFile: mockReadFile,
  readdir: mockReaddir,
  mkdtemp: mockMkdtemp,
  rm: mockRm,
  rename: mockRename,
  chmod: mockChmod,
  open: mockOpen,
  lstat: mockLstat,
  stat: mockStat,
  cp: mockCp,
  mkdir: mockMkdir,
}));

vi.mock('node:os', () => ({
  tmpdir: () => '/tmp',
  homedir: mockHomedir,
}));

vi.mock('yaml', () => ({
  parse: (s: string) => JSON.parse(s),
  stringify: (o: unknown) => JSON.stringify(o),
}));

vi.mock('@promptscript/resolver', async (importOriginal) => ({
  ...(await import('./lock-resolver-exports.js')).lockExports(await importOriginal()),
  validateRemoteAccess: mockValidateRemoteAccess,
  validateSkillFrontmatter: mockValidateSkillFrontmatter,
  formatSkillValidationIssues: mockFormatSkillValidationIssues,
  hashContent: mockHashContent,
  isRealPathInside: mockIsRealPathInside,
  createGitRegistry: mockCreateGitRegistry,
  DEFAULT_GIT_TIMEOUT_MS: mockDefaultGitTimeoutMs,
  normalizeGitUrl: (url: string) => {
    const sshMatch = url.match(/^git@([^:]+):(.+)$/);
    const normalized = sshMatch ? `https://${sshMatch[1]}/${sshMatch[2]}` : url;
    return normalized.endsWith('.git') ? normalized : `${normalized}.git`;
  },
}));

vi.mock('@promptscript/parser', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@promptscript/parser')>();
  mockParse.mockImplementation(actual.parse);
  return { ...actual, parse: mockParse };
});

import {
  skillsAddCommand,
  skillsRemoveCommand,
  skillsListCommand,
  skillsUpdateCommand,
  normalizeSkillSource,
  expandHomePath,
  isLocalSkillSource,
  toUsePath,
} from '../skills.js';

beforeEach(() => {
  mockFindConfigFile.mockReturnValue(null);
  mockCollectRemoteImports.mockResolvedValue([]);
  mockOpen.mockReset();
  mockOpen.mockResolvedValue(mockLockFile);
  mockLockFile.close.mockReset();
  mockLockFile.close.mockResolvedValue(undefined);
  mockLockFile.writeFile.mockReset();
  mockLockFile.writeFile.mockResolvedValue(undefined);
  mockLstat.mockReset();
  mockLstat.mockRejectedValue(Object.assign(new Error('not found'), { code: 'ENOENT' }));
  mockStat.mockReset();
  mockStat.mockRejectedValue(Object.assign(new Error('not found'), { code: 'ENOENT' }));
  mockChmod.mockReset();
  mockChmod.mockResolvedValue(undefined);
});

describe('normalizeSkillSource', () => {
  it('strips https:// prefix', () => {
    expect(normalizeSkillSource('https://github.com/foo/bar')).toBe('github.com/foo/bar');
  });

  it('strips http:// prefix', () => {
    expect(normalizeSkillSource('http://github.com/foo/bar')).toBe('github.com/foo/bar');
  });

  it('rewrites SSH form to canonical host/owner/repo', () => {
    expect(normalizeSkillSource('git@github.com:foo/bar.git')).toBe('github.com/foo/bar');
  });

  it('strips trailing .git suffix', () => {
    expect(normalizeSkillSource('https://github.com/foo/bar.git')).toBe('github.com/foo/bar');
  });

  it('strips .git before a version suffix', () => {
    expect(normalizeSkillSource('git@github.com:foo/bar.git@v1.0.0')).toBe(
      'github.com/foo/bar@v1.0.0'
    );
  });

  it('preserves sub-path after .git', () => {
    expect(normalizeSkillSource('https://github.com/foo/bar.git/skills/seo')).toBe(
      'github.com/foo/bar/skills/seo'
    );
  });

  it('strips trailing slashes', () => {
    expect(normalizeSkillSource('github.com/foo/bar/')).toBe('github.com/foo/bar');
  });

  it('returns empty string unchanged', () => {
    expect(normalizeSkillSource('   ')).toBe('');
  });
});

/** Sample .prs file content with @meta block and @use directives. */
const SAMPLE_PRS = `@meta {
  id: "test-project"
  syntax: "1.1.0"
}

@use ./local-module

@identity {
  role: "developer"
}
`;

describe('resolveEntryFile fallback paths', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
  });

  it('should fail when --file points to a nonexistent file', async () => {
    mockExistsSync.mockReturnValue(false);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: '/tmp/nonexistent.prs',
    });

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(process.exitCode).toBe(1);
  });

  it('should scan .promptscript/ for a single .prs file when no config entry', async () => {
    mockFindConfigFile.mockReturnValue(null);
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('.promptscript') && !p.includes('.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReaddir.mockResolvedValue(['project.prs']);
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('should auto-detect project.prs when multiple .prs files exist', async () => {
    mockFindConfigFile.mockReturnValue(null);
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('.promptscript') && !p.includes('.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReaddir.mockResolvedValue(['alpha.prs', 'project.prs', 'beta.prs']);
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('should throw when multiple .prs files and no project.prs', async () => {
    mockFindConfigFile.mockReturnValue(null);
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('.promptscript') && !p.includes('.prs')) return true;
      return false;
    });
    mockReaddir.mockResolvedValue(['alpha.prs', 'beta.prs']);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {});

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(process.exitCode).toBe(1);
  });

  it('should throw when no .prs file found at all', async () => {
    mockFindConfigFile.mockReturnValue(null);
    mockExistsSync.mockReturnValue(false);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {});

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(process.exitCode).toBe(1);
  });

  it('should fall through when config entry path does not exist', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'missing/main.prs' },
    });
    // Config entry path doesn't exist, .promptscript dir also doesn't exist
    mockExistsSync.mockReturnValue(false);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {});

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(process.exitCode).toBe(1);
  });

  it('should fail when the config cannot be read, also with a single .prs file', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockRejectedValue(new Error('bad config'));
    mockExistsSync.mockReturnValue(true);
    mockReaddir.mockResolvedValue(['project.prs']);
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {});

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(mockReaddir).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should scan .promptscript/ when config has no input.entry', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('.promptscript') && !p.includes('.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReaddir.mockResolvedValue(['single.prs']);
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('should handle .promptscript/ with no .prs files', async () => {
    mockFindConfigFile.mockReturnValue(null);
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('.promptscript') && !p.includes('.prs')) return true;
      return false;
    });
    mockReaddir.mockResolvedValue(['README.md', 'config.yaml']);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {});

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(process.exitCode).toBe(1);
  });
});

describe('loadLockfile edge cases', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
  });

  it('should preserve an invalid lockfile and fail', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return true;
      return false;
    });
    // First call reads the .prs file, second reads an invalid lockfile
    let readCallCount = 0;
    mockReadFile.mockImplementation(() => {
      readCallCount++;
      if (readCallCount === 1) return Promise.resolve(SAMPLE_PRS);
      // Return a valid JSON but invalid lockfile structure
      return Promise.resolve(JSON.stringify({ wrong: 'shape' }));
    });

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should preserve an unreadable lockfile and fail', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return true;
      return false;
    });
    let readCallCount = 0;
    mockReadFile.mockImplementation(() => {
      readCallCount++;
      if (readCallCount === 1) return Promise.resolve(SAMPLE_PRS);
      return Promise.reject(new Error('lockfile read error'));
    });

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });
});

describe('extractUsePath edge cases', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
  });

  it('should handle @use with alias in duplicate check', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReadFile.mockResolvedValue(
      '@use github.com/org/repo/SKILL.md as myskill\n\n@identity {\n  role: "dev"\n}'
    );

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    // Should detect the existing import even with the alias
    expect(mockWarn).toHaveBeenCalledWith(expect.stringContaining('already imported'));
  });
});

describe('findInsertionPoint edge cases', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
  });

  it('should insert at line 0 when file has no header directives', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReadFile.mockResolvedValue('@identity {\n  role: "dev"\n}');

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const prsWriteCall = writeCalls.find(
      (call) => typeof call[0] === 'string' && (call[0] as string).includes('entry.prs')
    );
    const writtenContent = prsWriteCall![1] as string;
    const lines = writtenContent.split('\n');
    // Should be inserted at line 0
    expect(lines[0]).toBe('@use github.com/org/repo/SKILL.md');
  });

  it('should handle @meta{ without space', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    const content = '@meta{\n  id: "test"\n}\n\n@identity {\n  role: "dev"\n}';
    mockReadFile.mockResolvedValue(content);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const prsWriteCall = writeCalls.find(
      (call) => typeof call[0] === 'string' && (call[0] as string).includes('entry.prs')
    );
    const writtenContent = prsWriteCall![1] as string;
    const lines = writtenContent.split('\n');
    // Should insert after the closing } of meta block (line index 2)
    const useIdx = lines.indexOf('@use github.com/org/repo/SKILL.md');
    expect(useIdx).toBe(3); // after @meta{, id, }, then new line
  });

  it('should handle @inherit directive in header', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    const content = '@inherit ./base\n\n@identity {\n  role: "dev"\n}';
    mockReadFile.mockResolvedValue(content);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const prsWriteCall = writeCalls.find(
      (call) => typeof call[0] === 'string' && (call[0] as string).includes('entry.prs')
    );
    const writtenContent = prsWriteCall![1] as string;
    const lines = writtenContent.split('\n');
    const useIdx = lines.indexOf('@use github.com/org/repo/SKILL.md');
    const inheritIdx = lines.indexOf('@inherit ./base');
    expect(useIdx).toBe(inheritIdx + 1);
  });

  it('should ignore braces inside triple-quoted metadata', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      return false;
    });
    mockReadFile.mockResolvedValue(
      [
        '@meta {',
        '  description: """',
        '  { this brace is text',
        '  """',
        '}',
        '@identity { role: "dev" }',
      ].join('\n')
    );

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    const prsWriteCall = mockWriteFile.mock.calls.find((call) =>
      String(call[0]).includes('entry.prs')
    )!;
    expect(String(prsWriteCall[1]).split('\n')[5]).toBe('@use github.com/org/repo/SKILL.md');
  });

  it('should not read triple quotes inside a long fence as a delimiter', async () => {
    mockWriteFile.mockClear();
    mockExistsSync.mockImplementation((p: string) => p.includes('entry.prs'));
    const fence = '"'.repeat(4);
    mockReadFile.mockResolvedValue(
      [
        '@meta {',
        `  description: ${fence}`,
        `  one ${'"'.repeat(3)} {`,
        `  ${fence}`,
        '}',
        '@identity { role: "dev" }',
      ].join('\n')
    );

    await skillsAddCommand('github.com/org/repo/SKILL.md', { file: 'entry.prs' });

    const prsWriteCall = mockWriteFile.mock.calls.find((call) =>
      String(call[0]).includes('entry.prs')
    )!;
    const written = String(prsWriteCall[1]).split('\n');
    expect(written[5]).toBe('@use github.com/org/repo/SKILL.md');
    expect(written[2]).toBe(`  one ${'"'.repeat(3)} {`);
  });
});

describe('skillsAddCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    mockWriteFile.mockReset();
    mockWriteFile.mockResolvedValue(undefined);
  });

  it('should fail when a ./ local path does not exist on disk', async () => {
    await skillsAddCommand('./local.md', {});

    expect(mockFail).toHaveBeenCalledWith('Path not found: ./local.md');
    expect(process.exitCode).toBe(1);
  });

  it('should accept https:// URLs by normalizing them', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('https://github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');

    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const prsWriteCall = writeCalls.find(
      (call) => typeof call[0] === 'string' && (call[0] as string).includes('entry.prs')
    );
    const writtenContent = prsWriteCall![1] as string;
    // The directive uses the normalized form (no scheme)
    expect(writtenContent).toContain('@use github.com/org/repo/SKILL.md');
    expect(writtenContent).not.toContain('https://');
  });

  it('should reject GitHub URLs that include tree/<ref>', async () => {
    await skillsAddCommand(
      'https://github.com/coreyhaines31/marketingskills/tree/main/skills/seo-audit',
      {}
    );

    expect(mockFail).toHaveBeenCalledWith(expect.stringContaining('Drop the "tree/main" segment'));
    expect(mockFail).toHaveBeenCalledWith(
      expect.stringContaining('github.com/coreyhaines31/marketingskills/skills/seo-audit')
    );
    expect(process.exitCode).toBe(1);
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('should reject GitHub URLs that include blob/<ref>', async () => {
    await skillsAddCommand('github.com/foo/bar/blob/main/SKILL.md', {});

    expect(mockFail).toHaveBeenCalledWith(expect.stringContaining('Drop the "blob/main" segment'));
    expect(process.exitCode).toBe(1);
  });

  it('should accept SSH-style git URLs by normalizing them', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('git@github.com:org/repo.git/skills/foo', {
      file: 'entry.prs',
    });

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');

    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const lockWriteCall = writeCalls.find((call) => String(call[0]).endsWith('promptscript.lock'));
    const lockContent = JSON.parse(lockWriteCall![1] as string) as {
      dependencies: Record<string, { gitUrl?: string }>;
    };
    expect(Object.keys(lockContent.dependencies)).toContain('github.com/org/repo/skills/foo');
    expect(lockContent.dependencies['https://github.com/org/repo']?.gitUrl).toBe(
      'git@github.com:org/repo.git'
    );
    expect(mockResolveRemoteDependency).toHaveBeenCalledWith(
      'https://github.com/org/repo',
      ['latest'],
      undefined,
      false,
      'git@github.com:org/repo.git',
      undefined,
      { timeout: undefined }
    );
    expect(mockCreateGitRegistry).toHaveBeenCalledWith({
      url: 'git@github.com:org/repo.git',
    });
  });

  it('should fail when a ../ local path does not exist on disk', async () => {
    await skillsAddCommand('../sibling.md', {});

    expect(mockFail).toHaveBeenCalledWith('Path not found: ../sibling.md');
    expect(process.exitCode).toBe(1);
  });

  it.each([
    'bot:pwsecret@gitlab/org/repo/SKILL.md',
    'bot:pwsecret@git.example/org/repo/SKILL.md@v1',
    'bot:pwsecret@gitlab/org/repo/tree/main/SKILL.md',
    'bot:pwsecret@git.example/org',
  ])('keeps the password of a rejected source out of the output, %s', async (source) => {
    await skillsAddCommand(source, {});

    const output = [mockFail, ConsoleOutput.error, ConsoleOutput.muted]
      .flatMap((mock) => vi.mocked(mock).mock.calls)
      .join('\n');
    expect(process.exitCode).toBe(1);
    expect(output).not.toContain('pwsecret');
  });

  it('should reject invalid source strings', async () => {
    await skillsAddCommand('invalid', {});

    expect(mockFail).toHaveBeenCalledWith(expect.stringContaining('Invalid source'));
    expect(process.exitCode).toBe(1);
  });

  it('should reject traversal segments in remote paths', async () => {
    await skillsAddCommand('github.com/org/repo/skills/../../secret/SKILL.md', {});

    expect(mockFail).toHaveBeenCalledWith(expect.stringContaining('Path traversal'));
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it.each([
    'https://u:pa/s3cret@github.com/a/b/c',
    'https:/u:s3cret@github.com/a/b/c',
    'git@t0ken@github.com/a/b/c',
    'github.com/a/b/../c?x=s3cret',
    'u:s3cret@github.com/a/b/c',
    'https://u:s3cret@github.com',
    'u:s3cret@github.com/a/b/tree/main/c',
    'https://u:pa/s3cret@github.com/a/b/c@',
    'https://j.doe:12/s3cret@gitlab/a/b/c',
    'j.doe/s3cret@localhost/a/b/c',
    'https://j.doe:12/s3cret/@gitlab.com/a/b/c',
    'j.doe:12/s3cret/@localhost/a/b/c',
    'https://j.doe:12/s3cret/@gitlab:8443/a/b/c',
    'https://j.doe:12/s3cret/@gitlab/a/b/c',
    'https://j.doe:12/s3cret@github.com',
    'j.doe/s3cret/@gitlab.com/a/../c',
  ])('keeps the user part and the query of %s out of the messages', async (source) => {
    await skillsAddCommand(source, {});

    const printed = JSON.stringify([
      mockFail.mock.calls,
      vi.mocked(ConsoleOutput.error).mock.calls,
      vi.mocked(ConsoleOutput.muted).mock.calls,
    ]);
    expect(process.exitCode).toBe(1);
    expect(printed).toMatch(/Invalid source|Version after @/);
    expect(printed).not.toMatch(/s3cret|t0ken/);
  });

  it.each([
    'github.com/a/b/../c@1.2.0',
    'github.com/a/b/../@scope/c',
    'github.com/a/b/../@scope@1.2.0',
    'github.com/a/@scope',
    '@scope/x',
  ])('shows the refused source %s as it is', async (source) => {
    await skillsAddCommand(source, {});

    expect(JSON.stringify(mockFail.mock.calls)).toContain(source);
  });

  it('should reject an empty version suffix', async () => {
    mockExistsSync.mockImplementation((p: string) => p.includes('entry.prs'));
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('github.com/org/repo/SKILL.md@', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should add skill to .prs file and update lockfile', async () => {
    // --file flag points to an existing file
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });

    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('github.com/company/skills/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');

    // Check the .prs file was written with the new @use line
    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const prsWriteCall = writeCalls.find(
      (call) => typeof call[0] === 'string' && (call[0] as string).includes('entry.prs')
    );
    expect(prsWriteCall).toBeDefined();
    const writtenContent = prsWriteCall![1] as string;
    expect(writtenContent).toContain('@use github.com/company/skills/SKILL.md');

    // Check the lockfile was written
    const lockWriteCall = writeCalls.find((call) => String(call[0]).endsWith('promptscript.lock'));
    expect(lockWriteCall).toBeDefined();
    const lockContent = JSON.parse(lockWriteCall![1] as string) as {
      dependencies: Record<string, { source?: string }>;
    };
    expect(lockContent.dependencies['github.com/company/skills/SKILL.md']?.source).toBe('md');
  });

  it('should acquire and release a project-scoped transaction lock', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      return false;
    });
    let lockMetadata = '';
    mockLockFile.writeFile.mockImplementation(async (data: string) => {
      lockMetadata = data;
    });
    mockReadFile.mockImplementation((filePath: string) =>
      Promise.resolve(
        filePath.includes('.promptscript-skills-add.lock') ? lockMetadata : SAMPLE_PRS
      )
    );

    await skillsAddCommand('github.com/company/skills/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockOpen).toHaveBeenCalledWith(
      expect.stringContaining('.promptscript-skills-add.lock'),
      'wx',
      0o600
    );
    expect(mockLockFile.writeFile).toHaveBeenCalledWith(expect.any(String), 'utf-8');
    expect(mockLockFile.close).toHaveBeenCalled();
    expect(mockRm).toHaveBeenCalledWith(expect.stringContaining('.promptscript-skills-add.lock'), {
      force: true,
    });
  });

  it('should fail when another skills add transaction owns the lock', async () => {
    const lockError = Object.assign(new Error('lock exists'), { code: 'EEXIST' });
    mockOpen.mockRejectedValueOnce(lockError);
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.resolve(
          JSON.stringify({ acquiredAt: Date.now(), pid: process.pid, token: 'other' })
        );
      }
      return Promise.resolve(SAMPLE_PRS);
    });

    await skillsAddCommand('github.com/company/skills/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('Another "prs skills add" is already running')
    );
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should recover from a stale transaction lock', async () => {
    const lockError = Object.assign(new Error('lock exists'), { code: 'EEXIST' });
    mockOpen.mockRejectedValueOnce(lockError).mockResolvedValueOnce(mockLockFile);
    mockStat.mockResolvedValue({ mtimeMs: Date.now() });
    mockReadFile.mockImplementation((filePath: string) => {
      // The breaker reads its own break file back before it removes the lock.
      if (filePath.endsWith('.break')) {
        return Promise.resolve(mockLockFile.writeFile.mock.calls.at(-1)?.[0]);
      }
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.resolve(
          JSON.stringify({
            acquiredAt: Date.now() - 60 * 60 * 1000,
            pid: 99999999,
            token: 'stale',
          })
        );
      }
      return Promise.resolve(SAMPLE_PRS);
    });

    await skillsAddCommand('github.com/company/skills/SKILL.md', {
      file: 'entry.prs',
    });

    // The lock, its break file, the lock again.
    expect(mockOpen).toHaveBeenCalledTimes(3);
    expect(mockRm).toHaveBeenCalledWith(expect.stringContaining('.promptscript-skills-add.lock'), {
      force: true,
    });
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('should recover from a lock past the stale window with a recycled pid', async () => {
    const lockError = Object.assign(new Error('lock exists'), { code: 'EEXIST' });
    mockOpen.mockRejectedValueOnce(lockError).mockResolvedValueOnce(mockLockFile);
    mockStat.mockResolvedValue({ mtimeMs: Date.now() });
    mockReadFile.mockImplementation((filePath: string) => {
      // The breaker reads its own break file back before it removes the lock.
      if (filePath.endsWith('.break')) {
        return Promise.resolve(mockLockFile.writeFile.mock.calls.at(-1)?.[0]);
      }
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.resolve(
          JSON.stringify({
            acquiredAt: Date.now() - 60 * 60 * 1000,
            pid: process.pid,
            token: 'recycled',
          })
        );
      }
      return Promise.resolve(SAMPLE_PRS);
    });

    await skillsAddCommand('github.com/company/skills/SKILL.md', {
      file: 'entry.prs',
    });

    // The lock, its break file, the lock again.
    expect(mockOpen).toHaveBeenCalledTimes(3);
    expect(mockRm).toHaveBeenCalledWith(expect.stringMatching(/\.promptscript-skills-add\.lock$/), {
      force: true,
    });
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('should keep a fresh lock owned by a live pid', async () => {
    const lockError = Object.assign(new Error('lock exists'), { code: 'EEXIST' });
    mockOpen.mockRejectedValueOnce(lockError);
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.resolve(
          JSON.stringify({
            acquiredAt: Date.now() - 60 * 1000,
            pid: process.pid,
            token: 'fresh',
          })
        );
      }
      return Promise.resolve(SAMPLE_PRS);
    });

    await skillsAddCommand('github.com/company/skills/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('Another "prs skills add" is already running')
    );
    expect(process.exitCode).toBe(1);
  });

  it('takes a lock that is released while its break file is taken', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody' });
    const lockError = Object.assign(new Error('lock exists'), { code: 'EEXIST' });
    const lockDisappeared = Object.assign(new Error('lock disappeared'), { code: 'ENOENT' });
    mockOpen.mockRejectedValueOnce(lockError).mockResolvedValueOnce(mockLockFile);
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.resolve(
          JSON.stringify({ acquiredAt: Date.now() - 60 * 60 * 1000, pid: 99999999, token: 'stale' })
        );
      }
      if (filePath.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: foo\n---\nbody');
      }
      if (filePath.includes('entry.prs')) {
        return Promise.resolve(SAMPLE_PRS_FOR_VALIDATION);
      }
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });
    mockStat.mockRejectedValueOnce(lockDisappeared);

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockOpen).toHaveBeenCalledTimes(3);
    expect(mockRm).not.toHaveBeenCalledWith(
      expect.stringMatching(/\.promptscript-skills-add\.lock$/),
      { force: true }
    );
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('should preserve existing file modes during atomic writes', async () => {
    const originalLockfile = JSON.stringify({
      version: 1,
      dependencies: {
        'https://github.com/org/repo': {
          version: 'latest',
          commit: 'old',
          integrity: 'sha256-pending',
        },
      },
    });
    arrangeValidation({
      skillContent: '---\nname: x\n---\nbody',
      lockExists: true,
      lockContent: originalLockfile,
    });
    mockLstat.mockResolvedValue({ mode: 0o100600, isSymbolicLink: () => false });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockChmod).toHaveBeenCalledTimes(2);
    expect(mockChmod).toHaveBeenNthCalledWith(1, expect.stringContaining('entry.prs'), 0o600);
    expect(mockChmod).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('promptscript.lock'),
      0o600
    );
  });

  it('should preserve existing mode when rolling back an atomic write', async () => {
    const originalEntry = SAMPLE_PRS_FOR_VALIDATION;
    const originalLockfile = JSON.stringify({
      version: 1,
      dependencies: {
        'https://github.com/org/repo': {
          version: 'latest',
          commit: 'old',
          integrity: 'sha256-pending',
        },
      },
    });
    let currentEntry = originalEntry;
    arrangeValidation({
      skillContent: '---\nname: x\n---\nbody',
      lockExists: true,
      lockContent: originalLockfile,
      prsContent: originalEntry,
    });
    mockLstat.mockResolvedValue({ mode: 0o100600, isSymbolicLink: () => false });
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath === 'promptscript.lock') return Promise.resolve(originalLockfile);
      if (filePath.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: x\n---\nbody');
      }
      if (filePath.includes('entry.prs')) return Promise.resolve(currentEntry);
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });
    mockWriteFile.mockImplementation(async (filePath: string, fileContent: string) => {
      if (filePath.endsWith('promptscript.lock')) {
        throw new Error('lockfile temp write failed');
      }
      if (filePath.endsWith('entry.prs')) {
        currentEntry = fileContent;
      }
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', {
      file: 'entry.prs',
    });

    expect(currentEntry).toBe(originalEntry);
    expect(
      mockChmod.mock.calls.filter(
        (call) => String(call[0]).includes('entry.prs') && call[1] === 0o600
      )
    ).toHaveLength(2);
  });

  it('should add a skill whose @use line only appears in a text block', async () => {
    mockExistsSync.mockImplementation((p: string) => p.includes('entry.prs'));
    mockReadFile.mockResolvedValue(
      [
        '@meta {\n  id: "test"\n}',
        '@identity {',
        '  """',
        '@use github.com/company/skills/SKILL.md',
        '  """',
        '}',
      ].join('\n')
    );

    await skillsAddCommand('github.com/company/skills/SKILL.md', {
      file: 'entry.prs',
      dryRun: true,
    });

    expect(mockWarn).not.toHaveBeenCalledWith(expect.stringContaining('already imported'));
  });

  it('should warn if skill is already imported', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      return false;
    });
    mockReadFile.mockResolvedValue(
      '@meta {\n  id: "test"\n}\n\n@use github.com/company/skills/SKILL.md\n'
    );

    await skillsAddCommand('github.com/company/skills/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockWarn).toHaveBeenCalledWith(expect.stringContaining('already imported'));
  });

  it('should not write files in dry-run mode', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('github.com/company/skills/SKILL.md', {
      file: 'entry.prs',
      dryRun: true,
    });

    expect(mockSucceed).toHaveBeenCalledWith('Dry run — no files modified');
    // writeFile should only NOT be called (no writes)
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('should insert @use after last header directive', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });

    const prsContent = [
      '@meta {',
      '  id: "test"',
      '}',
      '',
      '@use ./local-a',
      '@use ./local-b',
      '',
      '@identity {',
      '  role: "dev"',
      '}',
    ].join('\n');

    mockReadFile.mockResolvedValue(prsContent);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const prsWriteCall = writeCalls.find(
      (call) => typeof call[0] === 'string' && (call[0] as string).includes('entry.prs')
    );
    const writtenContent = prsWriteCall![1] as string;
    const lines = writtenContent.split('\n');

    // The new @use should appear after @use ./local-b (index 5)
    // and before the blank line / @identity block
    const newLineIndex = lines.indexOf('@use github.com/org/repo/SKILL.md');
    const localBIndex = lines.indexOf('@use ./local-b');
    expect(newLineIndex).toBeGreaterThan(localBIndex);
    expect(newLineIndex).toBe(localBIndex + 1);
  });

  it('should not insert after nested use-like content', async () => {
    mockExistsSync.mockImplementation((p: string) => p.includes('entry.prs'));
    mockReadFile.mockResolvedValue(
      [
        '@meta {',
        '  id: "test"',
        '}',
        '',
        '@skills {',
        '  nested: {',
        '    content: """',
        '    @use github.com/example/nested',
        '    """',
        '  }',
        '}',
      ].join('\n')
    );

    await skillsAddCommand('github.com/new/skill/SKILL.md', {
      file: 'entry.prs',
    });

    const prsWriteCall = mockWriteFile.mock.calls.find((call) =>
      String(call[0]).includes('entry.prs')
    )!;
    const written = String(prsWriteCall[1]);
    expect(written.indexOf('@use github.com/new/skill/SKILL.md')).toBeLessThan(
      written.indexOf('@skills {')
    );
  });

  it('should insert after a meta block with nested objects', async () => {
    mockExistsSync.mockImplementation((p: string) => p.includes('entry.prs'));
    mockReadFile.mockResolvedValue(
      [
        '@meta {',
        '  id: "test"',
        '  template: "}"',
        '  note: "value" # }',
        '  params: {',
        '    mode: "strict"',
        '  }',
        '}',
        '',
        '@identity {',
        '  """Test."""',
        '}',
      ].join('\n')
    );

    await skillsAddCommand('github.com/new/skill/SKILL.md', {
      file: 'entry.prs',
    });

    const prsWriteCall = mockWriteFile.mock.calls.find((call) =>
      String(call[0]).includes('entry.prs')
    )!;
    const lines = String(prsWriteCall[1]).split('\n');
    expect(lines.indexOf('@use github.com/new/skill/SKILL.md')).toBe(8);
  });

  it('should resolve entry file from config when --file not provided', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'custom/main.prs' },
    });
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('custom/main.prs') || p.includes('custom\\main.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('github.com/org/repo/SKILL.md', {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('should handle exception during add', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      return false;
    });
    mockReadFile.mockRejectedValue(new Error('read failure'));

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(process.exitCode).toBe(1);
  });

  it('should fail with network error when remote is unreachable', async () => {
    // Arrange
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS);
    mockResolveRemoteDependency.mockRejectedValueOnce(
      new Error('Could not resolve host: github.com')
    );

    // Act
    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    // Assert
    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(mockConsoleError).toHaveBeenCalledWith('Could not resolve host: github.com');
    expect(process.exitCode).toBe(1);
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('should resolve the requested version instead of the default branch', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsAddCommand('github.com/org/repo/SKILL.md@v1.2.3', {
      file: 'entry.prs',
    });

    expect(mockResolveRemoteDependency).toHaveBeenCalledWith(
      'https://github.com/org/repo',
      ['v1.2.3'],
      undefined,
      false,
      undefined,
      undefined,
      { timeout: undefined }
    );
  });

  it('should include unrelated repo imports in version resolution', async () => {
    mockExistsSync.mockImplementation((p: string) => p.includes('entry.prs'));
    mockReadFile.mockResolvedValue(SAMPLE_PRS);
    mockCollectRemoteImports.mockResolvedValueOnce([
      {
        repoUrl: 'github.com/org/repo.git',
        path: 'standards/base',
        version: 'v2.0.0',
      },
    ]);

    await skillsAddCommand('github.com/org/repo/skills/foo@v2.0.0', {
      file: 'entry.prs',
    });

    expect(mockResolveRemoteDependency).toHaveBeenCalledWith(
      'https://github.com/org/repo',
      ['v2.0.0', 'v2.0.0'],
      undefined,
      false,
      undefined,
      undefined,
      { timeout: undefined }
    );
  });

  it('should migrate a canonical-equivalent repository owner pin', async () => {
    const aliasedOwner = {
      version: 'v1.0.0',
      commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      integrity: 'sha256-old',
      source: 'md',
      skills: [],
    };
    mockExistsSync.mockImplementation(
      (p: string) => p.includes('entry.prs') || p === 'promptscript.lock'
    );
    mockReadFile.mockImplementation(async (p: string) =>
      p === 'promptscript.lock'
        ? JSON.stringify({
            version: 1,
            dependencies: {
              'https://github.com/org/repo.git': aliasedOwner,
            },
          })
        : SAMPLE_PRS
    );

    await skillsAddCommand('github.com/org/repo/skills/foo@v1.0.0', {
      file: 'entry.prs',
    });

    expect(mockResolveRemoteDependency).toHaveBeenCalledWith(
      'https://github.com/org/repo',
      ['v1.0.0'],
      aliasedOwner,
      false,
      undefined,
      undefined,
      { timeout: undefined }
    );
    const lockWriteCall = mockWriteFile.mock.calls.find((call) =>
      String(call[0]).endsWith('promptscript.lock')
    )!;
    const writtenLock = JSON.parse(lockWriteCall[1] as string) as {
      dependencies: Record<string, unknown>;
    };
    expect(writtenLock.dependencies['https://github.com/org/repo.git']).toBeUndefined();
    expect(writtenLock.dependencies['https://github.com/org/repo']).toBeDefined();
  });

  it('should reuse a canonical-equivalent regular repository pin', async () => {
    const regularPin = {
      version: 'v1.0.0',
      commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      integrity: 'sha256-old',
    };
    mockExistsSync.mockImplementation(
      (p: string) => p.includes('entry.prs') || p === 'promptscript.lock'
    );
    mockReadFile.mockImplementation(async (p: string) =>
      p === 'promptscript.lock'
        ? JSON.stringify({
            version: 1,
            dependencies: {
              'https://github.com/org/repo.git': regularPin,
            },
          })
        : SAMPLE_PRS
    );

    await skillsAddCommand('github.com/org/repo/skills/foo@v1.0.0', {
      file: 'entry.prs',
    });

    expect(mockResolveRemoteDependency).toHaveBeenCalledWith(
      'https://github.com/org/repo',
      ['v1.0.0'],
      regularPin,
      false,
      undefined,
      undefined,
      { timeout: undefined }
    );
    const lockWriteCall = mockWriteFile.mock.calls.find((call) =>
      String(call[0]).endsWith('promptscript.lock')
    )!;
    const writtenLock = JSON.parse(lockWriteCall[1] as string) as {
      dependencies: Record<string, unknown>;
    };
    expect(writtenLock.dependencies['https://github.com/org/repo.git']).toEqual(regularPin);
    expect(writtenLock.dependencies['https://github.com/org/repo']).toBeDefined();
  });

  it('should scan configured and build-profile entries with --file', async () => {
    mockExistsSync.mockImplementation((p: string) => p.includes('entry.prs'));
    mockReadFile.mockResolvedValue(SAMPLE_PRS);
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      builds: {
        team: { entry: 'team.prs' },
      },
    });

    await skillsAddCommand('github.com/org/repo/skills/foo', {
      file: 'entry.prs',
    });

    const scannedEntries = mockCollectRemoteImports.mock.calls.map((call) => String(call[0]));
    expect(scannedEntries).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/entry\.prs$/),
        expect.stringMatching(/team\.prs$/),
      ])
    );
    expect(scannedEntries.some((entry) => entry.endsWith('.promptscript/project.prs'))).toBe(false);
  });

  it('should scan an existing implicit entry alongside build profiles', async () => {
    mockExistsSync.mockImplementation(
      (p: string) => p.includes('entry.prs') || p.endsWith('.promptscript/project.prs')
    );
    mockReadFile.mockResolvedValue(SAMPLE_PRS);
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      builds: {
        team: { entry: 'team.prs' },
      },
    });

    await skillsAddCommand('github.com/org/repo/skills/foo', {
      file: 'entry.prs',
    });

    const scannedEntries = mockCollectRemoteImports.mock.calls.map((call) => String(call[0]));
    expect(scannedEntries).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/team\.prs$/),
        expect.stringMatching(/\.promptscript\/project\.prs$/),
      ])
    );
  });

  it('should use real commit hash when remote is accessible', async () => {
    // Arrange
    const realCommit = 'deadbeef12345678901234567890123456789012';
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS);
    mockResolveRemoteDependency.mockResolvedValueOnce({
      version: 'latest',
      commit: realCommit,
      integrity: 'sha256-pending',
    });

    // Act
    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    // Assert
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const lockWriteCall = writeCalls.find((call) => String(call[0]).endsWith('promptscript.lock'));
    expect(lockWriteCall).toBeDefined();
    const lockContent = JSON.parse(lockWriteCall![1] as string) as {
      dependencies: Record<string, { commit: string; skills?: string[]; source?: string }>;
    };
    expect(lockContent.dependencies['github.com/org/repo/SKILL.md']?.commit).toBe(realCommit);
    expect(lockContent.dependencies['github.com/org/repo/SKILL.md']?.skills).toBeUndefined();
    expect(lockContent.dependencies['https://github.com/org/repo']?.commit).toBe(realCommit);
    expect(lockContent.dependencies['https://github.com/org/repo']?.skills).toEqual([
      'github.com/org/repo/SKILL.md',
    ]);
    expect(lockContent.dependencies['https://github.com/org/repo']?.source).toBe('md');
    expect(mockValidateSkillFrontmatter).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        filePath: expect.stringMatching(/repo\/SKILL\.md$/),
      })
    );
  });

  it('should reject a remote without a resolvable commit', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS);
    mockResolveRemoteDependency.mockRejectedValueOnce(
      new Error('Could not resolve a commit for https://github.com/org/repo')
    );

    await skillsAddCommand('github.com/org/repo/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });
});

describe('skillsRemoveCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
  });

  it('should remove a skill from .prs file and lockfile', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });

    const prsContent =
      '@meta {\n  id: "test"\n}\n\n@use github.com/org/repo/SKILL.md\n\n@identity {\n  role: "dev"\n}\n';
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/SKILL.md': {
          version: 'latest',
          commit: '0000000000000000000000000000000000000000',
          integrity: 'sha256-pending',
          source: 'md',
        },
        'https://github.com/org/repo': {
          version: 'latest',
          commit: '0000000000000000000000000000000000000000',
          integrity: 'sha256-pending',
          skills: ['github.com/org/repo/SKILL.md'],
        },
      },
    });

    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('project.prs')) return true;
      if (p === 'promptscript.lock') return true;
      return false;
    });

    let readCallCount = 0;
    mockReadFile.mockImplementation(() => {
      readCallCount++;
      // First call reads the .prs file, second reads the lockfile
      if (readCallCount === 1) return Promise.resolve(prsContent);
      return Promise.resolve(lockContent);
    });

    await skillsRemoveCommand('github.com/org/repo/SKILL.md', {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill removed');

    // Check that the .prs file was written without the @use line
    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const prsWriteCall = writeCalls.find(
      (call) => typeof call[0] === 'string' && (call[0] as string).includes('project.prs')
    );
    expect(prsWriteCall).toBeDefined();
    const writtenContent = prsWriteCall![1] as string;
    expect(writtenContent).not.toContain('@use github.com/org/repo/SKILL.md');
    const lockWriteCall = writeCalls.find((call) => String(call[0]).endsWith('promptscript.lock'));
    const writtenLock = JSON.parse(lockWriteCall![1] as string) as {
      dependencies: Record<string, unknown>;
    };
    expect(writtenLock.dependencies).not.toHaveProperty('https://github.com/org/repo');
  });

  it('should reset managed integrity when preserving a repo pin for another import', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    const source = 'github.com/org/repo/skills/foo@v1.0.0';
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        [source]: {
          version: 'v1.0.0',
          commit: 'a'.repeat(40),
          integrity: 'sha256-foo',
          source: 'md',
        },
        'https://github.com/org/repo': {
          version: 'v1.0.0',
          commit: 'a'.repeat(40),
          integrity: `sha256-${'a'.repeat(64)}`,
          gitUrl: 'git@github.com:org/repo.git',
          skills: [source],
        },
      },
    });
    mockExistsSync.mockImplementation(
      (p: string) => p.includes('project.prs') || p === 'promptscript.lock'
    );
    mockReadFile
      .mockResolvedValueOnce(`@use ${source}\n@use github.com/org/repo/standards/base@v1.0.0\n`)
      .mockResolvedValueOnce(lockContent);
    mockCollectRemoteImports.mockResolvedValueOnce([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'skills/foo',
        version: 'v1.0.0',
      },
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'standards/base',
        version: 'v1.0.0',
      },
    ]);

    await skillsRemoveCommand('skills/foo', {});

    const lockWriteCall = mockWriteFile.mock.calls.find((call) =>
      String(call[0]).endsWith('promptscript.lock')
    )!;
    const writtenLock = JSON.parse(lockWriteCall[1] as string) as {
      dependencies: Record<
        string,
        { gitUrl?: string; integrity?: string; skills?: string[]; source?: string }
      >;
    };
    expect(writtenLock.dependencies['https://github.com/org/repo']).toBeDefined();
    expect(writtenLock.dependencies['https://github.com/org/repo']?.skills).toBeUndefined();
    expect(writtenLock.dependencies['https://github.com/org/repo']?.source).toBeUndefined();
    expect(writtenLock.dependencies['https://github.com/org/repo']?.integrity).toBe(
      'sha256-pending'
    );
    expect(writtenLock.dependencies['https://github.com/org/repo']?.gitUrl).toBe(
      'git@github.com:org/repo.git'
    );
  });

  it('should preserve lock entries for the same import in another file', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    const source = 'github.com/org/repo/skills/foo@v1.0.0';
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        [source]: {
          version: 'v1.0.0',
          commit: 'a'.repeat(40),
          integrity: 'sha256-foo',
          source: 'md',
        },
        'https://github.com/org/repo': {
          version: 'v1.0.0',
          commit: 'a'.repeat(40),
          integrity: 'sha256-pending',
          skills: [source],
        },
      },
    });
    mockExistsSync.mockImplementation(
      (p: string) => p.includes('project.prs') || p === 'promptscript.lock'
    );
    mockReadFile.mockResolvedValueOnce(`@use ${source}\n`).mockResolvedValueOnce(lockContent);
    mockCollectRemoteImports.mockResolvedValueOnce([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'skills/foo',
        version: 'v1.0.0',
        sourceFile: '/project/project.prs',
        sourceLine: 1,
        rawSource: source,
      },
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'skills/foo',
        version: 'v1.0.0',
        sourceFile: '/project/shared.prs',
        sourceLine: 1,
        rawSource: source,
      },
    ]);

    await skillsRemoveCommand('skills/foo', {});

    expect(mockWriteFile).toHaveBeenCalledTimes(1);
    expect(mockWriteFile.mock.calls[0]?.[0]).toContain('project.prs');
  });

  it('should remove one of multiple identical directives', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    const source = 'github.com/org/repo/skills/foo@v1.0.0';
    mockExistsSync.mockImplementation(
      (p: string) => p.includes('project.prs') || p === 'promptscript.lock'
    );
    mockReadFile.mockResolvedValueOnce(`@use ${source}\n@use ${source}\n`).mockResolvedValueOnce(
      JSON.stringify({
        version: 1,
        dependencies: {
          [source]: {
            version: 'v1.0.0',
            commit: 'a'.repeat(40),
            integrity: 'sha256-foo',
            source: 'md',
          },
        },
      })
    );
    mockCollectRemoteImports.mockResolvedValueOnce([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'skills/bar',
        version: 'v1.0.0',
        sourceFile: '/project/project.prs',
        sourceLine: 3,
        rawSource: 'github.com/org/repo/skills/bar@v1.0.0',
      },
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'skills/foo',
        version: 'v1.0.0',
        sourceFile: '/project/project.prs',
        sourceLine: 1,
        rawSource: source,
      },
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'skills/foo',
        version: 'v1.0.0',
        sourceFile: '/project/project.prs',
        sourceLine: 2,
        rawSource: source,
      },
    ]);

    await skillsRemoveCommand(source, {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill removed');
    expect(mockWriteFile).toHaveBeenCalledTimes(1);
    expect(mockWriteFile.mock.calls[0]?.[1]).toBe(`@use ${source}\n`);
  });

  it.each([
    ['as on the next line', ['@use github.com/org/repo/skills/foo(', '  x: "1"', ')', 'as foo']],
    ['the path on the next line', ['@use', '  github.com/org/repo/skills/foo']],
    ['a comment', ['@use github.com/org/repo/skills/foo # note']],
  ])('should remove the whole import with %s', async (_name, use) => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [], input: { entry: 'project.prs' } });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockResolvedValue(['@use ./keep', ...use, '@use ./last', ''].join('\n'));

    await skillsRemoveCommand('foo', {});

    expect(mockWriteFile.mock.calls[0]?.[1]).toBe('@use ./keep\n@use ./last\n');
  });

  it.each([
    [
      'keep the byte order mark when it removes the first line',
      '\uFEFF@use github.com/org/repo/skills/foo\n@use ./keep\n',
      '\uFEFF@use ./keep\n',
    ],
    [
      'keep an import that shares the line with the removed one',
      '@use github.com/org/repo/skills/foo @use ./keep\n',
      ' @use ./keep\n',
    ],
  ])('should %s', async (_name, content, expected) => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [], input: { entry: 'project.prs' } });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockResolvedValue(content);

    await skillsRemoveCommand('foo', {});

    expect(mockWriteFile.mock.calls[0]?.[1]).toBe(expected);
  });

  it('should ignore use-like text inside triple-quoted content', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockResolvedValue(
      [
        '@meta {',
        '  id: "test"',
        '  syntax: "1.1.0"',
        '}',
        '@identity {',
        '  """',
        '  Example:',
        '  @use github.com/org/repo/skills/foo',
        '  """',
        '}',
      ].join('\n')
    );

    await skillsRemoveCommand('foo', {});

    expect(mockFail).toHaveBeenCalledWith('Skill not found: foo');
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it.each([
    ['a string', ['  mode: "strict"', ')']],
    ['a long fence', [`  mode: ${'"'.repeat(4)}`, '  a ") quote', `  ${'"'.repeat(4)})`]],
  ])('should remove a multiline use declaration with %s as argument', async (_name, argument) => {
    const source = 'github.com/org/repo/skills/foo@v1.0.0';
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockExistsSync.mockImplementation(
      (p: string) => p.includes('project.prs') || p === 'promptscript.lock'
    );
    mockReadFile
      .mockResolvedValueOnce(
        [
          '@meta { id: "test" syntax: "1.1.0" }',
          `@use ${source}(`,
          ...argument,
          '@identity { """Test.""" }',
        ].join('\n')
      )
      .mockResolvedValueOnce(
        JSON.stringify({
          version: 1,
          dependencies: {
            [source]: {
              version: 'v1.0.0',
              commit: 'a'.repeat(40),
              integrity: 'sha256-foo',
              source: 'md',
            },
            'https://github.com/org/repo': {
              version: 'v1.0.0',
              commit: 'a'.repeat(40),
              integrity: 'sha256-pending',
              source: 'md',
              skills: [source],
            },
          },
        })
      );
    mockCollectRemoteImports.mockResolvedValueOnce([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'skills/foo',
        version: 'v1.0.0',
        sourceFile: '/project/project.prs',
        sourceLine: 2,
        rawSource: source,
      },
    ]);

    await skillsRemoveCommand('foo', {});

    const prsWriteCall = mockWriteFile.mock.calls.find((call) =>
      String(call[0]).includes('project.prs')
    )!;
    expect(String(prsWriteCall[1])).toBe(
      ['@meta { id: "test" syntax: "1.1.0" }', '@identity { """Test.""" }'].join('\n')
    );
  });

  it('should stop an unterminated parameter scan at the declaration line', async () => {
    const source = 'github.com/org/repo/skills/foo';
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockResolvedValue(`@use ${source}(\n  // no closing parenthesis`);
    mockParse.mockReturnValueOnce({
      ast: {
        uses: [{ path: { raw: source }, loc: { offset: 0 } }],
        blocks: [],
        extends: [],
      },
      errors: [],
    });

    await skillsRemoveCommand('foo', {});

    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.stringContaining('project.prs'),
      '  // no closing parenthesis',
      'utf-8'
    );
  });

  it('should reject invalid PromptScript before removal', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockResolvedValue('@use (');

    await skillsRemoveCommand('foo', {});

    expect(mockFail).toHaveBeenCalledWith('Failed to remove skill');
    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('Cannot remove a skill from invalid PromptScript')
    );
  });

  it('should ignore imports from a different repository during removal', async () => {
    const source = 'github.com/org/repo/skills/foo';
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockResolvedValue(`@use ${source}\n`);
    mockCollectRemoteImports.mockResolvedValue([
      {
        repoUrl: 'https://github.com/other/repo',
        path: 'skills/bar',
        version: 'latest',
        sourceFile: '/project/other.prs',
        sourceLine: 1,
      },
    ]);

    await skillsRemoveCommand('foo', {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill removed');
  });

  it('should report a lockfile update during a removal dry run', async () => {
    const source = 'github.com/org/repo/skills/foo';
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockExistsSync.mockImplementation(
      (p: string) => p.includes('project.prs') || p === 'promptscript.lock'
    );
    mockReadFile.mockResolvedValueOnce(`@use ${source}\n`).mockResolvedValueOnce(
      JSON.stringify({
        version: 1,
        dependencies: {
          [source]: {
            version: 'latest',
            commit: 'a'.repeat(40),
            integrity: 'sha256-foo',
            source: 'md',
          },
        },
      })
    );

    await skillsRemoveCommand('foo', { dryRun: true });

    expect(mockSucceed).toHaveBeenCalledWith('Dry run — no files modified');
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('should fail when skill not found', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('project.prs')) return true;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS);

    await skillsRemoveCommand('nonexistent-skill', {});

    expect(mockFail).toHaveBeenCalledWith(expect.stringContaining('Skill not found'));

    await skillsRemoveCommand('bot:pwsecret@host.example/org/repo', {});

    expect(mockFail).toHaveBeenLastCalledWith('Skill not found: host.example/org/repo');
    expect(process.exitCode).toBe(1);
  });

  it('should not write files in dry-run mode', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });

    const prsContent =
      '@meta {\n  id: "test"\n}\n\n@use github.com/org/repo/SKILL.md\n\n@identity {\n  role: "dev"\n}\n';
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('project.prs')) return true;
      return false;
    });
    mockReadFile.mockResolvedValue(prsContent);

    await skillsRemoveCommand('github.com/org/repo/SKILL.md', {
      dryRun: true,
    });

    expect(mockSucceed).toHaveBeenCalledWith('Dry run — no files modified');
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('should handle exception during remove', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockRejectedValue(new Error('config failure'));

    await skillsRemoveCommand('some-skill', {});

    expect(mockFail).toHaveBeenCalledWith('Failed to remove skill');
    expect(process.exitCode).toBe(1);
  });

  it('should handle removal when skill path is not in lockfile', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });

    const prsContent =
      '@meta {\n  id: "test"\n}\n\n@use github.com/org/repo/SKILL.md\n\n@identity {\n  role: "dev"\n}\n';
    // Lockfile exists but has no matching entry
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {},
    });

    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('project.prs')) return true;
      if (p === 'promptscript.lock') return true;
      return false;
    });

    let readCallCount = 0;
    mockReadFile.mockImplementation(() => {
      readCallCount++;
      if (readCallCount === 1) return Promise.resolve(prsContent);
      return Promise.resolve(lockContent);
    });

    await skillsRemoveCommand('github.com/org/repo/SKILL.md', {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill removed');
    // Should write the .prs file but NOT the lockfile (since no lock entry matched)
    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    // Only the .prs file should be written, not the lockfile
    expect(writeCalls.length).toBe(1);
  });

  it('should match skill by partial name', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });

    const prsContent =
      '@meta {\n  id: "test"\n}\n\n@use github.com/org/repo/SKILL.md\n\n@identity {\n  role: "dev"\n}\n';
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('project.prs')) return true;
      if (p === 'promptscript.lock') return false;
      return false;
    });
    mockReadFile.mockResolvedValue(prsContent);

    // Should match by partial name 'repo/SKILL'
    await skillsRemoveCommand('repo/SKILL', {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill removed');
  });

  it('should reject an ambiguous partial match without writing', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockResolvedValue(
      '@use github.com/a/repo/skills/review\n@use github.com/b/repo/skills/reviewer\n'
    );

    await skillsRemoveCommand('review', {});

    expect(mockFail).toHaveBeenCalledWith('Multiple skills matched: review');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });
});

describe('skillsListCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
  });

  it.each([
    ['a text block', '  """', '  """'],
    ['a long fence', '  """"', '  """"'],
    ['a multiline string', '  role: "', '"'],
  ])('should not list @use lines inside %s', async (_name, open, close) => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [], input: { entry: 'project.prs' } });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockResolvedValue(
      ['@use ./real', '@identity {', open, '@use ./example', close, '}'].join('\n')
    );

    await skillsListCommand();

    expect(mockSucceed).toHaveBeenCalledWith('Found 1 skill(s)');
  });

  it('should list an import without its comment and parameters', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [], input: { entry: 'project.prs' } });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockResolvedValue('@use ../skills/real # note\n@use ../skills/new(x: "1")\n');

    await skillsListCommand();

    expect(vi.mocked(ConsoleOutput.info).mock.calls).toEqual([
      ['../skills/real'],
      ['../skills/new'],
    ]);
  });

  it('should list all imported skills', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('project.prs')) return true;
      return false;
    });

    const prsContent = [
      '@meta {',
      '  id: "test"',
      '}',
      '',
      '@use ./local-module',
      '@use github.com/org/repo/SKILL.md',
      '',
      '@identity {',
      '  role: "dev"',
      '}',
    ].join('\n');
    mockReadFile.mockResolvedValue(prsContent);

    await skillsListCommand();

    expect(mockSucceed).toHaveBeenCalledWith('Found 2 skill(s)');
  });

  it('keeps URL passwords of @use lines out of the list', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [], input: { entry: 'project.prs' } });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockResolvedValue('@use bot:pwsecret@gitlab/org/repo/SKILL.md\n');

    await skillsListCommand();

    expect(ConsoleOutput.info).toHaveBeenCalledWith('gitlab/org/repo/SKILL.md');
  });

  it('reports a failure that is not an Error', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [], input: { entry: 'project.prs' } });
    mockExistsSync.mockImplementation((p: string) => p.includes('project.prs'));
    mockReadFile.mockRejectedValue('read of bot:pwsecret@git.example/r failed');

    await skillsListCommand();

    expect(ConsoleOutput.error).toHaveBeenCalledWith('read of git.example/r failed');
  });

  it('should show message when no skills found', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockExistsSync.mockImplementation((p: string) => {
      if (p.includes('project.prs')) return true;
      return false;
    });
    mockReadFile.mockResolvedValue('@meta {\n  id: "test"\n}\n');

    await skillsListCommand();

    expect(mockSucceed).toHaveBeenCalledWith('Found 0 skill(s)');
  });

  it('should handle exception during list', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockRejectedValue(new Error('config load failure'));

    await skillsListCommand();

    expect(mockFail).toHaveBeenCalledWith('Failed to list skills');
    expect(process.exitCode).toBe(1);
  });

  it('should handle non-Error exception during list', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockRejectedValue('string error');

    await skillsListCommand();

    expect(mockFail).toHaveBeenCalledWith('Failed to list skills');
    expect(process.exitCode).toBe(1);
  });
});

describe('skillsUpdateCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockValidateRemoteAccess.mockResolvedValue({
      accessible: true,
      headCommit: 'abc1234567890123456789012345678901234567890'.slice(0, 40),
    });
  });

  it('should update all md-sourced skills', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/SKILL.md': {
          version: 'v1.0.0',
          commit: 'abc123',
          integrity: 'sha256-xyz',
          source: 'md',
        },
        'github.com/other/repo': {
          version: 'v2.0.0',
          commit: 'def456',
          integrity: 'sha256-abc',
        },
      },
    });

    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return true;
      return false;
    });
    mockReadFile.mockResolvedValue(lockContent);
    mockResolveRemoteDependency.mockResolvedValueOnce({
      version: 'v1.0.0',
      commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      integrity: 'sha256-pending',
    });

    await skillsUpdateCommand(undefined, {});

    expect(mockSucceed).toHaveBeenCalledWith('Updated 1 skill(s)');
    expect(mockWriteFile).toHaveBeenCalled();
    const writeCall = mockWriteFile.mock.calls[0]!;
    const written = JSON.parse(writeCall[1] as string);
    const entry = written.dependencies['github.com/org/repo/SKILL.md'];
    expect(entry.commit).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(entry.integrity).toBe('sha256-deadbeef');
    expect(written.dependencies['https://github.com/org/repo'].commit).toBe(
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    );
    expect(typeof entry.fetchedAt).toBe('string');
  });

  it('should not fetch a lockfile entry with an unsafe repository path', async () => {
    mockExistsSync.mockImplementation((p: string) => p === 'promptscript.lock');
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'github.com/org/../SKILL.md': {
            version: 'v1.0.0',
            commit: 'abc123',
            integrity: 'sha256-xyz',
            source: 'md',
          },
        },
      })
    );

    await skillsUpdateCommand(undefined, {});

    expect(mockResolveRemoteDependency).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should skip md-sourced skills when the remote is unreachable', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/SKILL.md': {
          version: 'v1.0.0',
          commit: 'abc123',
          integrity: 'sha256-xyz',
          source: 'md',
        },
      },
    });

    mockExistsSync.mockImplementation((p: string) => p === 'promptscript.lock');
    mockReadFile.mockResolvedValue(lockContent);
    mockResolveRemoteDependency.mockRejectedValueOnce(new Error('remote unreachable'));

    await skillsUpdateCommand(undefined, {});

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockConsoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('Skipped github.com/org/repo/SKILL.md')
    );
    expect(process.exitCode).toBe(1);
  });

  it('should warn when no md-sourced skills in lockfile', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/other/repo': {
          version: 'v2.0.0',
          commit: 'def456',
          integrity: 'sha256-abc',
        },
      },
    });

    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return true;
      return false;
    });
    mockReadFile.mockResolvedValue(lockContent);

    await skillsUpdateCommand(undefined, {});

    expect(mockWarn).toHaveBeenCalledWith('No markdown-sourced skills found in lockfile');
  });

  it('should update lockfile-managed skills without project configuration', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/skills/foo': {
          version: 'latest',
          commit: 'abc123',
          integrity: 'sha256-xyz',
          source: 'md',
        },
      },
    });
    mockExistsSync.mockImplementation((p: string) => p === 'promptscript.lock');
    mockReadFile.mockResolvedValue(lockContent);
    mockFindConfigFile.mockReturnValue(null);

    await skillsUpdateCommand(undefined, {});

    expect(mockResolveRemoteDependency).toHaveBeenCalled();
    expect(mockWriteFile).toHaveBeenCalledWith('promptscript.lock', expect.any(String), 'utf-8');
    expect(mockSucceed).toHaveBeenCalledWith('Updated 1 skill(s)');
  });

  it('should update a repository-root skill entry', async () => {
    const key = 'github.com/org/repo';
    mockExistsSync.mockImplementation((p: string) => p === 'promptscript.lock');
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          [key]: {
            version: 'latest',
            commit: 'abc123',
            integrity: 'sha256-xyz',
            source: 'md',
          },
          'github.com/other/repo/skills/foo': {
            version: 'latest',
            commit: 'def456',
            integrity: 'sha256-other',
            source: 'md',
          },
        },
      })
    );

    await skillsUpdateCommand(undefined, {});

    expect(mockReadFile).toHaveBeenCalledWith(expect.stringMatching(/repo\/SKILL\.md$/), 'utf-8');
    expect(mockSucceed).toHaveBeenCalledWith('Updated 2 skill(s)');
  });

  it('should scan a single non-default entry without project configuration', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/skills/foo': {
          version: 'v1.0.0',
          commit: 'a'.repeat(40),
          integrity: 'sha256-foo',
          source: 'md',
        },
      },
    });
    mockExistsSync.mockImplementation(
      (p: string) => p === 'promptscript.lock' || p.endsWith('.promptscript')
    );
    mockReadFile.mockResolvedValue(lockContent);
    mockFindConfigFile.mockReturnValue(null);
    mockReaddir.mockResolvedValue(['custom.prs']);

    await skillsUpdateCommand(undefined, {});

    expect(mockCollectRemoteImports).toHaveBeenCalledWith(
      expect.stringMatching(/\.promptscript\/custom\.prs$/),
      expect.objectContaining({ strict: true })
    );
    expect(mockSucceed).toHaveBeenCalledWith('Updated 1 skill(s)');
  });

  it('should scan an existing default entry without project configuration', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/skills/foo': {
          version: 'latest',
          commit: 'a'.repeat(40),
          integrity: 'sha256-foo',
          source: 'md',
        },
      },
    });
    mockExistsSync.mockImplementation(
      (p: string) => p === 'promptscript.lock' || p.endsWith('.promptscript/project.prs')
    );
    mockReadFile.mockResolvedValue(lockContent);
    mockFindConfigFile.mockReturnValue(null);

    await skillsUpdateCommand(undefined, {});

    expect(mockCollectRemoteImports).toHaveBeenCalledWith(
      expect.stringMatching(/\.promptscript\/project\.prs$/),
      expect.objectContaining({ strict: true })
    );
  });

  it('should fail when name filter matches nothing', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/SKILL.md': {
          version: 'v1.0.0',
          commit: 'abc123',
          integrity: 'sha256-xyz',
          source: 'md',
        },
      },
    });

    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return true;
      return false;
    });
    mockReadFile.mockResolvedValue(lockContent);

    await skillsUpdateCommand('nonexistent', {});

    expect(mockFail).toHaveBeenCalledWith(expect.stringContaining('No skill matched'));
    expect(process.exitCode).toBe(1);
  });

  it('should not write in dry-run mode', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/SKILL.md': {
          version: 'v1.0.0',
          commit: 'abc123',
          integrity: 'sha256-xyz',
          source: 'md',
        },
      },
    });

    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return true;
      return false;
    });
    mockReadFile.mockResolvedValue(lockContent);

    await skillsUpdateCommand(undefined, { dryRun: true });

    expect(mockSucceed).toHaveBeenCalledWith('Dry run — lockfile not written');
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('should handle exception during update', async () => {
    // Make loadLockfile succeed first, then fail on saveLockfile
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/SKILL.md': {
          version: 'v1.0.0',
          commit: 'abc123',
          integrity: 'sha256-xyz',
          source: 'md',
        },
      },
    });

    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return true;
      return false;
    });
    mockReadFile.mockResolvedValue(lockContent);
    mockWriteFile.mockRejectedValue(new Error('write failure'));

    await skillsUpdateCommand(undefined, {});

    expect(mockFail).toHaveBeenCalledWith('Failed to update skills');
    expect(process.exitCode).toBe(1);
  });

  it('should handle non-Error exception during update', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/SKILL.md': {
          version: 'v1.0.0',
          commit: 'abc123',
          integrity: 'sha256-xyz',
          source: 'md',
        },
      },
    });

    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return true;
      return false;
    });
    mockReadFile.mockResolvedValue(lockContent);
    // Simulate a non-Error throw from saveLockfile
    mockWriteFile.mockRejectedValue('string error');

    await skillsUpdateCommand(undefined, {});

    expect(mockFail).toHaveBeenCalledWith('Failed to update skills');
    expect(process.exitCode).toBe(1);
  });

  it('should update a specific skill by name', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/SKILL.md': {
          version: 'v1.0.0',
          commit: 'abc123',
          integrity: 'sha256-xyz',
          source: 'md',
        },
        'github.com/other/repo/SKILL.md': {
          version: 'v2.0.0',
          commit: 'def456',
          integrity: 'sha256-abc',
          source: 'md',
        },
      },
    });

    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return true;
      return false;
    });
    mockReadFile.mockResolvedValue(lockContent);
    mockWriteFile.mockResolvedValue(undefined);

    await skillsUpdateCommand('other', {});

    expect(mockSucceed).toHaveBeenCalledWith('Updated 1 skill(s)');
    expect(mockWriteFile).toHaveBeenCalled();
  });

  it('should preserve unrelated import constraints during update', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/skills/foo@v1.0.0': {
          version: 'v1.0.0',
          commit: 'abc123',
          integrity: 'sha256-xyz',
          source: 'md',
        },
      },
    });
    mockExistsSync.mockImplementation((p: string) => p === 'promptscript.lock');
    mockReadFile.mockResolvedValue(lockContent);
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockCollectRemoteImports.mockResolvedValueOnce([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'standards/base',
        version: 'v1.0.0',
      },
    ]);

    await skillsUpdateCommand(undefined, {});

    expect(mockResolveRemoteDependency).toHaveBeenCalledWith(
      'https://github.com/org/repo',
      ['v1.0.0', 'v1.0.0'],
      undefined,
      true,
      undefined,
      undefined,
      { timeout: undefined }
    );
  });

  it('should reject an ambiguous update name', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/a/repo/skills/review': {
          version: 'latest',
          commit: 'abc123',
          integrity: 'sha256-a',
          source: 'md',
        },
        'github.com/b/repo/skills/reviewer': {
          version: 'latest',
          commit: 'def456',
          integrity: 'sha256-b',
          source: 'md',
        },
      },
    });
    mockExistsSync.mockImplementation((p: string) => p === 'promptscript.lock');
    mockReadFile.mockResolvedValue(lockContent);

    await skillsUpdateCommand('review', {});

    expect(mockFail).toHaveBeenCalledWith('Multiple skills matched: review');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should skip a skill when remote resolution throws an exception', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/SKILL.md': {
          version: 'v1.0.0',
          commit: 'abc123',
          integrity: 'sha256-xyz',
          source: 'md',
        },
      },
    });

    mockExistsSync.mockImplementation((p: string) => p === 'promptscript.lock');
    mockReadFile.mockResolvedValue(lockContent);
    mockResolveRemoteDependency.mockRejectedValueOnce(new Error('network failure'));

    await skillsUpdateCommand(undefined, {});

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockConsoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('Skipped github.com/org/repo/SKILL.md')
    );
    expect(process.exitCode).toBe(1);
  });

  it('keeps URL passwords of lock keys out of a dry-run update', async () => {
    mockExistsSync.mockImplementation((p: string) => p === 'promptscript.lock');
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'bot:pwsecret@gitlab/org/repo/SKILL.md': {
            version: 'v1.0.0',
            commit: 'abc123',
            integrity: 'sha256-xyz',
            source: 'md',
          },
        },
      })
    );
    mockResolveRemoteDependency.mockRejectedValueOnce(new Error('network failure'));

    await skillsUpdateCommand(undefined, { dryRun: true });

    const warned = mockConsoleWarn.mock.calls.join('\n');
    expect(warned).toContain('Would skip gitlab/org/repo/SKILL.md');
    expect(warned).not.toContain('pwsecret');
  });

  it('should report skipped skills and fail a dry-run update', async () => {
    const key = 'github.com/org/repo/SKILL.md';
    mockExistsSync.mockImplementation((p: string) => p === 'promptscript.lock');
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          [key]: {
            version: 'v1.0.0',
            commit: 'abc123',
            integrity: 'sha256-xyz',
            source: 'md',
          },
        },
      })
    );
    mockResolveRemoteDependency.mockRejectedValueOnce(new Error('network failure'));

    await skillsUpdateCommand(undefined, { dryRun: true });

    expect(mockSucceed).toHaveBeenCalledWith('Dry run — lockfile not written');
    expect(mockConsoleWarn).toHaveBeenCalledWith(expect.stringContaining(`Would skip ${key}`));
    expect(process.exitCode).toBe(1);
  });

  it('should migrate a canonical repository owner during update', async () => {
    const key = 'github.com/org/repo/skills/foo';
    const oldOwner = 'https://github.com/org/repo.git';
    mockExistsSync.mockImplementation((p: string) => p === 'promptscript.lock');
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          [key]: {
            version: 'v1.0.0',
            commit: 'old',
            integrity: 'sha256-old',
            source: 'md',
          },
          [oldOwner]: {
            version: 'v1.0.0',
            commit: 'old',
            integrity: 'sha256-pending',
            source: 'md',
            skills: [key],
          },
        },
      })
    );

    await skillsUpdateCommand(undefined, {});

    const lockWriteCall = mockWriteFile.mock.calls.find((call) =>
      String(call[0]).endsWith('promptscript.lock')
    )!;
    const lock = JSON.parse(lockWriteCall[1] as string) as {
      dependencies: Record<string, unknown>;
    };
    expect(lock.dependencies[oldOwner]).toBeUndefined();
    expect(lock.dependencies['https://github.com/org/repo']).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Frontmatter validation paths added in fix(cli): post-format + validation.
// These exercise extractSubPath / deriveSkillFolderName / collectExistingSkillNames /
// fetchAndValidateRemoteSkill / printValidationIssues plus the new branches in
// skillsAddCommand and skillsUpdateCommand.
// ---------------------------------------------------------------------------

const SAMPLE_PRS_FOR_VALIDATION = `@meta {\n  id: "test"\n  version: "1.0.0"\n}\n\nHello.\n`;

/**
 * Wire mockExistsSync / mockMkdtemp / mockReadFile so the validation path
 * runs end-to-end and "clones" a virtual SKILL.md whose content is `skillContent`.
 */
function arrangeValidation(opts: {
  entryFile?: string;
  lockExists?: boolean;
  lockContent?: string;
  skillContent: string;
  prsContent?: string;
}): void {
  const entry = opts.entryFile ?? 'entry.prs';
  mockMkdtemp.mockReset();
  mockMkdtemp.mockResolvedValue('/tmp/prs-skill-validate-xyz');
  mockExistsSync.mockImplementation((p: string) => {
    if (typeof p !== 'string') return false;
    if (p === 'promptscript.lock') return Boolean(opts.lockExists);
    if (p.includes('prs-skill-validate-xyz')) return !p.endsWith('.prs');
    if (p.includes(entry)) return true;
    return false;
  });
  mockReadFile.mockImplementation((p: string) => {
    if (typeof p !== 'string') return Promise.reject(new Error('bad path'));
    if (p === 'promptscript.lock') {
      return Promise.resolve(opts.lockContent ?? '{"version":1,"dependencies":{}}');
    }
    if (p.includes('prs-skill-validate-xyz')) {
      return Promise.resolve(opts.skillContent);
    }
    if (p.includes(entry)) {
      return Promise.resolve(opts.prsContent ?? SAMPLE_PRS_FOR_VALIDATION);
    }
    return Promise.reject(new Error(`unexpected read: ${p}`));
  });
}

describe('skillsAddCommand frontmatter validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    mockWriteFile.mockReset();
    mockWriteFile.mockResolvedValue(undefined);
    // Re-prime defaults that vi.clearAllMocks wipes.
    mockValidateRemoteAccess.mockResolvedValue({
      accessible: true,
      headCommit: 'abc1234567890123456789012345678901234567890'.slice(0, 40),
    });
    mockValidateSkillFrontmatter.mockReturnValue({ valid: true, issues: [] });
    mockFormatSkillValidationIssues.mockReturnValue('');
    mockHashContent.mockReturnValue('sha256-deadbeef');
    mockCloneAtTag.mockResolvedValue(undefined);
    mockCheckoutCommit.mockResolvedValue(undefined);
    mockCreateGitRegistry.mockImplementation(() => ({
      cloneAtTag: mockCloneAtTag,
      checkoutCommit: mockCheckoutCommit,
    }));
    mockRm.mockResolvedValue(undefined);
  });

  it('rejects plain http:// sources before any network call', async () => {
    await skillsAddCommand('http://github.com/foo/bar/SKILL.md', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith(expect.stringContaining('Plain HTTP'));
    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('https://'));
    expect(process.exitCode).toBe(1);
    expect(mockMkdtemp).not.toHaveBeenCalled();
    expect(mockValidateRemoteAccess).not.toHaveBeenCalled();
  });

  it('clones, validates and stores the real integrity hash on success', async () => {
    arrangeValidation({ skillContent: '---\nname: x\n---\nbody' });
    mockHashContent.mockReturnValue('sha256-realhash');

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockCreateGitRegistry).toHaveBeenCalledWith({
      url: 'https://github.com/org/repo',
    });
    expect(mockCloneAtTag).toHaveBeenCalled();
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const lockWriteCall = writeCalls.find((c) => String(c[0]).endsWith('promptscript.lock'));
    const lock = JSON.parse(lockWriteCall![1] as string) as {
      dependencies: Record<string, { integrity: string }>;
    };
    expect(lock.dependencies['github.com/org/repo/skills/foo/SKILL.md']!.integrity).toBe(
      'sha256-realhash'
    );
    // tmp dir cleaned up
    expect(mockRm).toHaveBeenCalledWith(
      '/tmp/prs-skill-validate-xyz',
      expect.objectContaining({ recursive: true, force: true })
    );
  });

  it('fails when the transaction lock cannot be opened', async () => {
    mockOpen.mockRejectedValueOnce('lock open failed');

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockConsoleError).toHaveBeenCalledWith('lock open failed');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('treats a lock that disappears during stale checking as active', async () => {
    const lockError = Object.assign(new Error('lock exists'), { code: 'EEXIST' });
    const missingLockError = Object.assign(new Error('lock disappeared'), { code: 'ENOENT' });
    mockOpen.mockRejectedValueOnce(lockError);
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.reject(missingLockError);
      }
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('Another "prs skills add" is already running')
    );
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('uses lock mtime when stale metadata is malformed', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody' });
    mockOpen.mockRejectedValueOnce(Object.assign(new Error('lock exists'), { code: 'EEXIST' }));
    mockOpen.mockResolvedValueOnce(mockLockFile);
    mockStat.mockResolvedValue({ mtimeMs: Date.now() - 60 * 60 * 1000 });
    mockReadFile.mockImplementation((filePath: string) => {
      // The breaker reads its own break file back before it removes the lock.
      if (filePath.endsWith('.break')) {
        return Promise.resolve(mockLockFile.writeFile.mock.calls.at(-1)?.[0]);
      }
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.resolve('{malformed');
      }
      if (filePath.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: foo\n---\nbody');
      }
      if (filePath.includes('entry.prs')) {
        return Promise.resolve(SAMPLE_PRS_FOR_VALIDATION);
      }
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockStat).toHaveBeenCalledWith(expect.stringContaining('.promptscript-skills-add.lock'));
    // The lock, its break file, the lock again.
    expect(mockOpen).toHaveBeenCalledTimes(3);
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('recovers when stale-lock stat reports that the lock was removed', async () => {
    const lockError = Object.assign(new Error('lock exists'), { code: 'EEXIST' });
    mockOpen.mockRejectedValueOnce(lockError).mockResolvedValueOnce(mockLockFile);
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.resolve('{malformed');
      }
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });
    mockStat.mockRejectedValueOnce(
      Object.assign(new Error('lock disappeared'), { code: 'ENOENT' })
    );

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockOpen).toHaveBeenCalledTimes(2);
    expect(mockSucceed).not.toHaveBeenCalled();
    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('unexpected read'));
    expect(process.exitCode).toBe(1);
  });

  it('cleans up a lock when writing lock metadata fails', async () => {
    const writeError = new Error('lock metadata write failed');
    mockLockFile.writeFile.mockRejectedValueOnce(writeError);
    mockLockFile.close.mockRejectedValueOnce(new Error('close failed'));
    mockRm.mockRejectedValueOnce(new Error('lock cleanup failed'));

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockLockFile.close).toHaveBeenCalled();
    expect(mockRm).toHaveBeenCalledWith(expect.stringContaining('.promptscript-skills-add.lock'), {
      force: true,
    });
    expect(mockConsoleError).toHaveBeenCalledWith('lock metadata write failed');
    expect(process.exitCode).toBe(1);
  });

  it('fails after both lock acquisition attempts remain occupied', async () => {
    const lockError = Object.assign(new Error('lock exists'), { code: 'EEXIST' });
    mockOpen.mockImplementation((path: string) =>
      path.endsWith('.break') ? Promise.resolve(mockLockFile) : Promise.reject(lockError)
    );
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.resolve(
          JSON.stringify({ acquiredAt: Date.now(), pid: 99999999, token: 'stale' })
        );
      }
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    // Both attempts take the break file between two tries for the lock.
    expect(mockOpen).toHaveBeenCalledTimes(4);
    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('Another "prs skills add" is already running')
    );
    expect(process.exitCode).toBe(1);
  });

  it('ignores lock close and metadata cleanup failures during release', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody' });
    mockLockFile.close.mockRejectedValueOnce(new Error('close failed'));
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.reject(new Error('metadata read failed'));
      }
      if (filePath.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: foo\n---\nbody');
      }
      if (filePath.includes('entry.prs')) {
        return Promise.resolve(SAMPLE_PRS_FOR_VALIDATION);
      }
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(mockLockFile.close).toHaveBeenCalled();
    expect(process.exitCode).not.toBe(1);
  });

  it('does not remove a lock owned by another transaction during release', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody' });
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath.includes('.promptscript-skills-add.lock')) {
        return Promise.resolve(
          JSON.stringify({ acquiredAt: Date.now(), pid: process.pid, token: 'other-owner' })
        );
      }
      if (filePath.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: foo\n---\nbody');
      }
      if (filePath.includes('entry.prs')) {
        return Promise.resolve(SAMPLE_PRS_FOR_VALIDATION);
      }
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(mockRm).not.toHaveBeenCalledWith(
      expect.stringContaining('.promptscript-skills-add.lock'),
      { force: true }
    );
  });

  it('reports a non-ENOENT lstat failure before an atomic write', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody' });
    mockLstat.mockRejectedValueOnce(new Error('lstat failed'));

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockConsoleError).toHaveBeenCalledWith('lstat failed');
    expect(mockRename).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('preserves an entry symlink when atomic write rejects it', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody' });
    mockLstat.mockResolvedValue({
      mode: 0o120777,
      isSymbolicLink: () => true,
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('symlink'));
    expect(mockRename).not.toHaveBeenCalled();
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('preserves a lockfile symlink when atomic write rejects it', async () => {
    arrangeValidation({
      skillContent: '---\nname: foo\n---\nbody',
      lockExists: true,
    });
    mockLstat.mockImplementation(async (filePath: string) => ({
      mode: 0o100600,
      isSymbolicLink: () => filePath.endsWith('promptscript.lock'),
    }));

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('symlink'));
    expect(mockRename).toHaveBeenCalledTimes(1);
    expect(mockRename.mock.calls[0]?.[1]).toEqual(expect.stringContaining('entry.prs'));
    expect(process.exitCode).toBe(1);
  });

  it('treats a lockfile removed during the initial read as missing', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody', lockExists: true });
    const missingLockfile = Object.assign(new Error('lockfile disappeared'), { code: 'ENOENT' });
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath === 'promptscript.lock') {
        return Promise.reject(missingLockfile);
      }
      if (filePath.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: foo\n---\nbody');
      }
      if (filePath.includes('entry.prs')) {
        return Promise.resolve(SAMPLE_PRS_FOR_VALIDATION);
      }
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('Cannot read promptscript.lock')
    );
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('removes a newly created lockfile when a post-write failure triggers rollback', async () => {
    const originalEntry = SAMPLE_PRS_FOR_VALIDATION;
    let currentEntry = originalEntry;
    let currentLockfile: string | undefined;
    let pendingEntry = '';
    let pendingLockfile = '';
    let rollbackStarted = false;
    let lockfileExists = false;

    arrangeValidation({
      skillContent: '---\nname: foo\n---\nbody',
      prsContent: originalEntry,
    });
    mockExistsSync.mockImplementation((filePath: string) => {
      if (filePath === 'promptscript.lock') return lockfileExists;
      if (filePath.includes('prs-skill-validate-xyz')) return !filePath.endsWith('.prs');
      return filePath.includes('entry.prs');
    });
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath === 'promptscript.lock') return Promise.resolve(currentLockfile);
      if (filePath.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: foo\n---\nbody');
      }
      if (filePath.includes('entry.prs')) {
        return Promise.resolve(rollbackStarted ? originalEntry : currentEntry);
      }
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });
    mockWriteFile.mockImplementation(async (filePath: string, fileContent: string) => {
      if (filePath.endsWith('entry.prs')) {
        pendingEntry = fileContent;
      }
      if (filePath.endsWith('promptscript.lock')) {
        pendingLockfile = fileContent;
      }
    });
    mockRename.mockImplementation(async (_temporaryFile: string, filePath: string) => {
      if (filePath === 'entry.prs') currentEntry = pendingEntry;
      if (filePath === 'promptscript.lock') {
        currentLockfile = pendingLockfile;
        lockfileExists = true;
      }
    });
    mockRm.mockImplementation(async (filePath: string) => {
      if (filePath === 'promptscript.lock') {
        lockfileExists = false;
        currentLockfile = undefined;
      }
    });
    mockSucceed.mockImplementationOnce(() => {
      rollbackStarted = true;
      throw new Error('post-write failure');
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockRm).toHaveBeenCalledWith('promptscript.lock', { force: true });
    expect(currentLockfile).toBeUndefined();
    expect(currentEntry).toBe(originalEntry);
    expect(mockConsoleError).toHaveBeenCalledWith('post-write failure');
    expect(process.exitCode).toBe(1);
  });

  it('preserves a concurrently-created lockfile during rollback', async () => {
    const originalEntry = SAMPLE_PRS_FOR_VALIDATION;
    const concurrentLockfile = '{"version":1,"dependencies":{"other":"process"}}';
    let currentEntry = originalEntry;
    const currentLockfile = concurrentLockfile;
    let lockfileExists = false;
    arrangeValidation({
      skillContent: '---\nname: x\n---\nbody',
      prsContent: originalEntry,
    });
    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return lockfileExists;
      if (p.includes('prs-skill-validate-xyz')) return !p.endsWith('.prs');
      return p.includes('entry.prs');
    });
    mockReadFile.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return Promise.resolve(currentLockfile);
      if (p.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: x\n---\nbody');
      }
      if (p.includes('entry.prs')) return Promise.resolve(currentEntry);
      return Promise.reject(new Error(`unexpected read: ${p}`));
    });
    mockWriteFile.mockImplementation(async (filePath: string, fileContent: string) => {
      if (filePath.endsWith('promptscript.lock')) {
        throw new Error('lockfile write failed');
      }
      currentEntry = fileContent;
      lockfileExists = true;
      return undefined;
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(currentEntry).toBe(originalEntry);
    expect(currentLockfile).toBe(concurrentLockfile);
    expect(mockRm).not.toHaveBeenCalledWith(
      'promptscript.lock',
      expect.objectContaining({ force: true })
    );
    expect(
      (mockWriteFile.mock.calls as unknown[][]).filter((call) =>
        String(call[0]).endsWith('promptscript.lock')
      )
    ).toHaveLength(0);
    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('changed during skills add')
    );
  });

  it('aborts without overwriting a concurrent .prs edit', async () => {
    const originalEntry = SAMPLE_PRS_FOR_VALIDATION;
    const concurrentEntry = `${originalEntry}// concurrent edit\n`;
    arrangeValidation({
      skillContent: '---\nname: x\n---\nbody',
      prsContent: originalEntry,
    });
    let entryReadCount = 0;
    mockReadFile.mockImplementation((p: string) => {
      if (p.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: x\n---\nbody');
      }
      if (p.includes('entry.prs')) {
        entryReadCount += 1;
        return Promise.resolve(entryReadCount === 1 ? originalEntry : concurrentEntry);
      }
      return Promise.reject(new Error(`unexpected read: ${p}`));
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(entryReadCount).toBe(2);
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('Cannot update'));
    expect(concurrentEntry).toContain('// concurrent edit');
  });

  it('preserves a concurrent .prs edit during rollback', async () => {
    const originalEntry = SAMPLE_PRS_FOR_VALIDATION;
    let currentEntry = originalEntry;
    arrangeValidation({
      skillContent: '---\nname: x\n---\nbody',
      lockExists: true,
      lockContent: JSON.stringify({
        version: 1,
        dependencies: {
          'https://github.com/org/repo': {
            version: 'latest',
            commit: 'old',
            integrity: 'sha256-pending',
          },
        },
      }),
      prsContent: originalEntry,
    });
    mockReadFile.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') {
        return Promise.resolve(
          JSON.stringify({
            version: 1,
            dependencies: {
              'https://github.com/org/repo': {
                version: 'latest',
                commit: 'old',
                integrity: 'sha256-pending',
              },
            },
          })
        );
      }
      if (p.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: x\n---\nbody');
      }
      if (p.includes('entry.prs')) return Promise.resolve(currentEntry);
      return Promise.reject(new Error(`unexpected read: ${p}`));
    });
    mockWriteFile.mockImplementation(async (filePath: string, fileContent: string) => {
      if (filePath.endsWith('promptscript.lock')) {
        throw new Error('lockfile write failed');
      }
      currentEntry = `${fileContent}// concurrent edit\n`;
      return undefined;
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(currentEntry).toContain('// concurrent edit');
    expect(
      mockWriteFile.mock.calls.filter((call) => String(call[0]).endsWith('promptscript.lock'))
    ).toHaveLength(1);
    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('Cannot roll back'));
  });

  it('reports rollback conflicts when both project files change concurrently', async () => {
    let currentEntry = SAMPLE_PRS_FOR_VALIDATION;
    let currentLockfile: string | undefined;
    let pendingEntry = '';
    let pendingLockfile = '';

    arrangeValidation({ skillContent: '---\nname: x\n---\nbody' });
    mockExistsSync.mockImplementation((filePath: string) => {
      if (filePath === 'promptscript.lock') return currentLockfile !== undefined;
      if (filePath.includes('prs-skill-validate-xyz')) return !filePath.endsWith('.prs');
      return filePath.includes('entry.prs');
    });
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath === 'promptscript.lock') return Promise.resolve(currentLockfile);
      if (filePath.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: x\n---\nbody');
      }
      if (filePath.includes('entry.prs')) return Promise.resolve(currentEntry);
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });
    mockWriteFile.mockImplementation(async (filePath: string, fileContent: string) => {
      if (filePath.endsWith('entry.prs')) pendingEntry = fileContent;
      if (filePath.endsWith('promptscript.lock')) pendingLockfile = fileContent;
    });
    mockRename.mockImplementation(async (_temporaryFile: string, filePath: string) => {
      if (filePath === 'entry.prs') currentEntry = pendingEntry;
      if (filePath === 'promptscript.lock') currentLockfile = pendingLockfile;
    });
    mockSucceed.mockImplementationOnce(() => {
      currentEntry = `${currentEntry}// concurrent entry\n`;
      currentLockfile = `${currentLockfile}# concurrent lock\n`;
      throw new Error('post-write failure');
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('failed to roll back project files')
    );
    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('Cannot roll back'));
    expect(process.exitCode).toBe(1);
  });

  it('rolls back an existing lockfile when its write fails', async () => {
    const originalEntry = SAMPLE_PRS_FOR_VALIDATION;
    const originalLockfile = JSON.stringify({
      version: 1,
      dependencies: {
        'https://github.com/org/repo': {
          version: 'latest',
          commit: 'old',
          integrity: 'sha256-pending',
        },
      },
    });
    let currentEntry = originalEntry;
    const currentLockfile = originalLockfile;
    arrangeValidation({
      skillContent: '---\nname: x\n---\nbody',
      lockExists: true,
      lockContent: originalLockfile,
      prsContent: originalEntry,
    });
    mockReadFile.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return Promise.resolve(currentLockfile);
      if (p.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: x\n---\nbody');
      }
      if (p.includes('entry.prs')) return Promise.resolve(currentEntry);
      return Promise.reject(new Error(`unexpected read: ${p}`));
    });
    mockWriteFile.mockImplementation(async (filePath: string, fileContent: string) => {
      if (filePath.endsWith('promptscript.lock')) {
        throw new Error('lock write failed');
      }
      currentEntry = fileContent;
      return undefined;
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', {
      file: 'entry.prs',
    });

    expect(currentEntry).toBe(originalEntry);
    expect(currentLockfile).toBe(originalLockfile);
    expect(
      mockWriteFile.mock.calls.filter((call) => String(call[0]).endsWith('promptscript.lock'))
    ).toHaveLength(1);
    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(process.exitCode).toBe(1);
  });

  it('does not overwrite an existing lockfile changed before its write', async () => {
    const originalLockfile = JSON.stringify({
      version: 1,
      dependencies: {
        'https://github.com/org/repo': {
          version: 'latest',
          commit: 'old',
          integrity: 'sha256-pending',
        },
      },
    });
    const concurrentLockfile = '{"version":1,"dependencies":{"other":"process"}}';
    let lockReadCount = 0;
    let currentEntry = SAMPLE_PRS_FOR_VALIDATION;
    arrangeValidation({
      skillContent: '---\nname: x\n---\nbody',
      lockExists: true,
      lockContent: originalLockfile,
    });
    mockReadFile.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') {
        lockReadCount += 1;
        return Promise.resolve(lockReadCount === 1 ? originalLockfile : concurrentLockfile);
      }
      if (p.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: x\n---\nbody');
      }
      if (p.includes('entry.prs')) return Promise.resolve(currentEntry);
      return Promise.reject(new Error(`unexpected read: ${p}`));
    });
    mockWriteFile.mockImplementation(async (filePath: string, fileContent: string) => {
      if (filePath.includes('entry.prs')) {
        currentEntry = fileContent;
      }
      return undefined;
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(lockReadCount).toBe(2);
    const entryWrites = mockWriteFile.mock.calls.filter((call) =>
      String(call[0]).includes('entry.prs')
    );
    expect(entryWrites).toHaveLength(2);
    expect(entryWrites[1]?.[1]).toBe(SAMPLE_PRS_FOR_VALIDATION);
    expect(currentEntry).toBe(SAMPLE_PRS_FOR_VALIDATION);
    expect(
      mockWriteFile.mock.calls.filter((call) => String(call[0]).endsWith('promptscript.lock'))
    ).toHaveLength(0);
    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('Cannot update promptscript.lock')
    );
  });
  it('validates root markdown files under the repository folder name', async () => {
    arrangeValidation({ skillContent: '---\nname: repo\n---\nbody' });

    await skillsAddCommand('github.com/org/repo/rules.md', { file: 'entry.prs' });

    expect(mockValidateSkillFrontmatter).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        filePath: expect.stringMatching(/repo\/rules\.md$/),
      })
    );
  });

  it('validates a versioned skill directory at its resolved tag', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody' });
    mockResolveRemoteDependency.mockResolvedValueOnce({
      version: 'v1.2.3',
      commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      integrity: 'sha256-pending',
    });

    await skillsAddCommand('github.com/org/repo/skills/foo@^1.2.0', {
      file: 'entry.prs',
    });

    expect(mockCloneAtTag).toHaveBeenCalledWith(
      'https://github.com/org/repo',
      'v1.2.3',
      '/tmp/prs-skill-validate-xyz',
      undefined,
      'skills/foo'
    );
    expect(mockCheckoutCommit).toHaveBeenCalledWith(
      '/tmp/prs-skill-validate-xyz',
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    );
    expect(mockReadFile).toHaveBeenCalledWith(
      expect.stringContaining('skills/foo/SKILL.md'),
      'utf-8'
    );
  });

  it('reads a path segment which starts with @ as a folder, not as a version', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody' });

    await skillsAddCommand('github.com/org/repo/skills/@scope/foo', { file: 'entry.prs' });

    expect(mockReadFile).toHaveBeenCalledWith(
      expect.stringContaining('skills/@scope/foo/SKILL.md'),
      'utf-8'
    );
  });

  it('rejects a directory path shadowed by PromptScript source', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody' });
    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return false;
      if (p.includes('entry.prs')) return true;
      return p.endsWith('skills/foo.prs');
    });

    await skillsAddCommand('github.com/org/repo/skills/foo', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith('SKILL.md failed validation');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('does not advance a shared repo pin when a sibling fails validation', async () => {
    arrangeValidation({
      skillContent: '---\nname: skill\n---\nbody',
      lockExists: true,
      lockContent: JSON.stringify({
        version: 1,
        dependencies: {
          'github.com/org/repo/skills/foo': {
            version: 'v1.0.0',
            commit: 'old',
            integrity: 'sha256-old',
            source: 'md',
          },
          'https://github.com/org/repo': {
            version: 'v1.0.0',
            commit: 'old',
            integrity: 'sha256-pending',
            skills: ['github.com/org/repo/skills/foo'],
          },
        },
      }),
    });
    mockValidateSkillFrontmatter.mockReturnValueOnce({
      valid: false,
      issues: [{ severity: 'error', code: 'SK001', message: 'broken sibling' }],
    });

    await skillsAddCommand('github.com/org/repo/skills/bar@v1.0.0', {
      file: 'entry.prs',
    });

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockFail).toHaveBeenCalledWith('SKILL.md failed validation');
    expect(process.exitCode).toBe(1);
  });

  it('updates sibling skill pins when adding to a shared repository', async () => {
    const sibling = 'github.com/org/repo/skills/foo';
    const childIntegrity = `sha256-${'c'.repeat(64)}`;
    mockHashContent.mockReturnValue(childIntegrity);
    arrangeValidation({
      skillContent: '---\nname: skill\n---\nbody',
      lockExists: true,
      lockContent: JSON.stringify({
        version: 1,
        dependencies: {
          [sibling]: {
            version: 'v1.0.0',
            commit: 'old',
            integrity: 'sha256-old',
            source: 'md',
          },
          'https://github.com/org/repo': {
            version: 'v1.0.0',
            commit: 'old',
            integrity: 'sha256-pending',
            source: 'md',
            skills: [sibling],
          },
        },
      }),
    });

    await skillsAddCommand('github.com/org/repo/skills/bar@v1.0.0', {
      file: 'entry.prs',
    });

    const lockWriteCall = mockWriteFile.mock.calls.find((call) =>
      String(call[0]).endsWith('promptscript.lock')
    )!;
    const lock = JSON.parse(lockWriteCall[1] as string) as {
      dependencies: Record<string, LockfileDependency>;
    };
    expect(lock.dependencies[sibling]?.integrity).toBe(childIntegrity);
    expect(lock.dependencies['https://github.com/org/repo']?.skills).toEqual([
      sibling,
      'github.com/org/repo/skills/bar@v1.0.0',
    ]);
    expect(lock.dependencies['https://github.com/org/repo']?.integrity).toBe(
      'sha256-6413a8be8bfdcaff0655c050259633d4c5ad2de4dd12fb70122095d8814b527d'
    );
  });

  it('clones the default branch before checking out a commit selector', async () => {
    arrangeValidation({ skillContent: '---\nname: foo\n---\nbody' });
    const commit = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    mockResolveRemoteDependency.mockResolvedValueOnce({
      version: commit,
      commit,
      integrity: 'sha256-pending',
    });

    await skillsAddCommand(`github.com/org/repo/skills/foo@${commit}`, {
      file: 'entry.prs',
    });

    expect(mockCloneAtTag).toHaveBeenCalledWith(
      'https://github.com/org/repo',
      undefined,
      '/tmp/prs-skill-validate-xyz',
      undefined,
      'skills/foo'
    );
    expect(mockCheckoutCommit).toHaveBeenCalledWith('/tmp/prs-skill-validate-xyz', commit);
  });

  it('aborts on validation errors and prints them', async () => {
    arrangeValidation({ skillContent: '---\nbad\n---' });
    mockValidateSkillFrontmatter.mockReturnValue({
      valid: false,
      issues: [{ severity: 'error', code: 'SK001', message: 'name is required' }],
    });
    mockFormatSkillValidationIssues.mockReturnValue('✗ SK001: name is required');

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith('SKILL.md failed validation');
    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('SK001'));
    expect(process.exitCode).toBe(1);
    // No write to entry.prs nor lockfile.
    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    expect(writeCalls.find((c) => String(c[0]).endsWith('promptscript.lock'))).toBeUndefined();
  });

  it('surfaces warnings non-strict but still installs', async () => {
    arrangeValidation({ skillContent: '---\nname: x\n---' });
    mockValidateSkillFrontmatter.mockReturnValue({
      valid: true,
      issues: [{ severity: 'warning', code: 'SK050', message: 'description short' }],
    });
    mockFormatSkillValidationIssues.mockReturnValue('⚠ SK050: description short');

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockWarn).toHaveBeenCalledWith('SKILL.md has validation warnings');
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(process.exitCode).not.toBe(1);
  });

  it('completes after warning on an existing skill in the same repository', async () => {
    const sibling = 'github.com/org/repo/skills/existing/SKILL.md';
    arrangeValidation({
      skillContent: '---\nname: x\n---',
      lockExists: true,
      lockContent: JSON.stringify({
        version: 1,
        dependencies: {
          [sibling]: {
            version: 'latest',
            commit: 'old',
            integrity: 'sha256-old',
            source: 'md',
          },
          'https://github.com/org/repo': {
            version: 'latest',
            commit: 'old',
            integrity: 'sha256-pending',
            source: 'md',
            skills: [sibling],
          },
        },
      }),
    });
    mockValidateSkillFrontmatter
      .mockReturnValueOnce({
        valid: true,
        issues: [{ severity: 'warning', code: 'SK050', message: 'description short' }],
      })
      .mockReturnValueOnce({ valid: true, issues: [] });

    await skillsAddCommand('github.com/org/repo/skills/new/SKILL.md', { file: 'entry.prs' });

    expect(mockWarn).toHaveBeenCalledWith(`${sibling}: SKILL.md has validation warnings`);
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(process.exitCode).not.toBe(1);
  });

  it('treats warnings as errors when --strict is set', async () => {
    arrangeValidation({ skillContent: '---\nname: x\n---' });
    mockValidateSkillFrontmatter.mockReturnValue({
      valid: true,
      issues: [{ severity: 'warning', code: 'SK050', message: 'description short' }],
    });
    mockFormatSkillValidationIssues.mockReturnValue('⚠ SK050: description short');

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', {
      file: 'entry.prs',
      strict: true,
    });

    expect(mockFail).toHaveBeenCalledWith('SKILL.md failed validation');
    expect(process.exitCode).toBe(1);
  });

  it('rolls back both files when the lockfile write fails', async () => {
    const originalEntry = SAMPLE_PRS_FOR_VALIDATION;
    const originalLockfile = JSON.stringify({
      version: 1,
      dependencies: {
        'https://github.com/org/repo': {
          version: 'latest',
          commit: 'old',
          integrity: 'sha256-pending',
        },
      },
    });
    arrangeValidation({
      skillContent: '---\nname: x\n---\nbody',
      lockExists: true,
      lockContent: originalLockfile,
      prsContent: originalEntry,
    });
    let currentEntry = originalEntry;
    mockReadFile.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return Promise.resolve(originalLockfile);
      if (p.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: x\n---\nbody');
      }
      if (p.includes('entry.prs')) return Promise.resolve(currentEntry);
      return Promise.reject(new Error(`unexpected read: ${p}`));
    });
    mockWriteFile.mockImplementation(async (filePath: string, fileContent: string) => {
      if (filePath.endsWith('promptscript.lock')) {
        throw new Error('lock write failed');
      }
      currentEntry = fileContent;
      return undefined;
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', {
      file: 'entry.prs',
    });

    const entryWrites = mockWriteFile.mock.calls.filter((call) =>
      String(call[0]).includes('entry.prs')
    );
    const lockWrites = mockWriteFile.mock.calls.filter((call) =>
      String(call[0]).endsWith('promptscript.lock')
    );
    expect(entryWrites).toHaveLength(2);
    expect(entryWrites[0]?.[1]).not.toBe(originalEntry);
    expect(entryWrites[1]?.[1]).toBe(originalEntry);
    expect(currentEntry).toBe(originalEntry);
    expect(lockWrites).toHaveLength(1);
    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(process.exitCode).toBe(1);
  });

  it('cleans up the temporary entry file when its write fails', async () => {
    arrangeValidation({
      skillContent: '---\nname: x\n---\nbody',
      prsContent: SAMPLE_PRS_FOR_VALIDATION,
    });
    mockMkdtemp.mockReset();
    mockMkdtemp
      .mockResolvedValueOnce('/tmp/prs-skill-validate-xyz')
      .mockResolvedValueOnce('/tmp/prs-atomic-entry');
    mockWriteFile.mockImplementation(async (filePath: string) => {
      if (filePath.endsWith('entry.prs')) {
        throw new Error('entry temp write failed');
      }
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', {
      file: 'entry.prs',
    });

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(mockRename).not.toHaveBeenCalled();
    expect(mockRm).toHaveBeenCalledWith(
      '/tmp/prs-atomic-entry',
      expect.objectContaining({ recursive: true, force: true })
    );
    expect(mockConsoleError).toHaveBeenCalledWith('entry temp write failed');
    expect(process.exitCode).toBe(1);
  });

  it('cleans up the temporary lockfile when its write fails', async () => {
    const originalEntry = SAMPLE_PRS_FOR_VALIDATION;
    const originalLockfile = JSON.stringify({
      version: 1,
      dependencies: {
        'https://github.com/org/repo': {
          version: 'latest',
          commit: 'old',
          integrity: 'sha256-pending',
        },
      },
    });
    arrangeValidation({
      skillContent: '---\nname: x\n---\nbody',
      lockExists: true,
      lockContent: originalLockfile,
      prsContent: originalEntry,
    });
    mockMkdtemp.mockReset();
    mockMkdtemp
      .mockResolvedValueOnce('/tmp/prs-skill-validate-xyz')
      .mockResolvedValueOnce('/tmp/prs-atomic-entry')
      .mockResolvedValueOnce('/tmp/prs-atomic-lock')
      .mockResolvedValueOnce('/tmp/prs-atomic-rollback');
    let currentEntry = originalEntry;
    mockReadFile.mockImplementation((filePath: string) => {
      if (filePath === 'promptscript.lock') return Promise.resolve(originalLockfile);
      if (filePath.includes('prs-skill-validate-xyz')) {
        return Promise.resolve('---\nname: x\n---\nbody');
      }
      if (filePath.includes('entry.prs')) return Promise.resolve(currentEntry);
      return Promise.reject(new Error(`unexpected read: ${filePath}`));
    });
    mockWriteFile.mockImplementation(async (filePath: string, fileContent: string) => {
      if (filePath.endsWith('promptscript.lock')) {
        throw new Error('lockfile temp write failed');
      }
      if (filePath.endsWith('entry.prs')) {
        currentEntry = fileContent;
      }
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', {
      file: 'entry.prs',
    });

    expect(currentEntry).toBe(originalEntry);
    expect(mockRename).toHaveBeenCalledTimes(2);
    expect(mockRename).not.toHaveBeenCalledWith(
      '/tmp/prs-atomic-lock/promptscript.lock',
      'promptscript.lock'
    );
    expect(mockRm).toHaveBeenCalledWith(
      '/tmp/prs-atomic-lock',
      expect.objectContaining({ recursive: true, force: true })
    );
    expect(mockConsoleError).toHaveBeenCalledWith('lockfile temp write failed');
    expect(process.exitCode).toBe(1);
  });

  it('errors out when the SKILL.md file is missing from the clone', async () => {
    mockMkdtemp.mockReset();
    mockMkdtemp.mockResolvedValue('/tmp/prs-skill-validate-xyz');
    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return false;
      if (p.includes('prs-skill-validate-xyz')) return false; // file NOT in clone
      if (p.includes('entry.prs')) return true;
      return false;
    });
    mockReadFile.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return Promise.resolve(SAMPLE_PRS_FOR_VALIDATION);
      return Promise.reject(new Error('bad'));
    });
    mockFormatSkillValidationIssues.mockReturnValue('✗ SK000: File does not exist');

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith('SKILL.md failed validation');
    expect(process.exitCode).toBe(1);
  });

  it('does not write when the validation clone fails', async () => {
    mockMkdtemp.mockReset();
    mockMkdtemp.mockResolvedValue('/tmp/prs-skill-validate-xyz');
    mockCloneAtTag.mockRejectedValueOnce(new Error('git unreachable'));
    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return false;
      if (p.includes('entry.prs')) return true;
      return false;
    });
    mockReadFile.mockImplementation((p: string) => {
      if (p.includes('entry.prs')) return Promise.resolve(SAMPLE_PRS_FOR_VALIDATION);
      return Promise.reject(new Error('bad'));
    });

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('Could not fetch SKILL.md')
    );
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it.each(['github.com/org/..', 'github.com/org/repo/../other', 'github.com/org/repo/%2e%2e'])(
    'does not clone %s',
    async (source) => {
      await skillsAddCommand(source, { file: 'entry.prs', skipValidation: true });

      expect(mockCloneAtTag).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
    }
  );

  it('reads only files of the cloned repository', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return false;
      if (p.includes('entry.prs')) return true;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS_FOR_VALIDATION);
    mockIsRealPathInside.mockResolvedValueOnce(false);

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', {
      file: 'entry.prs',
      skipValidation: true,
    });

    expect(mockReadFile.mock.calls.filter(([path]) => String(path).endsWith('SKILL.md'))).toEqual(
      []
    );
    expect(mockValidateSkillFrontmatter).not.toHaveBeenCalled();
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('still fetches and hashes when --skip-validation is set', async () => {
    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return false;
      if (p.includes('entry.prs')) return true;
      return false;
    });
    mockReadFile.mockResolvedValue(SAMPLE_PRS_FOR_VALIDATION);

    await skillsAddCommand('github.com/org/repo/skills/foo/SKILL.md', {
      file: 'entry.prs',
      skipValidation: true,
    });

    expect(mockMkdtemp).toHaveBeenCalled();
    expect(mockCreateGitRegistry).toHaveBeenCalled();
    expect(mockValidateSkillFrontmatter).not.toHaveBeenCalled();
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('rejects imports that omit the skill path', async () => {
    await skillsAddCommand('git@github.com:org/repo.git', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith(expect.stringContaining('Include the path'));
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('passes existing skill folder names to the validator for collision detection', async () => {
    arrangeValidation({
      skillContent: '---\nname: foo\n---',
      lockExists: true,
      lockContent: JSON.stringify({
        version: 1,
        dependencies: {
          'github.com/a/b/skills/foo/SKILL.md': {
            version: 'v1',
            commit: 'a',
            integrity: 'sha256-x',
            source: 'md',
          },
          'github.com/c/d': {
            version: 'v1',
            commit: 'b',
            integrity: 'sha256-y',
          },
        },
      }),
    });

    await skillsAddCommand('github.com/org/repo/skills/bar/SKILL.md', { file: 'entry.prs' });

    expect(mockValidateSkillFrontmatter).toHaveBeenCalledTimes(1);
    const call = mockValidateSkillFrontmatter.mock.calls[0] as unknown as [
      string,
      { existingNames: Set<string> },
    ];
    expect(Array.from(call[1].existingNames)).toEqual(['foo']);
  });
});

describe('skillsUpdateCommand frontmatter re-validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      input: { entry: 'project.prs' },
    });
    mockValidateRemoteAccess.mockResolvedValue({
      accessible: true,
      headCommit: 'newcommit1234567890123456789012345678901234567890'.slice(0, 40),
    });
    mockValidateSkillFrontmatter.mockReturnValue({ valid: true, issues: [] });
    mockFormatSkillValidationIssues.mockReturnValue('');
    mockHashContent.mockReturnValue('sha256-newhash');
    mockCloneAtTag.mockResolvedValue(undefined);
    mockCheckoutCommit.mockResolvedValue(undefined);
    mockCreateGitRegistry.mockImplementation(() => ({
      cloneAtTag: mockCloneAtTag,
      checkoutCommit: mockCheckoutCommit,
    }));
    mockRm.mockResolvedValue(undefined);
  });

  const lockEntry = {
    version: 'v1.0.0',
    commit: 'old',
    integrity: 'sha256-old',
    source: 'md' as const,
  };

  function arrangeLock(): void {
    mockMkdtemp.mockReset();
    mockMkdtemp.mockResolvedValue('/tmp/prs-skill-validate-xyz');
    mockExistsSync.mockImplementation((p: string) => {
      if (typeof p !== 'string') return false;
      if (p === 'promptscript.lock') return true;
      if (p.includes('prs-skill-validate-xyz')) return !p.endsWith('.prs');
      return false;
    });
    mockReadFile.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') {
        return Promise.resolve(
          JSON.stringify({
            version: 1,
            dependencies: { 'github.com/org/repo/skills/foo/SKILL.md': lockEntry },
          })
        );
      }
      if (p.includes('prs-skill-validate-xyz')) return Promise.resolve('---\nname: foo\n---');
      return Promise.reject(new Error('bad'));
    });
  }

  it('refreshes the integrity hash when re-validation succeeds', async () => {
    arrangeLock();

    await skillsUpdateCommand(undefined, {});

    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    const lockWriteCall = writeCalls.find((c) => String(c[0]).endsWith('promptscript.lock'));
    const lock = JSON.parse(lockWriteCall![1] as string) as {
      dependencies: Record<string, { integrity: string }>;
    };
    expect(lock.dependencies['github.com/org/repo/skills/foo/SKILL.md']!.integrity).toBe(
      'sha256-newhash'
    );
  });

  it('refreshes shared-repository aggregate integrity during update', async () => {
    const firstChild = 'github.com/org/repo/skills/foo/SKILL.md';
    const secondChild = 'github.com/org/repo/skills/bar/SKILL.md';
    const owner = 'https://github.com/org/repo';
    const childIntegrity = `sha256-${'d'.repeat(64)}`;
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        [firstChild]: { ...lockEntry, integrity: childIntegrity },
        [secondChild]: { ...lockEntry, integrity: childIntegrity },
        [owner]: {
          version: 'v1.0.0',
          commit: 'old',
          integrity: 'sha256-pending',
          source: 'md',
          skills: [firstChild, secondChild],
        },
      },
    });
    mockHashContent.mockReturnValue(childIntegrity);
    mockMkdtemp.mockResolvedValue('/tmp/prs-skill-validate-xyz');
    mockExistsSync.mockImplementation(
      (p: string) => p === 'promptscript.lock' || p.includes('prs-skill-validate-xyz')
    );
    mockReadFile.mockImplementation((p: string) =>
      p === 'promptscript.lock'
        ? Promise.resolve(lockContent)
        : Promise.resolve('---\nname: skill\n---')
    );

    await skillsUpdateCommand(undefined, {});

    const lockWriteCall = mockWriteFile.mock.calls.find((call) => call[0] === 'promptscript.lock')!;
    const lock = JSON.parse(lockWriteCall[1] as string) as {
      dependencies: Record<string, LockfileDependency>;
    };
    expect(lock.dependencies[owner]!.integrity).toBe(
      'sha256-f81292a6746918d3050119e8fc4bfc14cf5ceea0c834a6e735eb09d70e9d56ae'
    );
  });

  it('skips an entry when re-validation reports errors', async () => {
    arrangeLock();
    mockValidateSkillFrontmatter.mockReturnValue({
      valid: false,
      issues: [{ severity: 'error', code: 'SK001', message: 'broken' }],
    });
    mockFormatSkillValidationIssues.mockReturnValue('✗ SK001: broken');

    await skillsUpdateCommand(undefined, {});

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockConsoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('SKILL.md failed validation after update')
    );
  });

  it('reports parser diagnostics with the remote skill path', async () => {
    arrangeLock();
    mockValidateSkillFrontmatter.mockReturnValue({
      valid: false,
      issues: [
        {
          severity: 'error',
          code: 'SK000',
          message: 'invalid metadata',
          location: {
            file: '/tmp/prs-skill-validate-xyz/skills/foo/SKILL.md',
            line: 5,
            column: 12,
          },
        },
      ],
    });
    mockFormatSkillValidationIssues.mockReturnValue('✗ SK000: invalid metadata');

    await skillsUpdateCommand(undefined, {});

    expect(mockFormatSkillValidationIssues).toHaveBeenCalledWith([
      expect.objectContaining({
        location: {
          file: 'github.com/org/repo/skills/foo/SKILL.md',
          line: 5,
          column: 12,
        },
      }),
    ]);
  });

  it('rewrites tmp clone paths in issue messages to remote paths', async () => {
    arrangeLock();
    mockValidateSkillFrontmatter.mockReturnValue({
      valid: false,
      issues: [
        {
          severity: 'error',
          code: 'SK051',
          field: 'references',
          message:
            'Reference "refs/x.md" listed in frontmatter does not exist (looked for /tmp/prs-skill-validate-xyz/skills/foo/refs/x.md).',
        },
      ],
    });
    mockFormatSkillValidationIssues.mockReturnValue('✗ SK051');

    await skillsUpdateCommand(undefined, {});

    expect(mockFormatSkillValidationIssues).toHaveBeenCalledWith([
      expect.objectContaining({
        message: expect.stringContaining('(looked for github.com/org/repo/skills/foo/refs/x.md).'),
      }),
    ]);
    expect(mockFormatSkillValidationIssues).toHaveBeenCalledWith([
      expect.objectContaining({
        message: expect.not.stringContaining('prs-skill-validate'),
      }),
    ]);
  });

  it('rewrites a Windows tmp clone path written with forward slashes', async () => {
    arrangeLock();
    mockMkdtemp.mockResolvedValue('C:\\Temp\\prs-skill-validate-xyz');
    mockValidateSkillFrontmatter.mockReturnValue({
      valid: false,
      issues: [
        {
          severity: 'error',
          code: 'SK051',
          field: 'references',
          message:
            'Reference "refs/x.md" listed in frontmatter does not exist (looked for C:/Temp/prs-skill-validate-xyz/skills/foo/refs/x.md).',
        },
      ],
    });
    mockFormatSkillValidationIssues.mockReturnValue('✗ SK051');

    await skillsUpdateCommand(undefined, {});

    expect(mockFormatSkillValidationIssues).toHaveBeenCalledWith([
      expect.objectContaining({
        message: expect.stringContaining('(looked for github.com/org/repo/skills/foo/refs/x.md).'),
      }),
    ]);
  });

  it('updates shared-repository skills atomically', async () => {
    const lockContent = JSON.stringify({
      version: 1,
      dependencies: {
        'github.com/org/repo/skills/foo': {
          ...lockEntry,
          integrity: 'sha256-foo',
        },
        'github.com/org/repo/skills/bar': {
          ...lockEntry,
          integrity: 'sha256-bar',
        },
        'https://github.com/org/repo': {
          version: 'v1.0.0',
          commit: 'old',
          integrity: 'sha256-pending',
          skills: ['github.com/org/repo/skills/foo', 'github.com/org/repo/skills/bar'],
        },
      },
    });
    mockMkdtemp.mockResolvedValue('/tmp/prs-skill-validate-xyz');
    mockExistsSync.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return true;
      return p.includes('prs-skill-validate-xyz') && !p.endsWith('.prs');
    });
    mockReadFile.mockImplementation((p: string) => {
      if (p === 'promptscript.lock') return Promise.resolve(lockContent);
      return Promise.resolve('---\nname: skill\n---');
    });
    mockValidateSkillFrontmatter
      .mockReturnValueOnce({ valid: true, issues: [] })
      .mockReturnValueOnce({
        valid: false,
        issues: [{ severity: 'error', code: 'SK001', message: 'broken sibling' }],
      });

    await skillsUpdateCommand('skills/foo', {});

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockConsoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('github.com/org/repo/skills/bar')
    );
    expect(process.exitCode).toBe(1);
  });

  it('treats warnings as failures under --strict in update', async () => {
    arrangeLock();
    mockValidateSkillFrontmatter.mockReturnValue({
      valid: true,
      issues: [{ severity: 'warning', code: 'SK050', message: 'soft' }],
    });
    mockFormatSkillValidationIssues.mockReturnValue('⚠ SK050: soft');

    await skillsUpdateCommand(undefined, { strict: true });

    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('surfaces warnings under update without --strict and still writes', async () => {
    arrangeLock();
    mockValidateSkillFrontmatter.mockReturnValue({
      valid: true,
      issues: [{ severity: 'warning', code: 'SK050', message: 'soft' }],
    });
    mockFormatSkillValidationIssues.mockReturnValue('⚠ SK050: soft');

    await skillsUpdateCommand(undefined, {});

    expect(mockConsoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('github.com/org/repo/skills/foo/SKILL.md: validation warnings')
    );
    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    expect(writeCalls.find((c) => String(c[0]).endsWith('promptscript.lock'))).toBeDefined();
  });

  it('skips an update when the validation clone fails', async () => {
    arrangeLock();
    mockCloneAtTag.mockRejectedValueOnce(new Error('git boom'));

    await skillsUpdateCommand(undefined, {});

    expect(mockConsoleWarn).toHaveBeenCalledWith(expect.stringContaining('git boom'));
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('fetches without frontmatter validation when --skip-validation is set', async () => {
    arrangeLock();

    await skillsUpdateCommand(undefined, { skipValidation: true });

    expect(mockMkdtemp).toHaveBeenCalled();
    expect(mockCreateGitRegistry).toHaveBeenCalled();
    expect(mockValidateSkillFrontmatter).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Local skill sources
// ---------------------------------------------------------------------------

const SKILL_MD =
  '---\nname: my-skill\ndescription: Test skill used when coverage needs one\n---\n\nBody.';

/**
 * Arrange fs mocks for a local skill directory plus an entry file.
 * `skillDir` and `entryFile` must be absolute paths.
 */
function arrangeLocalSkillSource(
  skillDir: string,
  entryFile: string,
  entryContent: string = SAMPLE_PRS
): void {
  const skillMd = join(skillDir, 'SKILL.md');
  mockExistsSync.mockImplementation((p: string) => {
    if (p === skillDir || p === skillMd || p === entryFile || p === dirname(entryFile)) {
      return true;
    }
    return false;
  });
  mockLstat.mockImplementation((p: string) => {
    if (p === skillDir) {
      return Promise.resolve({
        isSymbolicLink: () => false,
        isFile: () => false,
        isDirectory: () => true,
      });
    }
    if (p === skillMd) {
      return Promise.resolve({
        isSymbolicLink: () => false,
        isFile: () => true,
        isDirectory: () => false,
      });
    }
    return Promise.reject(Object.assign(new Error('not found'), { code: 'ENOENT' }));
  });
  mockReadFile.mockImplementation((p: string) => {
    if (p === skillMd) return Promise.resolve(SKILL_MD);
    if (p === entryFile) return Promise.resolve(entryContent);
    return Promise.reject(Object.assign(new Error('not found'), { code: 'ENOENT' }));
  });
  mockReaddir.mockImplementation((_p: unknown, opts?: { withFileTypes?: boolean }) =>
    Promise.resolve(opts?.withFileTypes ? [] : ['project.prs'])
  );
}

function findPrsWrite(fileName: string): string | undefined {
  const writeCalls = mockWriteFile.mock.calls as unknown[][];
  const prsWriteCall = writeCalls.find(
    (call) => typeof call[0] === 'string' && (call[0] as string).endsWith(fileName)
  );
  return prsWriteCall ? (prsWriteCall[1] as string) : undefined;
}

/** Make the mocked validator report a single soft warning. */
function arrangeValidationWarnings(): void {
  mockValidateSkillFrontmatter.mockReturnValue({
    valid: true,
    issues: [{ severity: 'warning', code: 'SK050', message: 'soft' }],
  });
}

/**
 * Arrange a `.promptscript/skills/` scan on top of arrangeLocalSkillSource:
 * the managed root exists and holds the given directories (plus optional
 * non-skill files).
 */
function arrangeManagedScan(
  skillDir: string,
  entryFile: string,
  installedDirs: readonly string[],
  installedFiles: readonly string[] = []
): void {
  const managedRoot = resolve('.promptscript/skills');
  const knownPaths = new Set(
    [...installedDirs, ...installedFiles].map((name) => join(managedRoot, name))
  );
  mockExistsSync.mockImplementation((p: string) => {
    if (p === skillDir || p === join(skillDir, 'SKILL.md') || p === entryFile) return true;
    if (p === managedRoot || p === resolve('.promptscript')) return true;
    return knownPaths.has(p);
  });
  mockReaddir.mockImplementation((_p: unknown, opts?: { withFileTypes?: boolean }) =>
    Promise.resolve(
      opts?.withFileTypes
        ? [
            ...installedDirs.map((name) => ({ name, isDirectory: () => true })),
            ...installedFiles.map((name) => ({ name, isDirectory: () => false })),
          ]
        : ['project.prs']
    )
  );
}

describe('expandHomePath', () => {
  it('expands bare ~ to the home directory', () => {
    expect(expandHomePath('~')).toBe('/home/testuser');
  });

  it('expands ~/ prefix', () => {
    expect(expandHomePath('~/Downloads/skills/my-skill')).toBe(
      '/home/testuser/Downloads/skills/my-skill'
    );
  });

  it('leaves ~user and plain paths untouched', () => {
    expect(expandHomePath('~other/skills')).toBe('~other/skills');
    expect(expandHomePath('./vendor/my-skill')).toBe('./vendor/my-skill');
  });
});

describe('isLocalSkillSource', () => {
  it('treats explicit local prefixes as local', () => {
    expect(isLocalSkillSource('./vendor/my-skill')).toBe(true);
    expect(isLocalSkillSource('../sibling/my-skill')).toBe(true);
    expect(isLocalSkillSource('/tmp/artifact/skills/my-skill')).toBe(true);
    expect(isLocalSkillSource('~/Downloads/skills/my-skill')).toBe(true);
    expect(isLocalSkillSource('~')).toBe(true);
    expect(isLocalSkillSource('C:\\skills\\my-skill')).toBe(true);
    expect(isLocalSkillSource('C:/skills/my-skill')).toBe(true);
  });

  it('treats remote-shaped sources as remote regardless of disk state', () => {
    mockExistsSync.mockReturnValue(true);
    expect(isLocalSkillSource('github.com/owner/repo/SKILL.md')).toBe(false);
  });

  it('falls back to disk existence for bare relative paths', () => {
    mockExistsSync.mockReturnValue(true);
    expect(isLocalSkillSource('vendor/my-skill')).toBe(true);
    mockExistsSync.mockReturnValue(false);
    expect(isLocalSkillSource('vendor/my-skill')).toBe(false);
  });

  it('rejects ~user forms and empty input', () => {
    expect(isLocalSkillSource('~otheruser/skills')).toBe(false);
    expect(isLocalSkillSource('')).toBe(false);
    expect(isLocalSkillSource('   ')).toBe(false);
  });
});

describe('toUsePath', () => {
  it('prefixes nested paths with ./', () => {
    expect(toUsePath('/project/.promptscript', '/project/.promptscript/skills/my-skill')).toBe(
      './skills/my-skill'
    );
  });

  it('keeps ../ form for sibling directories', () => {
    expect(toUsePath('/project/.promptscript', '/project/vendor/my-skill')).toBe(
      '../vendor/my-skill'
    );
  });
});

describe('skillsAddCommand local sources', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    mockWriteFile.mockReset();
    mockWriteFile.mockResolvedValue(undefined);
    mockHomedir.mockReturnValue('/home/testuser');
  });

  it('references a local directory in place without touching the lockfile', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('entry.prs');
    arrangeLocalSkillSource(skillDir, entryFile);

    await skillsAddCommand('./vendor/my-skill', { file: 'entry.prs' });

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(findPrsWrite('entry.prs')).toContain('@use ./vendor/my-skill');
    expect(mockCp).not.toHaveBeenCalled();
    expect(mockMkdir).not.toHaveBeenCalled();
    const writeCalls = mockWriteFile.mock.calls as unknown[][];
    expect(
      writeCalls.find((call) => String(call[0]).endsWith('promptscript.lock'))
    ).toBeUndefined();
  });

  it('accepts a SKILL.md file and references its directory', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('entry.prs');
    arrangeLocalSkillSource(skillDir, entryFile);

    await skillsAddCommand('./vendor/my-skill/SKILL.md', { file: 'entry.prs' });

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    const written = findPrsWrite('entry.prs');
    expect(written).toContain('@use ./vendor/my-skill');
    expect(written).not.toContain('@use ./vendor/my-skill/SKILL.md');
  });

  it('adds a local skill whose @use line only appears in a text block', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    const entry = '@identity {\n  """\n@use ../vendor/my-skill\n  """\n}\n';
    arrangeLocalSkillSource(skillDir, entryFile, entry);

    await skillsAddCommand('./vendor/my-skill', {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it.each(['# note', '(x: "1")'])(
    'sees a local skill imported with %s as imported',
    async (suffix) => {
      const skillDir = resolve('vendor/my-skill');
      const entryFile = resolve('.promptscript/project.prs');
      arrangeLocalSkillSource(skillDir, entryFile, `@use ../vendor/my-skill ${suffix}\n`);

      await skillsAddCommand('./vendor/my-skill', {});

      expect(mockWarn).toHaveBeenCalledWith('Skill already imported: ../vendor/my-skill');
      expect(mockWriteFile).not.toHaveBeenCalled();
    }
  );

  it.each(['\n', '\r\n'])(
    'inserts after an import with parameters of several lines, with %j',
    async (eol) => {
      const skillDir = resolve('vendor/my-skill');
      const entryFile = resolve('.promptscript/project.prs');
      const old = ['@use ../skills/real(', '  x: "1"', ')'];
      arrangeLocalSkillSource(skillDir, entryFile, [...old, ''].join(eol));

      await skillsAddCommand('./vendor/my-skill', {});

      expect(findPrsWrite('project.prs')).toContain(
        [...old, ''].join(eol).trimEnd() +
          (eol === '\n' ? '\n' : '\r\n') +
          '@use ../vendor/my-skill'
      );
    }
  );

  it('inserts after an @inherit with parameters that follows an import', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    const header = '@use ../skills/new\n@inherit ./base(\n  x: "1"\n)\n';
    arrangeLocalSkillSource(skillDir, entryFile, header);

    await skillsAddCommand('./vendor/my-skill', {});

    expect(findPrsWrite('project.prs')).toContain(`${header}@use ../vendor/my-skill`);
  });

  it('inserts after an @inherit that starts on the line where an import ends', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    const header = '@use ../skills/new(\n  x: "1"\n) @inherit ./base(\n  y: "2"\n)\n';
    arrangeLocalSkillSource(skillDir, entryFile, header);

    await skillsAddCommand('./vendor/my-skill', {});

    expect(findPrsWrite('project.prs')).toContain(`${header}@use ../vendor/my-skill`);
  });

  const BLOCK = '  role: "x"\n}\n';
  const NEW = '@use ../vendor/my-skill';

  it.each([
    ['@use ./u0()', '@use ./u0()'],
    ['@inherit ./base', '@inherit ./base'],
    ['@use ./a @use ./b', '@use ./a @use ./b'],
    ['a list of several lines', '@use ./u0(\n  x: "1"\n)'],
  ])('puts the import before a block that opens after %s', async (_name, header) => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    arrangeLocalSkillSource(skillDir, entryFile, `${header} @identity {\n${BLOCK}`);

    await skillsAddCommand('./vendor/my-skill', {});

    expect(findPrsWrite('project.prs')).toBe(`${header}\n${NEW}\n@identity {\n${BLOCK}`);
  });

  it('leaves the imports that follow a block where they are', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    const rest = '@identity {\n  role: "x"\n}\n@use ./late';
    arrangeLocalSkillSource(skillDir, entryFile, `@use ./u0\n${rest}`);

    await skillsAddCommand('./vendor/my-skill', {});

    expect(findPrsWrite('project.prs')).toBe(`@use ./u0\n${NEW}\n${rest}`);
  });

  it('adds after an import that ends the file', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    arrangeLocalSkillSource(skillDir, entryFile, '@use ./u0');

    await skillsAddCommand('./vendor/my-skill', {});

    expect(findPrsWrite('project.prs')).toBe(`@use ./u0\n${NEW}`);
  });

  it('keeps the line ends and inline imports when it splits a line', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    const block = '  @use ./inline\r\n}\r\n';
    arrangeLocalSkillSource(skillDir, entryFile, `@use ./u0 @skills {\r\n${block}`);

    await skillsAddCommand('./vendor/my-skill', {});

    expect(findPrsWrite('project.prs')).toBe(`@use ./u0\r\n${NEW}\r\n@skills {\r\n${block}`);
  });

  it.each([
    ['blocks only', '@identity {\n}\n', `${NEW}\n@identity {\n}\n`],
    ['an import', '@use ./u0\n', `@use ./u0\n${NEW}\n`],
  ])('keeps a byte order mark first in a file with %s', async (_name, content, expected) => {
    await expect(addTo(`\uFEFF${content}`)).resolves.toBe(`\uFEFF${expected}`);
  });

  async function addTo(content: string): Promise<string | undefined> {
    const skillDir = resolve('vendor/my-skill');
    arrangeLocalSkillSource(skillDir, resolve('.promptscript/project.prs'), content);
    await skillsAddCommand('./vendor/my-skill', {});
    return findPrsWrite('project.prs');
  }

  const META = '@meta { id: "a" syntax: "1.6.0" }';

  it('adds no import inside a block after a string that ends with a backslash', async () => {
    const block = '@identity {\n  a: "\\\\"\n  b: "}"\n}\n';

    await expect(addTo(`${META} ${block}`)).resolves.toBe(`${META}\n${NEW}\n${block}`);
  });

  it.each(['@meta\t{', '@meta\n{'])('adds after a meta block that starts with %j', async (open) => {
    const meta = `${open} id: "a" syntax: "1.6.0" }`;

    await expect(addTo(`${meta}\n`)).resolves.toBe(`${meta}\n${NEW}\n`);
  });

  it('skips a string that ends with a backslash in a file that does not parse', async () => {
    const meta = '@meta\t{\n  a: "\\\\"\n}';

    await expect(addTo(`${meta}\n@identity {\n`)).resolves.toBe(`${meta}\n${NEW}\n@identity {\n`);
  });

  it('leaves a later import of a broken file where it is', async () => {
    const rest = '@identity {\n@use ./late\n';

    await expect(addTo(`@use ./u0\n${rest}`)).resolves.toBe(`@use ./u0\n${NEW}\n${rest}`);
  });

  it.each([
    [
      'before a block',
      `@use ./u0\r\n@identity {\r\n}\r\n`,
      `@use ./u0\r\n${NEW}\r\n@identity {\r\n}\r\n`,
    ],
    ['at the start', '@identity {\r\n}\r\n', `${NEW}\r\n@identity {\r\n}\r\n`],
    ['at the end', '@use ./a\r\n@use ./u0', `@use ./a\r\n@use ./u0\r\n${NEW}`],
    ['in a broken file', '@use ./u0\r\n@identity {\r\n', `@use ./u0\r\n${NEW}\r\n@identity {\r\n`],
  ])('keeps CRLF line ends when it adds %s', async (_name, content, expected) => {
    await expect(addTo(content)).resolves.toBe(expected);
  });

  it('uses a ../ path when the entry lives in .promptscript/', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    arrangeLocalSkillSource(skillDir, entryFile);

    await skillsAddCommand('./vendor/my-skill', {});

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(findPrsWrite('project.prs')).toContain('@use ../vendor/my-skill');
  });

  it('copies into .promptscript/skills with --copy', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    const managedDir = resolve('.promptscript/skills/my-skill');
    arrangeLocalSkillSource(skillDir, entryFile);

    await skillsAddCommand('./vendor/my-skill', { copy: true });

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(mockMkdir).toHaveBeenCalledWith(resolve('.promptscript/skills'), {
      recursive: true,
    });
    expect(mockCp).toHaveBeenCalledWith(skillDir, managedDir, {
      recursive: true,
      dereference: true,
      filter: expect.any(Function),
    });
    expect(findPrsWrite('project.prs')).toContain('@use ./skills/my-skill');
  });

  it('refuses --copy when the skill name already exists, unless --force', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    arrangeLocalSkillSource(skillDir, entryFile);
    arrangeManagedScan(skillDir, entryFile, ['my-skill']);

    await skillsAddCommand('./vendor/my-skill', { copy: true });

    expect(mockFail).toHaveBeenCalledWith('Skill "my-skill" already exists in this project');
    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('--force'));
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockCp).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);

    // --force replaces the existing copy: old directory moved aside, then
    // removed only after the entry write succeeded.
    await skillsAddCommand('./vendor/my-skill', { copy: true, force: true });

    const managedDir = resolve('.promptscript/skills/my-skill');
    const backupCall = mockRename.mock.calls.find(
      (call) => String(call[0]) === managedDir
    ) as unknown as [string, string] | undefined;
    expect(backupCall).toBeDefined();
    expect(backupCall![1]).toContain('my-skill.replaced-');
    expect(mockCp).toHaveBeenCalledWith(skillDir, managedDir, {
      recursive: true,
      dereference: true,
      filter: expect.any(Function),
    });
    expect(mockRm).toHaveBeenCalledWith(backupCall![1], { recursive: true, force: true });
    expect(mockRm).not.toHaveBeenCalledWith(managedDir, { recursive: true, force: true });
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('restores the replaced skill directory when the copy fails', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    const managedDir = resolve('.promptscript/skills/my-skill');
    arrangeLocalSkillSource(skillDir, entryFile);
    arrangeManagedScan(skillDir, entryFile, ['my-skill']);
    mockCp.mockRejectedValueOnce(new Error('cp boom'));

    await skillsAddCommand('./vendor/my-skill', { copy: true, force: true });

    // Partial destination removed, backup restored, entry untouched.
    expect(mockRm).toHaveBeenCalledWith(managedDir, { recursive: true, force: true });
    const backupCall = mockRename.mock.calls.find(
      (call) => String(call[0]) === managedDir
    ) as unknown as [string, string] | undefined;
    expect(backupCall).toBeDefined();
    expect(mockRename).toHaveBeenCalledWith(backupCall![1], managedDir);
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(process.exitCode).toBe(1);
  });

  it('refuses in-place references outside the project root and points at --copy', async () => {
    const skillDir = '/tmp/prs-outside-root/my-skill';
    const entryFile = resolve('entry.prs');
    arrangeLocalSkillSource(skillDir, entryFile);

    await skillsAddCommand('/tmp/prs-outside-root/my-skill', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith('Skill is outside the project root');
    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('--copy'));
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('expands ~ and references in place when home is inside the project', async () => {
    const home = resolve('home-user');
    mockHomedir.mockReturnValue(home);
    const skillDir = join(home, 'skills', 'my-skill');
    const entryFile = resolve('entry.prs');
    arrangeLocalSkillSource(skillDir, entryFile);

    await skillsAddCommand('~/skills/my-skill', { file: 'entry.prs' });

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(findPrsWrite('entry.prs')).toContain('@use ./home-user/skills/my-skill');
  });

  it('rejects version suffixes on local paths', async () => {
    await skillsAddCommand('./vendor/my-skill@1.0.0', {});

    expect(mockFail).toHaveBeenCalledWith('Versioned local paths are not supported');
    expect(process.exitCode).toBe(1);
  });

  it('fails when the directory has no SKILL.md', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('entry.prs');
    arrangeLocalSkillSource(skillDir, entryFile);
    mockExistsSync.mockImplementation((p: string) => {
      if (p === skillDir || p === entryFile || p === dirname(entryFile)) return true;
      return false;
    });

    await skillsAddCommand('./vendor/my-skill', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith('No SKILL.md found in: ./vendor/my-skill');
    expect(process.exitCode).toBe(1);
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('fails for non-markdown local files', async () => {
    const skillDir = resolve('vendor');
    const entryFile = resolve('entry.prs');
    arrangeLocalSkillSource(join(skillDir, 'my-skill'), entryFile);
    const filePath = resolve('vendor/skill.txt');
    mockExistsSync.mockImplementation((p: string) => p === filePath || p === entryFile);
    mockLstat.mockImplementation((p: string) => {
      if (p === filePath) {
        return Promise.resolve({
          isSymbolicLink: () => false,
          isFile: () => true,
          isDirectory: () => false,
        });
      }
      return Promise.reject(Object.assign(new Error('not found'), { code: 'ENOENT' }));
    });

    await skillsAddCommand('./vendor/skill.txt', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith('Not a SKILL.md: ./vendor/skill.txt');
    expect(process.exitCode).toBe(1);
  });

  it('rejects symlinked skill directories', async () => {
    mockExistsSync.mockReturnValue(true);
    mockLstat.mockImplementation(() =>
      Promise.resolve({
        isSymbolicLink: () => true,
        isFile: () => false,
        isDirectory: () => false,
      })
    );

    await skillsAddCommand('./vendor/my-skill', {});

    expect(mockFail).toHaveBeenCalledWith('Symbolic-linked skill directories are not supported');
    expect(process.exitCode).toBe(1);
  });

  it('dereferences a symlinked source with --copy', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    const managedDir = resolve('.promptscript/skills/my-skill');
    arrangeLocalSkillSource(skillDir, entryFile);
    // lstat reports the link itself; stat (which follows it) reports a directory.
    mockLstat.mockImplementation((p: string) => {
      if (p === skillDir) {
        return Promise.resolve({
          isSymbolicLink: () => true,
          isFile: () => false,
          isDirectory: () => false,
        });
      }
      return Promise.reject(Object.assign(new Error('not found'), { code: 'ENOENT' }));
    });
    mockStat.mockImplementation((p: string) => {
      if (p === skillDir) {
        return Promise.resolve({
          isSymbolicLink: () => false,
          isFile: () => false,
          isDirectory: () => true,
        });
      }
      return Promise.reject(Object.assign(new Error('not found'), { code: 'ENOENT' }));
    });

    await skillsAddCommand('./vendor/my-skill', { copy: true });

    expect(mockCp).toHaveBeenCalledWith(skillDir, managedDir, {
      recursive: true,
      dereference: true,
      filter: expect.any(Function),
    });
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(findPrsWrite('project.prs')).toContain('@use ./skills/my-skill');
  });

  it('validates frontmatter with the resolver validator before writing', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('entry.prs');
    arrangeLocalSkillSource(skillDir, entryFile);
    mockValidateSkillFrontmatter.mockReturnValue({
      valid: false,
      issues: [{ severity: 'error', code: 'SK002', message: 'name is required' }],
    });

    await skillsAddCommand('./vendor/my-skill', { file: 'entry.prs' });

    expect(mockValidateSkillFrontmatter).toHaveBeenCalledWith(
      SKILL_MD,
      expect.objectContaining({ filePath: join(skillDir, 'SKILL.md') })
    );
    expect(mockFail).toHaveBeenCalledWith('SKILL.md failed validation');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('treats validation warnings as errors under --strict', async () => {
    arrangeLocalSkillSource(resolve('vendor/my-skill'), resolve('entry.prs'));
    arrangeValidationWarnings();

    await skillsAddCommand('./vendor/my-skill', { file: 'entry.prs', strict: true });

    expect(mockFail).toHaveBeenCalledWith('SKILL.md failed validation');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('proceeds on warnings without --strict', async () => {
    arrangeLocalSkillSource(resolve('vendor/my-skill'), resolve('entry.prs'));
    arrangeValidationWarnings();

    await skillsAddCommand('./vendor/my-skill', { file: 'entry.prs' });

    expect(mockWarn).toHaveBeenCalledWith('SKILL.md has validation warnings');
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('skips validation entirely with --skip-validation', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('entry.prs');
    arrangeLocalSkillSource(skillDir, entryFile);

    await skillsAddCommand('./vendor/my-skill', { file: 'entry.prs', skipValidation: true });

    expect(mockValidateSkillFrontmatter).not.toHaveBeenCalled();
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
  });

  it('warns and writes nothing when the same use path is already imported', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('entry.prs');
    const entryContent = '@use ./vendor/my-skill\n\n@identity {\n  role: "dev"\n}\n';
    arrangeLocalSkillSource(skillDir, entryFile, entryContent);

    await skillsAddCommand('./vendor/my-skill', { file: 'entry.prs' });

    expect(mockWarn).toHaveBeenCalledWith('Skill already imported: ./vendor/my-skill');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });

  it('refuses use paths with characters the language does not allow', async () => {
    const skillDir = resolve('my dir/my-skill');
    const entryFile = resolve('entry.prs');
    arrangeLocalSkillSource(skillDir, entryFile);

    await skillsAddCommand('./my dir/my-skill', { file: 'entry.prs' });

    expect(mockFail).toHaveBeenCalledWith(
      'Cannot reference this path in a .prs file: ./my dir/my-skill'
    );
    expect(mockConsoleError).toHaveBeenCalledWith(expect.stringContaining('--copy'));
    expect(process.exitCode).toBe(1);
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('dry-run writes nothing', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    arrangeLocalSkillSource(skillDir, entryFile);

    await skillsAddCommand('./vendor/my-skill', { dryRun: true, copy: true });

    expect(mockSucceed).toHaveBeenCalledWith('Dry run — no files modified');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockCp).not.toHaveBeenCalled();
    expect(mockMkdir).not.toHaveBeenCalled();
  });

  it('acquires the transaction lock for local adds too', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('entry.prs');
    arrangeLocalSkillSource(skillDir, entryFile);

    await skillsAddCommand('./vendor/my-skill', { file: 'entry.prs' });

    expect(mockOpen).toHaveBeenCalledWith(
      expect.stringContaining('.promptscript-skills-add.lock'),
      'wx',
      0o600
    );
  });

  it('references an already-managed skill without copying it again', async () => {
    const skillDir = resolve('.promptscript/skills/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    arrangeLocalSkillSource(skillDir, entryFile);
    arrangeManagedScan(skillDir, entryFile, ['my-skill']);

    await skillsAddCommand('./.promptscript/skills/my-skill', { copy: true });

    expect(mockCp).not.toHaveBeenCalled();
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(findPrsWrite('project.prs')).toContain('@use ./skills/my-skill');
  });

  it('skips non-directory entries when scanning installed skill names', async () => {
    const skillDir = resolve('vendor/other-skill');
    const entryFile = resolve('.promptscript/project.prs');
    arrangeLocalSkillSource(skillDir, entryFile);
    arrangeManagedScan(skillDir, entryFile, ['my-skill'], ['README.md']);

    await skillsAddCommand('./vendor/other-skill', { copy: true });

    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(mockCp).toHaveBeenCalledWith(skillDir, resolve('.promptscript/skills/other-skill'), {
      recursive: true,
      dereference: true,
      filter: expect.any(Function),
    });
  });

  it('does not count an existing @use line pointing at the same directory as a collision', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('entry.prs');
    const entryContent = '@use ./vendor/my-skill/SKILL.md\n\n@identity {\n  role: "dev"\n}\n';
    arrangeLocalSkillSource(skillDir, entryFile, entryContent);

    await skillsAddCommand('./vendor/my-skill', { file: 'entry.prs' });

    // The existing .md-suffixed @use line resolves to the same directory, so
    // the name is not double-counted and the add proceeds.
    expect(mockSucceed).toHaveBeenCalledWith('Skill added');
    expect(findPrsWrite('entry.prs')).toContain('@use ./vendor/my-skill\n');
  });

  it('fails for sources that are neither file nor directory', async () => {
    mockExistsSync.mockReturnValue(true);
    mockLstat.mockImplementation(() =>
      Promise.resolve({
        isSymbolicLink: () => false,
        isFile: () => false,
        isDirectory: () => false,
      })
    );

    await skillsAddCommand('./vendor/fifo', {});

    expect(mockFail).toHaveBeenCalledWith('Unsupported file type: ./vendor/fifo');
    expect(process.exitCode).toBe(1);
  });

  it('removes the copied directory when the entry write fails', async () => {
    const skillDir = resolve('vendor/my-skill');
    const entryFile = resolve('.promptscript/project.prs');
    arrangeLocalSkillSource(skillDir, entryFile);
    let entryReads = 0;
    mockReadFile.mockImplementation((p: string) => {
      if (p === entryFile) {
        entryReads++;
        // First read supplies the content; the assertFileUnchanged re-read
        // sees different content, so the write is refused.
        return Promise.resolve(entryReads > 1 ? `${SAMPLE_PRS}\n<!-- changed -->` : SAMPLE_PRS);
      }
      if (p === join(skillDir, 'SKILL.md')) return Promise.resolve(SKILL_MD);
      return Promise.reject(Object.assign(new Error('not found'), { code: 'ENOENT' }));
    });

    await skillsAddCommand('./vendor/my-skill', { copy: true });

    expect(mockCp).toHaveBeenCalled();
    expect(mockRm).toHaveBeenCalledWith(resolve('.promptscript/skills/my-skill'), {
      recursive: true,
      force: true,
    });
    expect(mockFail).toHaveBeenCalledWith('Failed to add skill');
    expect(mockConsoleError).toHaveBeenCalledWith(
      expect.stringContaining('changed during skills add')
    );
    expect(process.exitCode).toBe(1);
  });
});

describe('skills with a lockfile and registry credentials', () => {
  const repository = 'https://github.com/org/repo';
  const mirror = 'https://bot:pwsecret@mirror.example/org/repo';
  const skill = 'github.com/org/repo/SKILL.md';
  const pin = { version: 'latest', commit: 'a'.repeat(40), integrity: 'sha256-old' };
  const newCommit = 'c'.repeat(40);

  interface Written {
    dependencies: Record<string, { commit: string; gitUrl?: string; skills?: string[] }>;
  }

  const written = (): Written => {
    const call = mockWriteFile.mock.calls.find((entry) =>
      String(entry[0]).includes('promptscript.lock')
    )!;
    return JSON.parse(call[1] as string) as Written;
  };

  const project = (dependencies: Record<string, unknown>): void => {
    mockExistsSync.mockImplementation(
      (path: string) => path.includes('entry.prs') || path === 'promptscript.lock'
    );
    mockReadFile.mockImplementation(async (path: string) =>
      String(path).includes('promptscript.lock')
        ? JSON.stringify({ version: 1, dependencies })
        : SAMPLE_PRS
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    mockWriteFile.mockReset();
    mockWriteFile.mockResolvedValue(undefined);
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@x': { url: repository, fallbackUrl: mirror } },
    });
    mockResolveRemoteDependency.mockResolvedValue({
      version: 'latest',
      commit: newCommit,
      integrity: 'sha256-pending',
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('adds to the entry of an old lockfile and does not keep its old pin', async () => {
    project({ 'https://bot:pwsecret@github.com/org/repo': pin });

    await skillsAddCommand(skill, { file: 'entry.prs' });

    const lock = written();
    expect(Object.keys(lock.dependencies)).toHaveLength(2);
    expect(lock.dependencies).toHaveProperty([skill]);
    expect(lock.dependencies[repository]).toMatchObject({ commit: newCommit, skills: [skill] });
  });

  it.each([
    ['add', () => skillsAddCommand('github.com/org/repo/other/SKILL.md', { file: 'entry.prs' })],
    ['update', () => skillsUpdateCommand(undefined, {})],
  ])('takes the fallback URL of the config for %s', async (_name, command) => {
    project({
      [skill]: { ...pin, source: 'md' },
      [repository]: {
        ...pin,
        source: 'md',
        skills: [skill],
        gitUrl: 'https://mirror.example/org/repo',
      },
    });

    await command();

    expect((mockResolveRemoteDependency.mock.calls[0] as unknown[])[4]).toBe(mirror);
    expect(mockCreateGitRegistry).toHaveBeenCalledWith({ url: mirror });
    expect(written().dependencies[repository]?.gitUrl).toBe('https://mirror.example/org/repo');
  });

  it('takes a fallback URL that only the user config has', async () => {
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockUserConfig.mockReturnValueOnce(
      Promise.resolve({ targets: [], registry: { git: { url: repository, fallbackUrl: mirror } } })
    );
    project({
      [skill]: { ...pin, source: 'md' },
      [repository]: {
        ...pin,
        source: 'md',
        skills: [skill],
        gitUrl: 'https://mirror.example/org/repo',
      },
    });

    await skillsUpdateCommand(undefined, {});

    expect((mockResolveRemoteDependency.mock.calls[0] as unknown[])[4]).toBe(mirror);
  });

  it('keeps the stored fallback URL in a project without a config', async () => {
    mockFindConfigFile.mockReturnValue(null);
    project({
      [skill]: { ...pin, source: 'md' },
      [repository]: { ...pin, source: 'md', skills: [skill], gitUrl: 'https://mirror.example/r' },
    });

    await skillsUpdateCommand(undefined, {});

    expect((mockResolveRemoteDependency.mock.calls[0] as unknown[])[4]).toBe(
      'https://mirror.example/r'
    );
  });
});
