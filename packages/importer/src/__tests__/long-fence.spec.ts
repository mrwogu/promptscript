import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCanonical } from '@promptscript/parser';
import { importContent } from '../importer.js';
import { importMultipleFiles } from '../multi-importer.js';

const Q3 = '"""';
const Q4 = '""""';
const Q5 = '"""""';

const TEXTS: [string, string][] = [
  ['three quotes in a line', `Use ${Q3} docstrings.`],
  ['a docstring in a code fence', `\`\`\`python\n${Q3}\nAdd two numbers.\n${Q3}\n\`\`\``],
  ['a line that starts with four quotes', `Open ${Q3} or:\n\n${Q4} four`],
  ['lines that start with four and five quotes', `${Q4}\nfour\n\n${Q5} five`],
  ['lines with four, five and seven quotes', `${Q4}\n\n${Q5}\n\n""""""" seven`],
  ['a quoted block', `${Q3}x${Q3}`],
  ['quotes at the end', `open ${Q3}`],
];

/** The text of the first block with this name. The parser reads a first heading as its title. */
function textOf(source: string, name: string): string | undefined {
  const { ast, errors } = parseCanonical(source, { filename: 'test.prs' });
  expect(errors).toEqual([]);
  const body = ast?.blocks.find((block) => block.name === name)?.body;
  const parts = body?.entries.map((entry) => {
    if (entry.type === 'PresentationEntry') return `## ${entry.title}`;
    return entry.type === 'TextEntry' ? entry.text.trim() : '';
  });
  // An empty text keeps the heading of the next one out of the title
  return parts?.filter(Boolean).join('\n\n');
}

describe('text that holds triple quotes', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-import-fence-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it.each(TEXTS)('keeps %s in a single file import', (_name, text) => {
    const { prsContent } = importContent(`## Notes\n\n${text}\n`, 'CLAUDE.md');

    expect(textOf(prsContent, 'context')).toBe(`## Notes\n\n${text}`);
    expect(prsContent).toContain('syntax: "1.7.0"');
    expect(prsContent).not.toContain("'''");
  });

  it.each(TEXTS)('keeps %s in a modular import', async (_name, text) => {
    const file = join(dir, 'CLAUDE.md');
    await writeFile(
      file,
      `You are a dev.\n\n${text}\n\n## Notes\n\n${text}\n\n## Testing\n\n${text}\n`
    );

    const { files, warnings } = await importMultipleFiles([file], { projectName: 'test' });

    expect(textOf(files.get('project.prs')!, 'identity')).toBe(`You are a dev.\n\n${text}`);
    expect(textOf(files.get('context.prs')!, 'context')).toBe(`## Notes\n\n${text}`);
    expect(textOf(files.get('commands.prs')!, 'knowledge')).toContain(`## Testing\n\n${text}`);
    expect([...files.keys()]).toHaveLength(3);
    for (const source of files.values()) expect(source).toContain('syntax: "1.7.0"');
    expect(warnings.join('\n')).not.toContain('quotes');
  });

  it('declares 1.7.0 in the file with a long fence and in the project file', async () => {
    const file = join(dir, 'CLAUDE.md');
    await writeFile(file, `You are a dev.\n\n## Notes\n\nUse ${Q3}.\n`);

    const { files } = await importMultipleFiles([file], {
      projectName: 'test',
      syntaxVersion: '1.6.0',
    });

    expect(files.get('context.prs')).toContain('syntax: "1.7.0"');
    expect(files.get('project.prs')).toContain('syntax: "1.7.0"');
  });

  it('keeps a later syntax version than 1.7.0', async () => {
    const file = join(dir, 'CLAUDE.md');
    await writeFile(file, `You are a dev.\n\n## Notes\n\nUse ${Q3}.\n`);

    const { files } = await importMultipleFiles([file], {
      projectName: 'test',
      syntaxVersion: '1.10.0',
    });

    expect(files.get('project.prs')).toContain('syntax: "1.10.0"');
  });

  it('declares nothing new for text without triple quotes', async () => {
    const file = join(dir, 'CLAUDE.md');
    await writeFile(file, 'You are a dev.\n\n## Notes\n\nUse "" and `"`.\n');

    const { files } = await importMultipleFiles([file], {
      projectName: 'test',
      syntaxVersion: '1.6.0',
    });

    expect(files.get('context.prs')).not.toContain('@meta');
    expect(importContent('## Notes\n\nPlain.\n', 'CLAUDE.md').prsContent).toContain(
      'syntax: "1.0.0"'
    );
  });

  it('keeps triple quotes of a guard in a string, without the new version', () => {
    const source = `---\napplyTo: "**"\n---\n\nWrite ${Q3} docstrings.\n`;

    const { prsContent } = importContent(source, 'ts.instructions.md');

    expect(prsContent).toContain('syntax: "1.0.0"');
  });
});
