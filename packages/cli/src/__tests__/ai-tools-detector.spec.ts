import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  detectAITools,
  getAllTargets,
  getSuggestedTargets,
  formatDetectionResults,
  type AIToolsDetection,
} from '../utils/ai-tools-detector.js';
import { type CliServices } from '../services.js';

describe('utils/ai-tools-detector', () => {
  let mockServices: CliServices;
  let mockFs: {
    existsSync: ReturnType<typeof vi.fn>;
    readdir: ReturnType<typeof vi.fn>;
    readFile: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockFs = {
      existsSync: vi.fn(),
      readdir: vi.fn().mockResolvedValue([]),
      readFile: vi.fn().mockResolvedValue('# mock content'),
    };

    mockServices = {
      fs: mockFs as unknown as CliServices['fs'],
      prompts: {} as unknown as CliServices['prompts'],
      cwd: '/test',
    };
  });

  describe('detectAITools', () => {
    it('should detect GitHub Copilot configuration', async () => {
      mockFs.existsSync.mockImplementation(
        (path: string) => path === '.github/copilot-instructions.md'
      );

      const result = await detectAITools(mockServices);

      expect(result.detected).toContain('github');
      expect(result.details['github']).toContain('.github/copilot-instructions.md');
    });

    it('should detect Claude configuration', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === 'CLAUDE.md');

      const result = await detectAITools(mockServices);

      expect(result.detected).toContain('claude');
      expect(result.details['claude']).toContain('CLAUDE.md');
    });

    it('should deduplicate instruction paths that reference the same file', async () => {
      mockFs.existsSync.mockImplementation(
        (path: string) => path === 'CLAUDE.md' || path === 'claude.md'
      );
      mockServices.fs.lstat = vi.fn().mockResolvedValue({
        dev: 1n,
        ino: 2n,
        isFile: () => true,
        isDirectory: () => false,
        isSymbolicLink: () => false,
      }) as unknown as NonNullable<CliServices['fs']['lstat']>;

      const result = await detectAITools(mockServices);

      expect(result.migrationCandidates).toHaveLength(1);
      expect(result.migrationCandidates[0]?.path).toBe('CLAUDE.md');
    });

    it('should migrate user instructions that merely mention PromptScript', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === 'CLAUDE.md');
      mockFs.readFile.mockResolvedValue('# Project\n\nUse PromptScript for shared instructions.');

      const result = await detectAITools(mockServices);

      expect(result.migrationCandidates.map((candidate) => candidate.path)).toContain('CLAUDE.md');
    });

    it('should exclude files with generated ownership markers', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === 'CLAUDE.md');
      mockFs.readFile.mockResolvedValue(
        '<!-- PromptScript 2026-01-01T00:00:00.000Z | source: project.prs | target: claude - do not edit -->'
      );

      const result = await detectAITools(mockServices);

      expect(result.migrationCandidates).toEqual([]);
    });

    it('should fail when a detected instruction file is unreadable', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === 'CLAUDE.md');
      mockFs.readFile.mockRejectedValue(new Error('permission denied'));

      await expect(detectAITools(mockServices)).rejects.toThrow(
        'Cannot read instruction candidate CLAUDE.md'
      );
    });

    it('should reject symbolic-link instruction candidates', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === 'CLAUDE.md');
      mockServices.fs.lstat = vi.fn().mockResolvedValue({
        isFile: () => false,
        isDirectory: () => false,
        isSymbolicLink: () => true,
      }) as unknown as NonNullable<CliServices['fs']['lstat']>;

      await expect(detectAITools(mockServices)).rejects.toThrow('must be a regular file');
      expect(mockFs.readFile).not.toHaveBeenCalled();
    });

    it('should reject instruction candidates that resolve outside the project', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === 'CLAUDE.md');
      mockServices.fs.lstat = vi.fn().mockResolvedValue({
        isFile: () => true,
        isDirectory: () => false,
        isSymbolicLink: () => false,
      }) as unknown as NonNullable<CliServices['fs']['lstat']>;
      mockServices.fs.realpath = vi.fn(async (path: unknown) =>
        String(path) === '/test' ? '/test' : '/outside/CLAUDE.md'
      ) as NonNullable<CliServices['fs']['realpath']>;

      await expect(detectAITools(mockServices)).rejects.toThrow('must stay inside the project');
      expect(mockFs.readFile).not.toHaveBeenCalled();
    });

    it('should detect Cursor configuration', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === '.cursor/rules/project.mdc');

      const result = await detectAITools(mockServices);

      expect(result.detected).toContain('cursor');
      expect(result.details['cursor']).toContain('.cursor/rules/project.mdc');
    });

    it('should detect .claude directory with content', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === '.claude');
      mockFs.readdir.mockResolvedValue(['settings.json']);

      const result = await detectAITools(mockServices);

      expect(result.detected).toContain('claude');
      expect(result.details['claude']).toContain('.claude/');
    });

    it('should detect multiple AI tools', async () => {
      mockFs.existsSync.mockImplementation(
        (path: string) =>
          path === '.github/copilot-instructions.md' ||
          path === 'CLAUDE.md' ||
          path === '.cursor/rules/project.mdc'
      );

      const result = await detectAITools(mockServices);

      expect(result.detected).toHaveLength(3);
      expect(result.detected).toContain('github');
      expect(result.detected).toContain('claude');
      expect(result.detected).toContain('cursor');
    });

    it('should treat AGENTS.md as shared instructions without guessing a target', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === 'AGENTS.md');

      const result = await detectAITools(mockServices);

      expect(result.detected).toEqual([]);
      expect(result.migrationCandidates.map((candidate) => candidate.path)).toContain('AGENTS.md');
    });

    it('should not detect Copilot from GitHub workflows alone', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === '.github');
      mockFs.readdir.mockImplementation(async (path: string) =>
        path === '.github' ? ['workflows'] : []
      );

      const result = await detectAITools(mockServices);

      expect(result.detected).not.toContain('github');
    });

    it('should discover scoped GitHub instruction files', async () => {
      mockFs.existsSync.mockImplementation(
        (path: string) =>
          path === '.github/instructions' || path === '.github/instructions/api.instructions.md'
      );
      mockFs.readdir.mockImplementation(async (path: string) =>
        path === '.github/instructions' ? ['api.instructions.md', 'README.md'] : []
      );

      const result = await detectAITools(mockServices);

      expect(result.detected).toContain('github');
      expect(result.migrationCandidates.map((candidate) => candidate.path)).toContain(
        '.github/instructions/api.instructions.md'
      );
    });

    it('should discover scoped instruction files for directory-based tools', async () => {
      const filesByDirectory: Record<string, string> = {
        '.cursor/rules': 'team.mdc',
        '.windsurf/rules': 'team.md',
        '.roo/rules': 'team.md',
        '.cline/rules': 'team.md',
      };
      const paths = Object.entries(filesByDirectory).map(
        ([directory, file]) => `${directory}/${file}`
      );
      mockFs.existsSync.mockImplementation(
        (path: string) => path in filesByDirectory || paths.includes(path)
      );
      mockFs.readdir.mockImplementation(async (path: string) => [
        filesByDirectory[path] ?? 'ignored.txt',
        'ignored.txt',
      ]);

      const result = await detectAITools(mockServices);

      expect(result.migrationCandidates.map((candidate) => candidate.path)).toEqual(
        expect.arrayContaining(paths)
      );
    });

    it('should skip unreadable scoped instruction directories', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === '.cursor/rules');
      mockFs.readdir.mockRejectedValue(new Error('permission denied'));

      const result = await detectAITools(mockServices);

      expect(result.migrationCandidates).toEqual([]);
    });

    it('should detect Factory AI via .factory directory', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === '.factory');
      mockFs.readdir.mockResolvedValue(['skills']);

      const result = await detectAITools(mockServices);

      expect(result.detected).toContain('factory');
    });

    it('should return empty when no AI tools detected', async () => {
      mockFs.existsSync.mockReturnValue(false);
      mockFs.readdir.mockRejectedValue(new Error('Not found'));

      const result = await detectAITools(mockServices);

      expect(result.detected).toHaveLength(0);
    });

    it('should detect Windsurf configuration', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === '.windsurfrules');

      const result = await detectAITools(mockServices);

      expect(result.detected).toContain('windsurf');
      expect(result.details['windsurf']).toContain('.windsurfrules');
    });

    it('should detect Cline configuration', async () => {
      mockFs.existsSync.mockImplementation((path: string) => path === '.clinerules');

      const result = await detectAITools(mockServices);

      expect(result.detected).toContain('cline');
      expect(result.details['cline']).toContain('.clinerules');
    });
  });

  describe('getAllTargets', () => {
    it('should return all registered formatters', () => {
      const targets = getAllTargets();

      // Should include the original 7 plus all additional formatters
      expect(targets).toContain('github');
      expect(targets).toContain('claude');
      expect(targets).toContain('cursor');
      expect(targets).toContain('antigravity');
      expect(targets).toContain('factory');
      expect(targets).toContain('opencode');
      expect(targets).toContain('gemini');
      // Tier 1
      expect(targets).toContain('windsurf');
      expect(targets).toContain('cline');
      expect(targets).toContain('roo');
      expect(targets).toContain('codex');
      expect(targets).toContain('continue');
      // Should have many more than the original 7
      expect(targets.length).toBeGreaterThan(7);
    });
  });

  describe('getSuggestedTargets', () => {
    it('should return detected targets when some exist', () => {
      const detection: AIToolsDetection = {
        detected: ['github', 'claude'],
        details: {},
        migrationCandidates: [],
      };

      const suggested = getSuggestedTargets(detection);

      expect(suggested).toEqual(['github', 'claude']);
    });

    it('should not invent defaults when no tools are detected', () => {
      const detection: AIToolsDetection = {
        detected: [],
        details: {},
        migrationCandidates: [],
      };

      const suggested = getSuggestedTargets(detection);

      expect(suggested).toEqual([]);
    });
  });

  describe('formatDetectionResults', () => {
    it('should format detected tools', () => {
      const detection: AIToolsDetection = {
        detected: ['github'],
        details: {
          github: ['.github/copilot-instructions.md'],
        },
        migrationCandidates: [],
      };

      const lines = formatDetectionResults(detection);

      expect(lines).toContain('Detected AI tool configurations:');
      expect(lines.some((l) => l.includes('github'))).toBe(true);
    });

    it('should show message when no tools detected', () => {
      const detection: AIToolsDetection = {
        detected: [],
        details: {},
        migrationCandidates: [],
      };

      const lines = formatDetectionResults(detection);

      expect(lines).toContain('No existing AI tool configurations detected.');
    });

    it('should detect Antigravity configuration', async () => {
      const detection: AIToolsDetection = {
        detected: ['antigravity'],
        details: {
          antigravity: ['.agent/rules/project.md'],
        },
        migrationCandidates: [],
      };

      const lines = formatDetectionResults(detection);

      expect(lines).toContain('Detected AI tool configurations:');
      expect(lines.some((l) => l.includes('antigravity'))).toBe(true);
    });
  });
});
