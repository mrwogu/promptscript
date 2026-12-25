import { describe, expect, it } from 'vitest';
import {
  endsInBlock,
  isParagraph,
  ownLine,
  startsBelowMarker,
  startsWithLevel,
} from '../block-start.js';
import { listItem } from '../list-item.js';
import { blockText, labelled } from '../node-text.js';

/** One example per line, `name: "text"`, with the text as in JSON. */
function examples(lines: string): [string, string][] {
  return lines
    .trim()
    .split('\n')
    .map((line) => {
      const at = line.indexOf(': ');
      return [line.slice(0, at).trim(), JSON.parse(line.slice(at + 2)) as string];
    });
}

describe('ownLine', () => {
  it.each(
    examples(String.raw`
    a heading: "## Rules\nText."
    a heading without text: "#\nText."
    a quote: "> a\n> b"
    a thematic break of stars: "***\nText."
    a thematic break with spaces: "- - -\nText."
    a block tag: "<div>\n**a**\n</div>"
    a block tag with an attribute: "<details open>\na\n</details>"
    an empty block tag: "<hr/>\nText."
    raw HTML: "<pre>\na\n\nb\n</pre>"
    a comment over more lines: "<!-- a\n\nb -->"
    a processing instruction over more lines: "<?a\n\nb ?>"
    character data over more lines: "<![CDATA[\n\nb ]]>"
    `)
  )('starts %s on the next line', (_name, text) => {
    expect(ownLine(text)).toBe('\n');
  });

  it.each(
    examples(String.raw`
    a table: "| a | b |\n| --- | :-: |\n| c | d |"
    a table without outer pipes: "a | b\n--- | ---\nc | d"
    a table with a pipe in a cell: "| a \\| b |\n| --- |"
    an underlined heading: "Rules\n=====\nText."
    a heading of two lines: "Rules\nand more\n---\nText."
    a heading with a number: "Rules\n3. of all\n---"
    a thematic break of dashes: "---\nText."
    an empty list item: "-\n  a\n- b"
    an empty numbered item: "1.\n   a"
    a link reference: "[a]: https://a.example\nSee [a]."
    a link reference with a title: "[the docs]: ./docs \"Docs\"\nSee."
    a link reference in angle brackets: "[a]: <docs/a.md> 'A'\nSee."
    a link reference with an escaped bracket: "[a\\]b]: https://a.example\nSee."
    a link reference to an address: "[mail]: mailto:a@b.example\nWrite."
    a link reference to a file which is used: "[Docs]: docs/a.md\nSee [text][docs]."
    two link references: "[a]: /a\n[b]: b.md\nSee [b]."
    a footnote: "[^1]: Note.\n\nSee[^1]."
    a list which counts from two: "2. a\n3. b"
    a list with a number of nine digits: "123456789. a\nb"
    `)
  )('starts %s below a blank line', (_name, text) => {
    expect(ownLine(text)).toBe('\n\n');
  });

  it.each(
    examples(String.raw`
    prose: "Text.\nMore."
    a number of ten digits: "1234567890. release\nMore."
    a label in brackets: "[Format]: json\nMore."
    a label in brackets before prose: "[Path]: ./src is the source\nMore."
    a version in brackets: "[Version]: 1.2.3\nUse it."
    a time in brackets: "[Time]: 12:30\nBe there."
    an issue in brackets: "[Issue]: #12\nFix it."
    a media type in brackets: "[Format]: application/json\nSend it."
    a version below a link reference: "[a]: /a\n[Version]: 1.2.3\nUse it."
    a version which is written twice: "[Version]: 1.2.3\n\n[Version]: 1.2.4"
    empty brackets: "[ ]: ./src\nMore."
    a link reference on one line: "[a]: https://a.example"
    a hash in prose: "#1 is first.\nMore."
    pipes in prose: "a | b\nc | d"
    a row with another count of cells: "a | b\n--- | --- | ---"
    dashes behind a blank line: "Text.\n\n---\nMore."
    dashes behind a list: "Text.\n- a\n---"
    dashes which are indented code or text: "Text.\n    ---"
    an inline tag: "<b>Text</b> here.\nMore."
    another tag: "<rules>\nText.\n</rules>"
    a tag with a block tag as its prefix: "<diver>\nText."
    a comment on one line: "<!-- a -->\nText."
    a comment with another end: "<!-- a --!>\nText."
    raw HTML on one line: "<pre>a</pre>\nText."
    a heading on one line: "## Rules"
    a quote on one line: "> 5"
    a thematic break on one line: "---"
    `)
  )('leaves %s behind the label', (_name, text) => {
    expect(ownLine(text)).toBeUndefined();
  });
});

describe('a line in brackets whose label is used', () => {
  it.each([
    '[Version]: 1.2.3\nSee [version].',
    '[Version]: 1.2.3\nSee [version][].',
    '[Version]: 1.2.3\nSee [the text][version].',
    '[Version]: 1.2.3\nSee ![version].',
    '[The version]: 1.2.3\nSee [ the\nversion ].',
  ])('starts below the label of the field for %j', (text) => {
    expect(ownLine(text)).toBe('\n\n');
  });

  it('is read in a text with very many lines', { timeout: 60_000 }, () => {
    const lines = Array.from({ length: 40_000 }, (_, index) => `[v${index}]: 1.${index}`);
    const uses = lines.map((_, index) => `See [v${index}].`);

    expect(ownLine([...lines, ...uses].join('\n'))).toBe('\n\n');
  });

  it.each([
    '[Version]: 1.2.3\nRun `[version]`.',
    '[Version]: 1.2.3\nRun ``[version] ` a``.',
    '[Version]: 1.2.3\nA lone `.\n\nRun `[version]`.',
    '[Version]: 1.2.3\nSee [version](https://a.example).',
    '[Version]: 1.2.3\nSee [a](b[version]).',
    '[Version]: 1.2.3\nNew, [Version]: 1.2.4',
    '[Version]: 1.2.3\nSee ![version](a.png).',
    '[Version]: 1.2.3\nSee [version][docs].',
    '[Version]: 1.2.3\nSee [version][`docs`].',
    String.raw`[Version]: 1.2.3${'\n'}See \[version].`,
    '[Version]: 1.2.3\n```\n[version]\n```',
    '[Version]: 1.2.3\n    [version]',
    '[Version]: 1.2.3\n<pre>\n[version]\n</pre>',
    '[Version]: 1.2.3\n[Version]: 1.2.4\nSee [version].',
    '[Version]: 1.2.3\n[Time]: 12:30\nSee [version].',
  ])('stays behind it for %j', (text) => {
    expect(ownLine(text)).toBeUndefined();
  });
});

describe('isParagraph', () => {
  it.each(['a', '- a', 'a\nb', 'a\n2. b', '<b>a</b>\nb'])('is true for %j', (text) => {
    expect(isParagraph(text)).toBe(true);
  });

  it.each(['- a\n- b', 'a\n\nb', 'a\n- b', 'a\n===', 'a\nb | c\n- | -', '```\na\n```'])(
    'is false for %j',
    (text) => {
      expect(isParagraph(text)).toBe(false);
    }
  );
});

describe('a named field which starts with a block', () => {
  it.each([
    ['## Rules\nText.', 'L:\n## Rules\nText.'],
    ['---\nText.', 'L:\n\n---\nText.'],
    ['a | b\n--- | ---', 'L:\n\na | b\n--- | ---'],
  ])('writes %j below the label', (text, expected) => {
    expect(labelled('L', text)).toBe(expected);
  });
});

describe('startsWithLevel', () => {
  it.each(['  - a\n- b', '  -\n    a\nb', '  ```\n  a\n  ```\nb', '    a;\nb'])(
    'is true for %j',
    (text) => {
      expect(startsWithLevel(text)).toBe(true);
      expect(blockText(text)).toBe(text);
    }
  );

  it.each(['  ## a\nb', '  > a\nb', '  | a |\n| - |', '  - a', '  a\nb'])(
    'is false for %j, which loses its indentation',
    (text) => {
      expect(startsWithLevel(text)).toBe(false);
      expect(blockText(text)).toBe(text.trim());
    }
  );
});

describe('a list item which starts with dashes', () => {
  it.each([
    ['---\nText.', '-\n  ---\n  Text.'],
    ['- - -\nText.', '-\n  - - -\n  Text.'],
    ['---', '-\n  ---'],
  ])('keeps the thematic break %j in the item', (text, expected) => {
    expect(startsBelowMarker(text)).toBe(true);
    expect(listItem(text)).toBe(expected);
  });

  it.each(['-', '-5', '***\nText.', '- a\n- b'])('starts %j behind its marker', (text) => {
    expect(startsBelowMarker(text)).toBe(false);
  });
});

describe('endsInBlock', () => {
  it.each(
    examples(String.raw`
    a quote: "Text.\n> a"
    a list: "- a\n- b"
    a numbered list: "1. a\n2. b"
    a numbered list below prose: "Text:\n1. a\n2. b"
    a list which counts from two: "Text:\n\n2. a"
    more lines of an item: "- a\n  more"
    an empty item: "- a\n-"
    a heading: "Text.\n\n## Rules"
    a heading without text: "Text.\n#"
    an underlined heading: "Text.\n\nRules\n==="
    a thematic break: "Text.\n\n* * *"
    a table: "Text.\n\n| a | b |\n| --- | --- |\n| c | d |"
    a block tag: "<div>\na\n</div>"
    text in a block tag: "<div>\na"
    another tag on a line of its own: "Text.\n\n<rules>\na\n</rules>"
    raw HTML with a blank line: "<!-- a\n\nb -->"
    indented code: "Text.\n\n    a;\n    b;"
    a quote with CRLF: "> a\r\n> b\r"
    `)
  )('is true for %s', (_name, text) => {
    expect(endsInBlock(text)).toBe(true);
  });

  it.each(
    examples(String.raw`
    prose: "Text.\nMore."
    text below a quote: "> a\n\nText."
    a line of a quote without its mark: "> a\nText."
    text below a list: "- a\n- b\nText."
    text below a block tag: "<div>\n</div>\n\nText."
    text below a heading: "# Rules\nText."
    text below a fence: "~~~html\n<div>\n~~~\nText."
    a fence: "~~~\na\n~~~"
    a number that starts a line of prose: "It is release\n14. of all"
    an arrow: "a\nb --> c"
    deeper prose: "Text.\n    more"
    another tag which can stand behind text: "<rules>\na\n</rules>"
    another tag in prose: "Text.\n\n<b>a</b> b"
    no text: ""
    a blank last line: "- a\n"
    `)
  )('is false for %s', (_name, text) => {
    expect(endsInBlock(text)).toBe(false);
  });
});
