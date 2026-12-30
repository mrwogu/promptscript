import type { Program, Value } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import { CodexFormatter } from '../formatters/codex.js';
import { FormatterRegistry } from '../index.js';
import type { Formatter } from '../types.js';

const loc = { file: 'test.prs', line: 1, column: 1 };

function render(
  content: string,
  examples: Record<string, Value>,
  formatter: Formatter = new CodexFormatter()
): string {
  const ast: Program = {
    type: 'Program',
    uses: [],
    extends: [],
    blocks: [
      {
        type: 'Block',
        name: 'skills',
        content: {
          type: 'ObjectContent',
          properties: { demo: { description: 'Demo', content, examples } },
          loc,
        },
        loc,
      },
    ],
    loc,
  };
  const output = formatter.format(ast, { version: 'full' });
  const file = output.additionalFiles?.find((f) => f.path.endsWith('demo/SKILL.md'));
  return file?.content.split('---\n\n')[1] ?? '';
}

describe('examples in a skill file', () => {
  it.each([
    ['an Examples heading in a code block', '```\n## Examples\n```'],
    ['a section of the author', '## Examples\n\nOwn text.\n\n## Rules\n\nStay short.'],
    ['an example of the same name by the author', '## Examples\n\n### Example: one\n\nOwn.'],
  ])('appends the declared examples after %s', (_case, content) => {
    const body = render(content, { one: { input: 'a', output: 'b' } });

    expect(body.startsWith(`${content}\n\n## Examples\n\n### Example: one\n`)).toBe(true);
  });

  it.each([
    ['a longer run', '````\nx\n````', '`````'],
    ['very many runs', '``` '.repeat(150_000).trim(), '````'],
  ])('wraps a value with %s in a longer fence', (_case, input, fence) => {
    const body = render('Text.', { one: { input, output: 'b' } });

    expect(body).toContain(`${fence}\n${input}\n${fence}`);
  });
});

describe('examples which a body already has', () => {
  const one = { input: 'a', output: 'b', description: 'First  one' };
  const two = { input: 'c\n\n  d', output: '```\ne\n```' };
  const count = (body: string, line: string): number =>
    body.split('\n').filter((found) => found === line).length;
  const withOne = render('Text.', { one });
  const section = withOne.slice(withOne.indexOf('## Examples')).trimEnd();

  it.each([
    ['as it was written', withOne],
    ['with text after the section', `${withOne.trimEnd()}\n\n## Rules\n\nStay short.`],
    [
      'with other blank lines and spaces',
      withOne.replace(/\n\n/g, '\n').replace('First  one', 'First one'),
    ],
    ['with CRLF line ends', withOne.replaceAll('\n', '\r\n')],
    ['with text between two copies of the section', `${withOne.trimEnd()}\n\nMine.\n\n${section}`],
  ])('should not add the section again %s', (_case, body) => {
    const again = render(body, { one });

    expect(count(again.replaceAll('\r', ''), '## Examples')).toBe(
      count(body.replaceAll('\r', ''), '## Examples')
    );
  });

  it.each([
    ['in an outer code block', `Text.\n\n\`\`\`\`markdown\n${section}\n\`\`\`\``],
    ['in a code block which is not closed', `Text.\n\n\`\`\`\`markdown\n\n${section}`],
    ['in indented code', `Text.\n\n${section.replace(/^(?=.)/gm, '    ')}\n\nMore.`],
    [
      'with another line between',
      `Text.\n\n${section.replace('**Output:**', 'Note.\n\n**Output:**')}`,
    ],
    ['with its lines in another order', `Text.\n\n${section.split('\n').reverse().join('\n')}`],
  ])('should add the section when the body has it only %s', (_case, body) => {
    const again = render(body, { one });

    expect(again.trimEnd().endsWith(section)).toBe(true);
  });

  it('should not take the lines of an outer code block for the section', () => {
    const plain = { one: { input: 'a', output: 'b' } };
    const written = render('', plain).trim();
    const body = `Text.\n\n\`\`\`\`markdown\n${written.replace(/\n+/g, '\n')}\n\`\`\`\`\n\nMore.`;

    expect(render(body, plain).trimEnd()).toBe(`${body}\n\n${written}`);
  });

  it('should add the whole section for a part, and only once', () => {
    const first = render(withOne, { one, two });
    const second = render(first, { one, two });

    expect(count(first, '### Example: one')).toBe(2);
    expect(count(first, '### Example: two')).toBe(1);
    expect(second.trimEnd()).toBe(first.trimEnd());
  });

  const formatters = FormatterRegistry.list().filter((name) =>
    render('Text.', { one }, FormatterRegistry.get(name)!).includes('## Examples')
  );

  it('should cover the formatters with their own skill files', () => {
    expect(formatters).toEqual(expect.arrayContaining(['claude', 'codex', 'factory', 'github']));
  });

  it.each(formatters)('should be stable for %s', (name) => {
    const formatter = FormatterRegistry.get(name)!;

    const again = render(render('Text.', { one, two }, formatter), { one, two }, formatter);

    expect(count(again, '## Examples')).toBe(1);
  });
});

describe('copies of the examples at the end of a body', () => {
  const examples = {
    one: { input: 'a', output: 'b', description: 'Uses snake_case' },
    two: { input: 'if x:\n    y', output: '```\ne\n```' },
  };
  const shapes: Record<string, string> = {
    'a paragraph': 'Body.',
    'a dash list under a text line': 'Rules:\n- a\n- b',
    'a star list under a text line': 'Rules:\n* a\n* b',
    'a numbered list under a text line': 'Rules:\n1. a\n2. b',
    'a dash list with a blank line': 'Rules:\n\n- a\n- b',
    'a numbered list with a blank line': 'Rules:\n\n1. a\n2. b',
    'text under a heading': '# Title\nText.',
    'a list under a heading': '# Title\n- a',
    'a heading with a blank line': '# Title\n\nText.',
    'a fence under a text line': 'Run:\n```bash\nls\n```',
    'a fence with a blank line': 'Run:\n\n```bash\nls\n```',
    'a star list': '* a\n* b',
    'a plus list': '+ a\n+ b',
    'a list with parentheses': '1) a\n2) b',
    'a dash list': '- a\n- b',
    'an ordered list': '1. a\n2. b',
    snake_case: 'Use my_var_name here.',
    'a dunder name': 'See __init__ first.',
    'star italics': 'An *important* point.',
    'underscore italics': 'An _important_ point.',
    bold: 'An **important** point.',
    'inline code': 'Run `my_var`.',
    'an unaligned table': '|a|bbbb|\n|-|-|\n|cc|d|',
    'an aligned table': '| a   | b   |\n| --- | --- |\n| c   | d   |',
    'a list nested by four spaces': '- a\n    - b',
    'a list nested by two spaces': '- a\n  - b',
    'repeated spaces': 'Text with   spaces.',
    'a hard line break': 'One.  \nTwo.',
    'blank lines': 'One.\n\n\n\nTwo.',
    'a quote': '> a\nb',
    'indented code': 'Text.\n\n    code()',
    'an own examples heading': '## Examples\n\nOwn.',
    'no content': '',
    'a table with long cells':
      '| a | b |\n|---|---|\n| a very long cell which goes on and on and on | d |',
    'a horizontal rule': 'One.\n***\nTwo.',
    'a setext heading': 'Title\n=====\nText.',
    'an escaped slot': 'Write \\{{name}} here.',
  };

  const body = (content: string): string => render(content, examples).trimEnd();
  const sections = (text: string): number =>
    text.split('\n').filter((line) => line === '### Example: two').length;

  it.each(Object.entries(shapes))('should keep one copy with %s', (_shape, content) => {
    const first = body(content);
    const second = body(first);
    const section = first.slice(first.lastIndexOf('## Examples'));
    const grown = body(`${first}\n\n${section}\n\n${section}`);

    expect(sections(first)).toBe(1);
    expect(sections(second)).toBe(1);
    expect(body(second)).toBe(second);
    expect(sections(grown)).toBe(1);
  });

  it.each([
    ['indentation', '    y', '  y'],
    ['spaces between words', 'a  b', 'a b'],
  ])('should add an example which changed only in its %s', (_change, before, after) => {
    const example = (line: string): Record<string, Value> => ({
      one: { input: `if x:\n${line}`, output: 'o' },
    });
    const first = render('Body.', example(before));

    const second = render(first, example(after));

    expect(second).toContain(`if x:\n${after}`);
    expect(render(second, example(after)).trimEnd()).toBe(second.trimEnd());
  });

  it.each([
    ['an underscore in a word', { description: 'Use foo_bar' }, { description: 'Use foobar' }],
    [
      'a backslash of a path',
      { description: String.raw`Read C:\temp` },
      { description: 'Read C:temp' },
    ],
    ['a star in a word', { description: 'Run a*b' }, { description: 'Run ab' }],
    ['emphasis', { description: 'Use *it*' }, { description: 'Use it' }],
    ['the number of a list item', { description: '1. Run' }, { description: '2. Run' }],
    ['the indentation of the input', { input: 'if x:\ny' }, { input: 'if x:\n    y' }],
  ])('should add a changed example with text after the old one: %s', (_name, before, after) => {
    const example = (fields: Record<string, Value>): Record<string, Value> => ({
      one: { input: 'a', output: 'b', ...fields },
    });
    const old = `${render('Body.', example(before)).trimEnd()}\n\n## Rules\n\nStay short.`;

    const first = render(old, example(after)).trimEnd();

    expect(first.startsWith(old)).toBe(true);
    expect(first.slice(old.length)).toContain(Object.values(after)[0]);
    expect(render(first, example(after)).trimEnd()).toBe(first);
  });

  it.each([
    ['1) Use __it__', '1. Use **it**'],
    ['+ Use snake_case', '- Use snake_case'],
    ['* Use 2 * 3', '- Use 2 \\* 3'],
    ['_not closed', String.raw`\_not closed`],
  ])('should take %j for %j, which Prettier writes', (description, written) => {
    const example = { one: { input: 'a', output: 'b', description } };
    const old = `${render('Body.', example).trimEnd()}\n\n## Rules\n\nStay short.`;
    const rewritten = old.replace(description, written);

    expect(rewritten).not.toBe(old);
    expect(render(rewritten, example).trimEnd()).toBe(rewritten);
  });

  it('should leave a file which Prettier rewrote', () => {
    const example = { one: { input: 'a', output: 'b', description: '1) Use *it* and __that__' } };
    const rewritten = render('Body.', example)
      .replace('1) Use *it* and __that__', '1. Use _it_ and\n   **that**')
      .trimEnd();

    expect(render(rewritten, example).trimEnd()).toBe(rewritten);
  });

  it('should take off copies which lost the indentation of an example', () => {
    const first = body('Body.');
    const flat = first.slice(first.indexOf('## Examples')).replace('    y', 'y');

    const grown = body(`Body.\n\n${flat}\n\n${flat}`);

    expect(grown).toBe(first);
  });
});
