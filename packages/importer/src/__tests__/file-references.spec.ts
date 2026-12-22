import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { stripImportedReferences } from '../file-references.js';

const own = resolve('/repo/CLAUDE.md');
const agents = resolve('/repo/AGENTS.md');
const imported = new Set([own, agents]);

describe('stripImportedReferences', () => {
  it('reports a file with only a reference as a pointer', () => {
    const result = stripImportedReferences('@AGENTS.md\n', own, imported);

    expect(result).toEqual({
      content: '',
      references: [agents],
      isPointer: true,
      lostHeadings: [],
    });
  });

  it('accepts ./ paths, CRLF line endings and a heading above the reference', () => {
    const result = stripImportedReferences('# CLAUDE.md\r\n\r\n@./AGENTS.md\r\n', own, imported);

    expect(result.references).toEqual([agents]);
    expect(result.isPointer).toBe(true);
  });

  it.each(['# Acme Web App', '# Claude', '# Только тесты'])(
    'treats %s as the title of a pointer file',
    (heading) => {
      const result = stripImportedReferences(`${heading}\n\n@AGENTS.md`, own, imported);

      expect(result).toMatchObject({ isPointer: true, lostHeadings: [] });
    }
  );

  it.each([
    [
      'a heading below the title',
      '# Acme\n## Never push to main\n@AGENTS.md',
      ['Never push to main'],
    ],
    ['a heading that is not an H1', '## Always lint\n@AGENTS.md', ['Always lint']],
    ['two H1 headings', '# Acme\n# Never push\n@AGENTS.md', ['Acme', 'Never push']],
  ])('is a pointer with %s and reports the lost text', (_name, content, lostHeadings) => {
    const result = stripImportedReferences(content, own, imported);

    expect(result).toMatchObject({ isPointer: true, lostHeadings });
  });

  it('resolves the path relative to the referencing file', () => {
    const nested = resolve('/repo/.claude/CLAUDE.md');

    const result = stripImportedReferences('@../AGENTS.md', nested, new Set([nested, agents]));

    expect(result.references).toEqual([agents]);
  });

  it.each([
    ['a file that is not in the import', '@docs/style.md'],
    ['a reference to the file itself', '@CLAUDE.md'],
    ['a reference inside a sentence', 'Read @AGENTS.md first.'],
    ['a reference in inline code', '`@AGENTS.md`'],
    ['a reference in a backtick fence', '```\n@AGENTS.md\n```'],
    ['a reference in a tilde fence', '~~~\n@AGENTS.md\n~~~'],
    ['a reference in a longer fence', '````md\n```\n@AGENTS.md\n```\n````'],
    ['a reference in an unclosed fence', '```\n@AGENTS.md'],
    ['a reference in a comment', '<!--\n@AGENTS.md\n-->'],
    ['a reference in an indented code block', 'Example:\n\n    @AGENTS.md'],
  ])('keeps %s', (_name, content) => {
    const result = stripImportedReferences(content, own, imported);

    expect(result).toEqual({ content, references: [], isPointer: false, lostHeadings: [] });
  });

  it('strips a reference after a closed fence', () => {
    const result = stripImportedReferences(
      '```a``` inline\n~~~\ncode\n~~~\n@AGENTS.md',
      own,
      imported
    );

    expect(result.references).toEqual([agents]);
    expect(result.content).toBe('```a``` inline\n~~~\ncode\n~~~');
  });
});
