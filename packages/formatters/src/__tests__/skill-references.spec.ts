import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ClaudeFormatter } from '../formatters/claude.js';
import { GitHubFormatter } from '../formatters/github.js';
import { CursorFormatter } from '../formatters/cursor.js';
import { FactoryFormatter } from '../formatters/factory.js';
import { AntigravityFormatter } from '../formatters/antigravity.js';
import { RooFormatter } from '../formatters/roo.js';
import { GeminiFormatter } from '../formatters/gemini.js';
import type { Program, SourceLocation, Value } from '@promptscript/core';

const loc: SourceLocation = { file: 'test.prs', line: 1, column: 1 };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

function makeAst(skills: Record<string, unknown>): Program {
  return {
    type: 'Program',
    loc,
    uses: [],
    extends: [],
    blocks: [
      {
        type: 'Block',
        name: 'skills',
        content: {
          type: 'ObjectContent',
          properties: skills as Record<string, Value>,
          loc,
        },
        loc,
      },
    ],
  };
}

function collectAllFiles(output: {
  path: string;
  content: string;
  mode?: number;
  modeAdvisory?: boolean;
  additionalFiles?: unknown[];
}): Array<{ path: string; content: string; mode?: number; modeAdvisory?: boolean }> {
  const files: Array<{ path: string; content: string; mode?: number; modeAdvisory?: boolean }> = [
    {
      path: output.path,
      content: output.content,
      mode: output.mode,
      modeAdvisory: output.modeAdvisory,
    },
  ];
  for (const af of (output.additionalFiles ?? []) as Array<typeof output>) {
    files.push(...collectAllFiles(af));
  }
  return files;
}

const skillWithRefs = {
  expert: {
    description: 'Expert skill',
    content: 'Help users.',
    resources: [{ relativePath: 'references/arch.md', content: '# Architecture\nMicroservices.' }],
  },
};

const skillWithExecutable = {
  expert: {
    description: 'Expert skill',
    content: 'Help users.',
    resources: [
      {
        relativePath: 'scripts/check.sh',
        content: '#!/bin/sh\necho checking\n',
        executable: true,
      },
      {
        relativePath: 'scripts/report.sh',
        content: '#!/bin/sh\necho report\n',
        executable: false,
        modeAdvisory: true,
      },
    ],
  },
};

describe('formatter skill references', () => {
  // Directory mode formatters
  for (const [name, FormatterClass, mode] of [
    ['Claude', ClaudeFormatter, 'directory'],
    ['GitHub', GitHubFormatter, 'directory'],
    ['Factory', FactoryFormatter, 'directory'],
  ] as const) {
    describe(`${name} formatter (directory mode)`, () => {
      it(`should return '${mode}' referencesMode`, () => {
        expect(new FormatterClass().referencesMode()).toBe(mode);
      });

      it('should emit reference files with provenance', () => {
        const result = new FormatterClass().format(makeAst(skillWithRefs), { version: 'full' });
        const allFiles = collectAllFiles(result);
        const refFile = allFiles.find((f) => f.path.includes('references/arch.md'));
        expect(refFile).toBeDefined();
        expect(refFile!.content).toMatch(/<!-- from:.*arch\.md -->/);
      });
    });
  }

  for (const [name, FormatterClass] of [
    ['Claude', ClaudeFormatter],
    ['GitHub', GitHubFormatter],
    ['Factory', FactoryFormatter],
    ['Gemini', GeminiFormatter],
  ] as const) {
    it(`${name} should preserve skill resource modes`, () => {
      const result = new FormatterClass().format(makeAst(skillWithExecutable), {
        version: 'full',
      });
      const files = collectAllFiles(result);
      const executableScript = files.find((file) => file.path.endsWith('/scripts/check.sh'));
      const regularScript = files.find((file) => file.path.endsWith('/scripts/report.sh'));

      expect(executableScript?.mode).toBe(0o755);
      expect(regularScript?.mode).toBe(0o644);
      expect(executableScript?.modeAdvisory).toBeUndefined();
      expect(regularScript?.modeAdvisory).toBe(true);
    });
  }

  // Inline mode formatters
  for (const [name, FormatterClass] of [
    ['Cursor', CursorFormatter],
    ['Antigravity', AntigravityFormatter],
  ] as const) {
    describe(`${name} formatter (inline mode)`, () => {
      it("should return 'inline' referencesMode", () => {
        expect(new FormatterClass().referencesMode()).toBe('inline');
      });

      it('should inline references in main output', () => {
        const result = new FormatterClass().format(makeAst(skillWithRefs));
        expect(result.content).toContain('## References');
        expect(result.content).toContain('arch.md');
        expect(result.content).toContain('Microservices.');
      });
    });
  }

  // None mode formatters (inherit base referencesMode)
  describe('formatters inheriting base referencesMode (none)', () => {
    it('should return none for formatters that do not override referencesMode', () => {
      expect(new RooFormatter().referencesMode()).toBe('none');
    });
  });

  // GitHub formatter: resources without /references/ path are emitted without provenance
  describe('GitHub formatter resource without references path', () => {
    it('should emit resource files without provenance when path does not contain /references/', () => {
      const ast = makeAst({
        expert: {
          description: 'Expert skill',
          content: 'Help users.',
          resources: [{ relativePath: 'data/config.json', content: '{"key": "value"}' }],
        },
      });
      const result = new GitHubFormatter().format(ast, { version: 'full' });
      const allFiles = collectAllFiles(result);
      const dataFile = allFiles.find((f) => f.path.includes('data/config.json'));
      expect(dataFile).toBeDefined();
      expect(dataFile!.content).not.toContain('<!-- from:');
    });
  });

  describe('Cursor formatter with incomplete resource entries', () => {
    it('should inline only the entries with a path, an empty file as a bare heading', () => {
      // Arrange
      const ast = makeAst({
        expert: {
          description: 'Expert skill',
          content: 'Help users.',
          resources: [
            'references/only-a-name.md',
            { content: 'Text without a path.' },
            { relativePath: 'references/empty.md', content: '' },
          ],
        },
      });

      // Act
      const result = new CursorFormatter().format(ast);

      // Assert
      expect(result.content.split('## References')[1]?.trim()).toBe('### empty.md (from expert)');
      expect(result.content).not.toContain('only-a-name');
      expect(result.content).not.toContain('Text without a path.');
    });
  });
});
