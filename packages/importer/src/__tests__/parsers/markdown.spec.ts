import { describe, it, expect } from 'vitest';
import { parseMarkdownSections } from '../../parsers/markdown.js';

describe('parseMarkdownSections', () => {
  it('extracts H1 sections', () => {
    const content = '# Title\n\nSome content here.\n\n# Another\n\nMore content.';
    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(2);
    expect(sections[0]!.heading).toBe('Title');
    expect(sections[0]!.level).toBe(1);
    expect(sections[0]!.content).toContain('Some content here.');
    expect(sections[1]!.heading).toBe('Another');
  });

  it('extracts H2 sections', () => {
    const content = '## Code Style\n\n- Use strict mode\n\n## Testing\n\n- Use Vitest';
    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(2);
    expect(sections[0]!.heading).toBe('Code Style');
    expect(sections[0]!.level).toBe(2);
    expect(sections[1]!.heading).toBe('Testing');
    expect(sections[1]!.level).toBe(2);
  });

  it('extracts mixed H1 and H2 sections', () => {
    const content = '# Main\n\nIntro.\n\n## Sub1\n\nContent 1.\n\n## Sub2\n\nContent 2.';
    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(3);
    expect(sections[0]!.level).toBe(1);
    expect(sections[1]!.level).toBe(2);
    expect(sections[2]!.level).toBe(2);
  });

  it('preserves code blocks within sections', () => {
    const content = '## Commands\n\n```bash\npnpm test\n```\n\nRun tests.';
    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.content).toContain('```bash');
    expect(sections[0]!.content).toContain('pnpm test');
  });

  it('preserves tables within sections', () => {
    const content = '## Config\n\n| Key | Value |\n|-----|-------|\n| a   | 1     |';
    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.content).toContain('| Key | Value |');
  });

  it('preserves lists within sections', () => {
    const content = '## Rules\n\n- Rule 1\n- Rule 2\n  - Sub rule\n- Rule 3';
    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.content).toContain('- Rule 1');
    expect(sections[0]!.content).toContain('  - Sub rule');
  });

  it('returns empty array for empty content', () => {
    expect(parseMarkdownSections('')).toEqual([]);
  });

  it('returns empty array for whitespace-only content', () => {
    expect(parseMarkdownSections('   \n\n  ')).toEqual([]);
  });

  it('handles files with no headings as a single preamble section', () => {
    const content = 'Some text without any headings.\n\nAnother paragraph.';
    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.heading).toBe('');
    expect(sections[0]!.level).toBe(0);
    expect(sections[0]!.content).toContain('Some text without any headings.');
  });

  it('handles files with only code blocks', () => {
    const content = '```typescript\nconst x = 1;\n```\n\n```bash\necho hi\n```';
    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.heading).toBe('');
    expect(sections[0]!.content).toContain('const x = 1;');
  });

  it('does not treat # inside code blocks as headings', () => {
    const content = '## Real Heading\n\n```markdown\n# Not a heading\n```\n\nContent.';
    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.heading).toBe('Real Heading');
    expect(sections[0]!.content).toContain('# Not a heading');
  });

  it('stores raw lines for each section', () => {
    const content = '## Section\n\nLine 1\nLine 2';
    const sections = parseMarkdownSections(content);
    expect(sections[0]!.rawLines).toEqual(['', 'Line 1', 'Line 2']);
  });

  it('handles content before the first heading', () => {
    const content = 'Preamble text.\n\n# First Heading\n\nContent.';
    const sections = parseMarkdownSections(content);
    expect(sections).toHaveLength(2);
    expect(sections[0]!.heading).toBe('');
    expect(sections[0]!.level).toBe(0);
    expect(sections[0]!.content).toContain('Preamble text.');
    expect(sections[1]!.heading).toBe('First Heading');
  });

  it.each([
    ['a tilde fence', '~~~bash\n# comment\n~~~'],
    ['an HTML comment', '<!--\n# comment\n- old rule\n-->'],
    ['a fence that opens on a list marker', '- ```bash\n  # comment\n  ```'],
    ['a longer fence around a shorter one', '````md\n```\n# comment\n```\n````'],
  ])('keeps a # line inside %s', (_name, fence) => {
    const sections = parseMarkdownSections(`## One\n\n${fence}\n\n## Two\n\ntext`);

    expect(sections.map((section) => [section.heading, section.content])).toEqual([
      ['One', fence],
      ['Two', 'text'],
    ]);
  });
});

describe('parseMarkdownSections and comment markers', () => {
  const headings = (content: string): string[] =>
    parseMarkdownSections(content).map((section) => section.heading);

  it.each([
    ['nothing closes it', 'Use the <!-- marker to open a comment.\n\n## Next'],
    [
      'only an arrow in a later fence follows',
      'Use the <!-- marker.\n\n## Next\n\n```mermaid\nA --> B\n```',
    ],
    ['it follows a closed comment', 'a <!-- b --> then <!-- marker\n\n## Next'],
  ])('reads the next heading after a marker in text when %s', (_name, content) => {
    expect(headings(`## First\n\n${content}`)).toEqual(['First', 'Next']);
  });

  it.each([
    ['is closed later', 'Text <!--\n## Old\n-->'],
    ['starts its line and is never closed', '<!--\n## Old'],
    ['starts a list item that goes on', '- <!-- off\n\n  ## Old'],
  ])('keeps a heading inside a comment that %s', (_name, content) => {
    expect(headings(`## First\n\n${content}`)).toEqual(['First']);
  });

  it('stays fast on many unclosed markers', () => {
    const content = 'a <!-- b\n'.repeat(50_000);
    const started = performance.now();

    parseMarkdownSections(content);

    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('parseMarkdownSections containers', () => {
  const headings = (content: string): string[] =>
    parseMarkdownSections(content).map((section) => section.heading);

  it.each([
    ['a fence in a list item that ends', '- ~~~md\n  example\n\n## Next'],
    [
      'an unindented fence that holds a shorter one',
      '- ````md\n# example\n```\n# example\n```\n````\n\n## Next',
    ],
    ['an ended list fence before a closer that is code', '- ~~~\n  code\n\n## Next\n      ~~~'],
    ['an ended list fence before another one', '- ```md\n  a\n\n## Next\n\n- ```\n  b\n  ```'],
    ['a fence under a list item that ends', '- Run:\n\n  ```sh\n  make\n## Next'],
    ['a comment in a list item that ends', '- <!-- off\n## Next'],
    ['a terminator in backticks', '<!-- `-->`\n## Next'],
    ['a terminator in backticks of an open comment', '<!--\n`-->`\n## Next'],
    [
      'an unrelated comment after a blank line',
      'Use the <!-- marker.\n\n## Next\n\n<!-- separate -->',
    ],
    ['a fence in backticks after a marker', 'Use the <!-- marker.\n```\na -->\n```\n## Next'],
  ])('reads the heading after %s', (_name, content) => {
    expect(headings(`## First\n\n${content}`)).toEqual(['First', 'Next']);
  });

  it.each([
    ['a closer indented by four spaces', '~~~md\n    ~~~\n# example\n~~~'],
    ['an indented code line that looks like a fence', '    ```\n\n## Next'],
    ['a fence that goes on inside its list item', '- ~~~md\n\n  # example\n  ~~~'],
    ['an unclosed fence of the document', '```\n## Old'],
    ['a fence indented under a paragraph', '  ```\n# example\n  ```'],
  ])('handles %s', (name, content) => {
    const expected = name.startsWith('an indented code line') ? ['First', 'Next'] : ['First'];

    expect(headings(`## First\n\n${content}`)).toEqual(expected);
  });
});

describe('parseMarkdownSections fences in nested lists', () => {
  const headings = (content: string): string[] =>
    parseMarkdownSections(content).map((section) => section.heading);
  const fence = (indent: string): string =>
    ['```bash', '# c', 'npm t', '```'].map((line) => indent + line).join('\n');

  it.each([
    ['of the outer item after a nested bullet', `1. a\n    - b\n\n${fence('    ')}`],
    ['of the outer item after two levels', `- a\n  - b\n    - c\n\n${fence('    ')}`],
    ['of a tab indented list', `- a\n\t- b\n\t\t- c\n\n${fence('\t')}`],
    ['indented deep without a blank line', `Step:\n${fence('    ')}`],
    ['of an item, indented deep without a blank line', `- Step:\n${fence('      ')}`],
    ['of an item after a lazy line', `- a\n  - b\nlazy\n\n${fence('    ')}`],
    ['closed left of its item', '1. a\n   ```bash\nnpm i\n# c\nnpm t\n```\n2. b'],
    ['closed inside its item', '- a\n  ```bash\n  npm i\n\n# c\n  npm t\n  ```'],
  ])('keeps a comment line of a fence %s', (_name, content) => {
    expect(headings(`## First\n\n${content}\n\n## Next`)).toEqual(['First', 'Next']);
  });

  it('does not let a later fence close a fence of an ended item', () => {
    const content = '- ~~~md\n  example\n\n## Next\n\n~~~\ncode\n~~~';

    expect(headings(`## First\n\n${content}`)).toEqual(['First', 'Next']);
  });

  it('reads a line of tabs that is no heading in linear time', () => {
    const line = `#${'\t'.repeat(200_000)}x\u2028y`;

    expect(headings(`## First\n\n${line}`)).toEqual(['First']);
  });
});
