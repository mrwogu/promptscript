import { describe, expect, it } from 'vitest';
import type { TextContent } from '@promptscript/core';
import { parse, parseCanonical } from '../parse.js';
import { printProgram } from '../printer.js';

const META = '@meta {\n  id: "t"\n  syntax: "1.5.0"\n}\n\n';

function textOf(source: string, options: { interpolateEnv?: boolean } = {}): TextContent {
  const { ast, errors } = parse(source, { filename: 't.prs', ...options });
  expect(errors).toEqual([]);
  const content = ast!.blocks[0]!.content;
  if (content.type !== 'TextContent') throw new Error(`Got ${content.type}`);
  return content;
}

const block = (body: string, fence = '"""'): string =>
  `${META}@context {\n  ${fence}${body}${fence}\n}\n`;
const valueOf = (body: string, fence?: string): string => textOf(block(body, fence)).value;

describe('indent of a text block', () => {
  it.each([
    [
      'code before text',
      '\n        let c;\n        let d;\n\n    Text.\n  ',
      '    let c;\n    let d;\n\nText.',
    ],
    ['text without a common indent', '\n    let c;\nText.\n', '    let c;\nText.'],
    [
      'blank lines before the code',
      '\n\n   \n        let c;\n\n    Text.\n  ',
      '    let c;\n\nText.',
    ],
    ['a nested first item', '\n      - a\n    - b\n  ', '  - a\n- b'],
    ['tabs', '\n\t\t\tlet c;\n\n\t\tText.\n\t', '\tlet c;\n\nText.'],
    ['a tab after common spaces', '\n    \tlet c;\n\n    Text.\n  ', '\tlet c;\n\nText.'],
    ['a prompt variable', '\n        {{code}}\n\n    Text.\n  ', '    {{code}}\n\nText.'],
  ])('keeps the extra indent of the first line for %s', (_name, body, expected) => {
    expect(valueOf(body)).toBe(expected);
  });

  it.each([
    ['all lines have the same indent', '\n    let c;\n    let d;\n  ', 'let c;\nlet d;'],
    ['the block has one line', '\n        let c;\n  ', 'let c;'],
    [
      'the text starts behind the quotes',
      '    First\n      second\n    third\n  ',
      'First\n  second\nthird',
    ],
    ['the text is on the line of the quotes', '    First    ', 'First'],
    ['a tab stands above spaces', '\n\t\tFirst\n Second\n', 'First\nSecond'],
    ['spaces stand above a tab', '\n        First\n\tSecond\n', 'First\nSecond'],
    ['a byte order mark comes first', '\n    \uFEFF# Title\n\n    Text.\n  ', '# Title\n\nText.'],
    ['a no-break space comes first', '\n    \u00A0Title\n\n    Text.\n  ', 'Title\n\nText.'],
    ['the block is empty', '', ''],
    ['the block is blank', '\n   \n\t\n  ', ''],
  ])('adds no indent when %s', (_name, body, expected) => {
    expect(valueOf(body)).toBe(expected);
  });

  it('keeps the indent with CRLF endings', () => {
    const source = block('\n\n        let c;\n\n    Text.\n  ').replaceAll('\n', '\r\n');

    expect(textOf(source).value.replaceAll('\r', '')).toBe('    let c;\n\nText.');
  });

  it('keeps the indent inside a long fence', () => {
    expect(valueOf('\n        a = """b"""\n\n    Text.\n  ', '""""')).toBe(
      '    a = """b"""\n\nText.'
    );
  });

  it('keeps the indent of a field value', () => {
    const { ast } = parse(`${META}@context {\n  code: """\n        a\n\n    Text.\n  """\n}\n`);

    expect(ast?.blocks[0]?.content).toMatchObject({
      properties: { code: { value: '    a\n\nText.' } },
    });
  });

  it('keeps the indent before an environment variable', () => {
    process.env['PRS_INDENT_TEST'] = 'let c;';
    try {
      const source = block('\n        ${PRS_INDENT_TEST}\n\n    Text.\n  ');

      expect(textOf(source, { interpolateEnv: true }).value).toBe('    let c;\n\nText.');
    } finally {
      delete process.env['PRS_INDENT_TEST'];
    }
  });

  it.each([
    ['\n        let c;\n\n    Text.\n  ', 8, 5],
    ['\n\n    Text.\n        let c;\n  ', 9, 5],
    ['\n    \tlet c;\n\n    Text.\n  ', 8, 5],
    ['\n    let c;\nText.\n', 8, 1],
    ['    Text.', 7, 10],
  ])('locates the first character of the value of %j', (body, line, column) => {
    const source = block(body);
    const { value, loc } = textOf(source);

    expect([loc.line, loc.column]).toEqual([line, column]);
    const [first = ''] = value.split('\n');
    expect(source.indexOf(first, loc.offset ?? 0)).toBe(loc.offset);
    expect(first).not.toBe('');
  });

  it.each([
    '\n        let c;\n\n    Text.\n  ',
    '\n      - a\n    - b\n  ',
    '\n    let c;\nText.\n',
  ])('prints the same value and stays stable for %j', (body) => {
    const source = block(body);
    const format = (text: string): string => printProgram(parseCanonical(text).ast!);

    const once = format(source);

    expect(textOf(once).value).toBe(textOf(source).value);
    expect(format(once)).toBe(once);
  });
});
