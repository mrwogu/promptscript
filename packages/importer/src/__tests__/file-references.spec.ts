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

  it.each(['# CLAUDE.md', '## claude.md'])(
    'does not report %s, which repeats the file name',
    (heading) => {
      const result = stripImportedReferences(`${heading}\n\n@AGENTS.md`, own, imported);

      expect(result).toMatchObject({ isPointer: true, lostHeadings: [] });
    }
  );

  it.each([
    ['a project title', '# Acme Web App\n@AGENTS.md', ['Acme Web App']],
    ['a sole H1 instruction', '# never push to main\n@AGENTS.md', ['never push to main']],
    ['the name without its extension', '# Claude\n@AGENTS.md', ['Claude']],
    [
      'a heading below the file name',
      '# CLAUDE.md\n## Never push to main\n@AGENTS.md',
      ['Never push to main'],
    ],
  ])('is a pointer with %s and reports the lost text', (_name, content, lostHeadings) => {
    const result = stripImportedReferences(content, own, imported);

    expect(result).toMatchObject({ isPointer: true, lostHeadings });
  });

  it.each([
    ['a pre block', '<pre>\n@AGENTS.md\n</pre>'],
    ['a pre block with attributes', '  <PRE class="x">\n@AGENTS.md\n\n@AGENTS.md\n  </PRE>'],
    ['a pre block in a list', '- <pre>\n  @AGENTS.md\n  </pre>'],
    ['a textarea block', '<textarea>\n@AGENTS.md\n</textarea>'],
    ['an unclosed pre block', '<pre>\n@AGENTS.md'],
    ['frontmatter', '---\ndescription: |\n  @AGENTS.md\n---\n\nText.'],
    ['frontmatter after a BOM', '\uFEFF---\ndescription: |\n  @AGENTS.md\n---\nText.'],
  ])('keeps a reference in %s', (_name, content) => {
    const result = stripImportedReferences(content, own, imported);

    expect(result).toMatchObject({ content, references: [] });
  });

  it.each([
    ['after a pre block', '<pre>\ncode\n</pre>\n@AGENTS.md'],
    ['after a pre block on one line', '<pre>code</pre>\n@AGENTS.md'],
    ['after a word like pre in a sentence', 'Use <pre> tags.\n@AGENTS.md'],
    ['after a fence that shows a pre tag', '```\n<pre>\n```\n@AGENTS.md'],
    ['after frontmatter', '---\napplyTo: a\n---\n@AGENTS.md'],
  ])('removes a reference %s', (_name, content) => {
    const result = stripImportedReferences(content, own, imported);

    expect(result.references).toEqual([agents]);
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
