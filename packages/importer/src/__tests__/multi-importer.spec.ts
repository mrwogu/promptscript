import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { importMultipleFiles } from '../multi-importer.js';

const fixturesDir = resolve(__dirname, 'fixtures');

describe('importMultipleFiles', () => {
  it('imports multiple files and returns modular output', async () => {
    const result = await importMultipleFiles(
      [resolve(fixturesDir, 'sample-claude.md'), resolve(fixturesDir, 'sample-copilot.md')],
      { projectName: 'test-project' }
    );
    expect(result.files.has('project.prs')).toBe(true);
    expect(result.files.get('project.prs')).toContain('@meta {');
    expect(result.files.get('project.prs')).toContain('@use ./');
    expect(result.overallConfidence).toBeGreaterThan(0);
  });

  it('project.prs contains @identity block', async () => {
    const result = await importMultipleFiles([resolve(fixturesDir, 'sample-claude.md')], {
      projectName: 'my-proj',
    });
    expect(result.files.get('project.prs')).toContain('@identity');
  });

  it('only emits files with content', async () => {
    const result = await importMultipleFiles([resolve(fixturesDir, 'sample-claude.md')], {
      projectName: 'test',
    });
    for (const [, content] of result.files) {
      expect(content.trim().length).toBeGreaterThan(0);
    }
  });

  it('returns per-file confidence reports', async () => {
    const result = await importMultipleFiles(
      [resolve(fixturesDir, 'sample-claude.md'), resolve(fixturesDir, 'sample-copilot.md')],
      { projectName: 'test' }
    );
    expect(result.perFileReports).toHaveLength(2);
    expect(result.perFileReports[0]!.file).toContain('sample-claude.md');
    expect(result.perFileReports[0]!.sectionCount).toBeGreaterThan(0);
  });

  it('reports deduplication count', async () => {
    const result = await importMultipleFiles(
      [resolve(fixturesDir, 'sample-claude.md'), resolve(fixturesDir, 'sample-copilot.md')],
      { projectName: 'test' }
    );
    expect(typeof result.deduplicatedCount).toBe('number');
  });

  it('skips files that fail to import with warnings', async () => {
    const result = await importMultipleFiles(
      [resolve(fixturesDir, 'sample-claude.md'), '/nonexistent/file.md'],
      { projectName: 'test' }
    );
    expect(result.files.has('project.prs')).toBe(true);
    expect(result.warnings.some((w) => w.includes('/nonexistent/file.md'))).toBe(true);
  });

  it('handles single file input', async () => {
    const result = await importMultipleFiles([resolve(fixturesDir, 'sample-claude.md')], {
      projectName: 'single',
    });
    expect(result.files.has('project.prs')).toBe(true);
  });

  it('returns empty project scaffold when all imports fail', async () => {
    const result = await importMultipleFiles(['/nonexistent/a.md', '/nonexistent/b.md'], {
      projectName: 'empty-proj',
    });
    expect(result.files.has('project.prs')).toBe(true);
    const content = result.files.get('project.prs')!;
    expect(content).toContain('@meta {');
    expect(content).toContain('id: "empty-proj"');
    expect(content).toContain('@identity {');
    expect(content).toContain('No content could be imported');
    expect(result.perFileReports).toHaveLength(0);
    expect(result.deduplicatedCount).toBe(0);
    expect(result.overallConfidence).toBe(0);
    expect(result.warnings).toHaveLength(2);
  });
});

describe('importMultipleFiles with @path references', () => {
  const RULES = '# Project\n\n- Use strict mode\n- Never commit secrets\n';
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-import-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function importSources(
    sources: Record<string, string>
  ): Promise<{ result: Awaited<ReturnType<typeof importMultipleFiles>>; output: string }> {
    const paths: string[] = [];
    for (const [name, content] of Object.entries(sources)) {
      const path = join(dir, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content, 'utf-8');
      paths.push(path);
    }
    const result = await importMultipleFiles(paths, { projectName: 'test' });
    return { result, output: [...result.files.values()].join('\n') };
  }

  function occurrences(output: string, text: string): number {
    return output.split(text).length - 1;
  }

  it.each([
    ['a bare reference', '@AGENTS.md\n'],
    ['a heading and a reference', '# CLAUDE.md\n\n@AGENTS.md\n'],
  ])('imports the rules once when a file holds only %s', async (_name, pointer) => {
    const { result, output } = await importSources({ 'CLAUDE.md': pointer, 'AGENTS.md': RULES });

    expect(output).not.toContain('@AGENTS.md');
    expect(occurrences(output, 'Use strict mode')).toBe(1);
    expect(result.perFileReports[0]).toMatchObject({
      sectionCount: 0,
      pointsTo: [join(dir, 'AGENTS.md')],
    });
    expect(result.warnings.join(' ')).not.toContain('CLAUDE');
  });

  it('does not depend on the file order', async () => {
    const { output } = await importSources({ 'AGENTS.md': RULES, 'CLAUDE.md': '@AGENTS.md\n' });

    expect(output).not.toContain('@AGENTS.md');
    expect(occurrences(output, 'Use strict mode')).toBe(1);
  });

  it('keeps the own rules of a file that also references another file', async () => {
    const { result, output } = await importSources({
      'CLAUDE.md': '@AGENTS.md\n\n## Claude only\n\n- Prefer plan mode\n',
      'AGENTS.md': RULES,
    });

    expect(output).not.toContain('@AGENTS.md');
    expect(output).toContain('Prefer plan mode');
    expect(occurrences(output, 'Use strict mode')).toBe(1);
    expect(result.perFileReports[0]!.pointsTo).toBeUndefined();
  });

  it('keeps references to missing files, in fences and in text', async () => {
    const { output } = await importSources({
      'CLAUDE.md':
        '@AGENTS.md\n@docs/extra.md\n\n## Notes\n\n- Use @AGENTS.md as the source\n\n```\n@AGENTS.md\n```\n',
      'AGENTS.md': RULES,
    });

    expect(output).toContain('@docs/extra.md');
    expect(output).toContain('Use @AGENTS.md as the source');
    expect(output).toMatch(/```\n\s*@AGENTS\.md\n\s*```/);
    expect(occurrences(output, '@AGENTS.md')).toBe(2);
  });

  it('keeps the reference when the referencing file is imported alone', async () => {
    await writeFile(join(dir, 'AGENTS.md'), RULES, 'utf-8');

    const { output } = await importSources({ 'CLAUDE.md': '@AGENTS.md\n' });

    expect(output).toContain('@AGENTS.md');
  });

  it('keeps the reference when the referenced file cannot be imported', async () => {
    const { output } = await importSources({ 'CLAUDE.md': '@AGENTS.md\n', 'AGENTS.md': '\n' });

    expect(output).toContain('@AGENTS.md');
  });

  it('keeps the rules of files that reference each other', async () => {
    const { output } = await importSources({
      'CLAUDE.md': '@AGENTS.md\n\n- Prefer plan mode\n',
      'AGENTS.md': '@CLAUDE.md\n\n- Use strict mode\n',
    });

    expect(output).toContain('Prefer plan mode');
    expect(output).toContain('Use strict mode');
    expect(output).not.toMatch(/@(AGENTS|CLAUDE)\.md/);
  });

  it('reports files that only reference each other as pointers without sections', async () => {
    const { result } = await importSources({
      'CLAUDE.md': '@AGENTS.md\n',
      'AGENTS.md': '@CLAUDE.md\n',
    });

    expect(result.perFileReports.map((report) => report.sectionCount)).toEqual([0, 0]);
  });

  it('resolves a reference from a nested file', async () => {
    const { output } = await importSources({
      '.claude/CLAUDE.md': '@../AGENTS.md\n',
      'AGENTS.md': RULES,
    });

    expect(output).not.toContain('@../AGENTS.md');
    expect(occurrences(output, 'Use strict mode')).toBe(1);
  });
});
