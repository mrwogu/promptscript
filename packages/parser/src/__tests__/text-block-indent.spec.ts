import { describe, expect, it } from 'vitest';
import { TEXT_PARTS, type TextContent } from '@promptscript/core';
import { parse, parseCanonical } from '../parse.js';
import { printProgram } from '../printer.js';
import { programKey } from '../program-key.js';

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
    ['a list behind a whole tab, which is code', '\n  \t- a\n\n  Text.\n', '\t- a\n\nText.'],
    ['a tab above spaces', '\n\t\tFirst\n Second\n', '       First\nSecond'],
    ['spaces above a tab', '\n        First\n\tSecond\n', '    First\nSecond'],
    ['text below an item', '\n  - a\n\n\tb\n', '- a\n\n  b'],
    [
      'a fence behind a marker',
      '\n\t   *\t```make\n\t\t\tk0\n\t\t\t```\n',
      '*    ```make\n     k0\n     ```',
    ],
    [
      'a recipe in a list',
      '\n  - a\n\n\t```make\n\tall:\n\t\tgo\n\t```\n',
      '- a\n\n  ```make\n  all:\n  \tgo\n  ```',
    ],
    ['text behind the quotes', 'a\n  - b\n\n\tc\n', 'a\n- b\n\n  c'],
    ['a prompt variable', '\n        {{code}}\n\n    Text.\n  ', '    {{code}}\n\nText.'],
  ])('keeps the columns behind the common indent for %s', (_name, body, expected) => {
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
    ['\n    - a\n      - b\n  c\n', 8, 3],
  ])('locates the first character of the value of %j', (body, line, column) => {
    const source = block(body);
    const { value, loc } = textOf(source);

    expect([loc.line, loc.column]).toEqual([line, column]);
    const [first = ''] = value.split('\n');
    expect(source.indexOf(first, loc.offset ?? 0)).toBe(loc.offset);
    expect(first).not.toBe('');
  });

  it.each([
    ['tabs above spaces', '\n\t\tFirst line\n Second\n', 3],
    ['a space behind a cut tab', '\n\t - First line\n  Second\n', 5],
    ['a tab behind the marker', '\n\t   *\tFirst line\n\t\tSecond\n', 7],
    ['CRLF endings', '\r\n\t- First line\r\n  Second\r\n', 4],
  ])('keeps the way back to the source for %s', (_name, body, column) => {
    const { value, loc } = textOf(block(body));
    const from = loc[TEXT_PARTS]?.[0]?.from;
    const index = value.indexOf('First');

    // White space which was replaced by another number of characters
    const moved = from!.edits
      .filter((edit) => edit.at < index)
      .reduce((sum, edit) => sum + edit.sourceLength - edit.length, index);

    expect(from!.part.text.slice(moved)).toMatch(/^First line/);
    expect([loc.line, loc.column + moved]).toEqual([8, column]);
  });

  it.each([
    '\n        let c;\n\n    Text.\n  ',
    '\n  \t- a\n\n\t  b\n  c\n',
    '\n      - a\n    - b\n  ',
    '\n    let c;\nText.\n',
  ])('prints the same value and stays stable for %j', (body) => {
    const source = block(body);
    const format = (text: string): string => printProgram(parseCanonical(text).ast!);

    const once = format(source);

    expect(textOf(once).value).toBe(textOf(source).value);
    expect(format(once)).toBe(once);
  });

  it.each([
    ['a list below a tab', '- a\n\t- b'],
    ['tabs behind markers', '-\ta\n-\tb'],
    ['a recipe in a list', '- a\n\n\t```make\n\tx:\n\t\tgo\n\t```'],
    ['indented code', 'a\n\n\tcode\tb'],
    ['a deeper first line', '\t- a\n- b'],
  ])('is printed so that the parser reads the same text at every depth for %s', (_name, text) => {
    const lines = (pad: string): string => text.replaceAll(/^(?=.)/gm, pad);
    const sources = [
      block(`\n${lines('    ')}\n  `),
      `${META}@skills {\n  s: {\n    description: "S"\n    content: """\n${lines('        ')}\n    """\n  }\n}\n`,
      `${META}@skills {\n  s: {\n    x: {\n      y: """\n${lines('        ')}\n      """\n    }\n  }\n}\n`,
    ];

    for (const source of sources) {
      const program = parseCanonical(source).ast!;
      const printed = printProgram(program);
      const again = parseCanonical(printed).ast!;

      expect(programKey(again)).toBe(programKey(program));
      expect(printProgram(again)).toBe(printed);
    }
  });
});
