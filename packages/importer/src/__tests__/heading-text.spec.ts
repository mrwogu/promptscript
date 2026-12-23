import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { importContent } from '../importer.js';
import { importMultipleFiles, type MultiImportResult } from '../multi-importer.js';

describe('heading text', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-import-headings-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function importSources(
    sources: Record<string, string>
  ): Promise<{ result: MultiImportResult; output: string }> {
    const paths: string[] = [];
    for (const [name, content] of Object.entries(sources)) {
      const path = join(dir, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
      paths.push(path);
    }
    const result = await importMultipleFiles(paths, { projectName: 'repro' });
    return { result, output: [...result.files.values()].join('\n') };
  }

  const lines = (text: string): string[] => text.split('\n').map((line) => line.trim());

  it.each([
    ['context', '## Never push to main\n\n- Use tabs\n', '## Never push to main'],
    ['knowledge', '## Testing\n\nRun vitest.\n', '## Testing'],
    ['identity', '## Project\n\nYou are a developer of the shop.\n', '## Project'],
    ['a section without text', '# Never push to main\n', '# Never push to main'],
    ['a deeper heading', '### Read these first\n\n1. The playbook\n', '### Read these first'],
  ])('keeps the heading of %s', async (_name, content, heading) => {
    const { output } = await importSources({ 'CLAUDE.md': content });

    expect(lines(output)).toContain(heading);
    expect(lines(importContent(content, 'CLAUDE.md').prsContent)).toContain(heading);
  });

  it.each(['# CLAUDE.md', '# claude.md'])('leaves out %s', async (heading) => {
    const { output } = await importSources({ 'CLAUDE.md': `${heading}\n\nSome notes.\n` });

    expect(output).toContain('Some notes.');
    expect(output.toLowerCase()).not.toContain(heading.toLowerCase());
  });

  it('keeps a file name below the first level', async () => {
    const { output } = await importSources({ 'CLAUDE.md': '## CLAUDE.md\n\nSome notes.\n' });

    expect(lines(output)).toContain('## CLAUDE.md');
  });

  it.each(['Rules', 'Code Style', 'typescript', 'Contribution notes'])(
    'keeps a list under "%s" in context, with its heading',
    async (heading) => {
      const content = `## ${heading}\n\n- Always run the tests\n- Use strict mode\n`;
      const { result, output } = await importSources({ 'CLAUDE.md': content });

      expect(result.files.has('restrictions.prs')).toBe(false);
      expect(result.files.has('standards.prs')).toBe(false);
      expect(output).toContain(
        `    ## ${heading}\n    \n    - Always run the tests\n    - Use strict mode`
      );
    }
  );

  it.each(["Don'ts", 'Restrictions', 'Forbidden'])(
    'writes a list under "%s" as restrictions',
    async (heading) => {
      const { result, output } = await importSources({
        'CLAUDE.md': `## ${heading}\n\n- Commit secrets\n`,
      });

      expect(result.files.has('restrictions.prs')).toBe(true);
      expect(output).not.toContain(`## ${heading}`);
    }
  );

  it('writes text shared by two files once, under each heading it has', async () => {
    const shared = '## Style\n\nUse tabs.\n';
    const { output } = await importSources({
      'CLAUDE.md': `${shared}\nKeep lines short.\n`,
      'AGENTS.md': `${shared}\n## Never do this\n\nUse tabs.\n`,
    });

    expect(output.split('## Style')).toHaveLength(2);
    expect(output.split('Keep lines short.')).toHaveLength(2);
    expect(output).toContain('## Never do this\n    \n    Use tabs.');
  });

  it('repeats a heading for the text that only the second file has', async () => {
    const { output } = await importSources({
      'CLAUDE.md': '## Style\n\nUse tabs.\n',
      'AGENTS.md': '## Style\n\nUse tabs.\n\nNo semicolons.\n',
    });

    expect(output.split('Use tabs.')).toHaveLength(2);
    expect(output).toContain('## Style\n    \n    No semicolons.');
  });

  it('writes a parent heading once when two files are the same', async () => {
    const content = '## Context\n\n### Libraries\n\nChevrotain.\n';
    const { output } = await importSources({ 'CLAUDE.md': content, 'AGENTS.md': content });

    expect(output.split('## Context')).toHaveLength(2);
    expect(output.split('Chevrotain.')).toHaveLength(2);
  });

  it('keeps the parent heading of a subsection that only one file has', async () => {
    const { output } = await importSources({
      'CLAUDE.md': '## Context\n\n### Libraries\n\nChevrotain.\n',
      'AGENTS.md': '## Context\n\n### Hosting\n\nCloudflare.\n',
    });

    expect(output).toContain('## Context\n    \n    ### Hosting\n    \n    Cloudflare.');
  });

  it('keeps the heading of an identity that is not the one kept', async () => {
    const { output } = await importSources({
      'CLAUDE.md': '## Role\n\nYou are a developer of the shop and you answer briefly.\n',
      'AGENTS.md': '## Never log card numbers\n\nYou are a developer.\n',
    });

    expect(lines(output)).toContain('## Never log card numbers');
  });

  it('lists the scoped rules with their files', async () => {
    const { result } = await importSources({
      '.cursor/rules/react.mdc': '---\nglobs: src/**\n---\n\n- Use hooks.\n',
      'CLAUDE.md': 'Notes.\n',
    });

    expect(result.scopedRules).toEqual([
      { name: 'react', file: join(dir, '.cursor/rules/react.mdc') },
    ]);
  });

  it('names a heading whose only text was a reference', async () => {
    const { result } = await importSources({
      'CLAUDE.md': 'Some notes.\n\n## Shared rules\n\n@AGENTS.md\n',
      'AGENTS.md': '## Style\n\nUse tabs.\n',
    });

    expect(result.warnings).toContain(
      `${join(dir, 'CLAUDE.md')}: heading text was not imported: "Shared rules"`
    );
  });
});
