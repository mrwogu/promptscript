import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { importMultipleFiles } from '../multi-importer.js';

const fixturesDir = resolve(__dirname, 'fixtures');

describe('importMultipleFiles', () => {
  it('writes a list of targets, with the syntax which it needs', async () => {
    const root = await mkdtemp(join(tmpdir(), 'importer-lists-'));
    const rules = join(root, '.rulesync/rules');
    const [one, all] = [join(rules, 'one.md'), join(rules, 'all.md')];
    try {
      await mkdir(rules, { recursive: true });
      await writeFile(one, 'Only here.\n');
      await writeFile(all, 'Read this:\n\n@one.md\n');

      const { files, scopedRules } = await importMultipleFiles([one, all], {
        projectName: 'p',
        syntaxVersion: '1.6.0',
        onlyFor: { [one]: ['claude', 'cursor'] },
      });

      expect(files.get('project.prs')).toContain('syntax: "1.8.0"');
      const text = [...files.values()].join('\n');
      expect(text).toContain('onlyFor: ["claude", "cursor"]');
      // The other targets do not get the rule, so the reference to it stays
      expect(text).toContain('@one.md');
      expect(scopedRules).toEqual([{ name: 'one', file: one, onlyFor: ['claude', 'cursor'] }]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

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
    ['a project title and a reference', '# Acme Web App\n\n@AGENTS.md\n'],
  ])('imports the rules once when a file holds only %s', async (_name, pointer) => {
    const { result, output } = await importSources({ 'CLAUDE.md': pointer, 'AGENTS.md': RULES });

    expect(output).not.toContain('@AGENTS.md');
    expect(occurrences(output, 'Use strict mode')).toBe(1);
    expect(result.perFileReports[0]).toMatchObject({
      sectionCount: 0,
      pointsTo: [join(dir, 'AGENTS.md')],
    });
    expect(result.warnings.filter((w) => w.startsWith(join(dir, 'CLAUDE.md')))).toEqual(
      pointer.startsWith('# Acme') ? [expect.stringContaining('"Acme Web App"')] : []
    );
  });

  it('warns about heading text of a pointer file that is not imported', async () => {
    const { result } = await importSources({
      'CLAUDE.md': '# Acme Web App\n\n## Never push to main\n\n@AGENTS.md\n',
      'AGENTS.md': RULES,
    });

    expect(result.warnings).toContain(
      `${join(dir, 'CLAUDE.md')}: heading text was not imported: "Acme Web App", "Never push to main"`
    );
  });

  it('counts no section with an unknown heading which has only a reference', async () => {
    const { result } = await importSources({
      'CLAUDE.md': '# Claude notes\n\n@AGENTS.md\n\n## Style\n\nUse tabs.\n',
      'AGENTS.md': 'You are a developer.\n',
    });

    const warning = expect.stringContaining('Low confidence for "Style"');
    expect(result.perFileReports[0]).toMatchObject({
      sectionCount: 1,
      lowConfidence: [{ heading: 'Style', warning }],
    });
    expect(result.warnings).toEqual([expect.stringContaining('"Claude notes"'), warning]);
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
    const { result, output } = await importSources({
      'CLAUDE.md':
        '@AGENTS.md\n@docs/extra.md\n\n## Notes\n\n- Use @AGENTS.md as the source\n\n```\n@AGENTS.md\n```\n',
      'AGENTS.md': RULES,
    });

    expect(output).toContain('@docs/extra.md');
    expect(output).toContain('Use @AGENTS.md as the source');
    expect(result.files.get('context.prs')).toContain('```\n    @AGENTS.md\n    ```');
    expect(occurrences(output, '@AGENTS.md')).toBe(2);
  });

  it('keeps a reference in the frontmatter of an instructions file', async () => {
    const { output } = await importSources({
      '.github/instructions/ts.instructions.md':
        '---\napplyTo: "src/**"\ndescription: |\n  @../../AGENTS.md\n---\n\nUse types.\n',
      'AGENTS.md': RULES,
    });

    expect(output).toContain('description: "@../../AGENTS.md"');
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

  describe('identity of referenced files', () => {
    const BACKEND =
      '# Backend\n\nYou are a backend developer on the payments team, mostly Go.\n- Never log TOKCARD numbers\n';

    it('keeps the identity text of a referenced file that loses to a longer one', async () => {
      const { result } = await importSources({
        'CLAUDE.md':
          '# Claude\n\nYou are a careful senior engineer who works on the payments platform and answers briefly.\n\n## Shared rules\n\n@AGENTS.md\n',
        'AGENTS.md': BACKEND,
      });

      expect(result.files.get('project.prs')).toContain('careful senior engineer');
      expect(result.files.get('context.prs')).toContain('mostly Go');
      expect(result.files.get('context.prs')).toContain('Never log TOKCARD numbers');
    });

    it('keeps the preamble of a referenced file without headings', async () => {
      const { result } = await importSources({
        'CLAUDE.md':
          'You are a careful engineer on the payments platform and you answer briefly and precisely.\n\n@AGENTS.md\n',
        'AGENTS.md': 'You are a Go developer.\nNever log TOKCARD numbers.\n',
      });

      expect(result.files.get('context.prs')).toContain('You are a Go developer.');
      expect(result.files.get('context.prs')).toContain('Never log TOKCARD numbers.');
    });

    it('keeps the longest identity in place when it comes from a referenced file', async () => {
      const { result } = await importSources({
        'CLAUDE.md': 'You are brief.\n@AGENTS.md\n',
        'AGENTS.md': BACKEND,
      });

      expect(result.files.get('project.prs')).toContain('mostly Go');
      expect(result.files.get('context.prs')).toContain('You are brief.');
    });

    it('keeps the identity text of a file that nothing references', async () => {
      const second =
        'You are a Go developer on the payments team who writes tests before code and keeps pull requests small.';

      const { result } = await importSources({
        'CLAUDE.md': `${second} You also review changes.\n`,
        '.cursorrules': `${second}\n`,
      });

      expect(result.files.get('context.prs')).toContain(second);
    });
  });

  it('reads CRLF files the same way', async () => {
    const { result, output } = await importSources({
      'CLAUDE.md': '# CLAUDE.md\r\n\r\n@AGENTS.md\r\n',
      'AGENTS.md': '## Rules\r\n\r\n- Never commit secrets\r\n',
    });

    expect(result.perFileReports[0]!.pointsTo).toEqual([join(dir, 'AGENTS.md')]);
    expect(output).toContain('- Never commit secrets');
    expect(output).not.toContain('\r');
  });

  it('writes no empty block for a section that held only a reference', async () => {
    const { result } = await importSources({
      'CLAUDE.md': "## Shared\n\n@AGENTS.md\n\n## Don'ts\n\n- Never force push\n",
      'AGENTS.md': RULES,
    });

    expect([...result.files.values()].join('\n')).not.toContain('## Shared');
    expect(result.perFileReports[0]!.sectionCount).toBe(1);
  });

  it.each([
    ['holds only headings, which are not written', 'AGENTS.md', '# never push to main\n'],
    [
      'becomes guards, which load only for matching paths',
      '.github/instructions/ts.instructions.md',
      '---\napplyTo:\n  - "**/*.ts"\n---\n- Never use any\n',
    ],
  ])('keeps a reference to a file that %s', async (_name, target, content) => {
    const { result, output } = await importSources({
      'CLAUDE.md': `@${target}\n`,
      [target]: content,
    });

    expect(output).toContain(`@${target}`);
    expect(result.files.has('guards.prs')).toBe(target.endsWith('.instructions.md'));
    expect(result.perFileReports[0]!.pointsTo).toBeUndefined();
  });

  it('accepts a guards file that only references another file', async () => {
    const { result } = await importSources({
      '.github/instructions/ts.instructions.md':
        '---\napplyTo:\n  - "**/*.ts"\n---\n@../../AGENTS.md\n',
      'AGENTS.md': RULES,
    });

    expect(result.perFileReports[0]!.sectionCount).toBe(1);
  });
});
