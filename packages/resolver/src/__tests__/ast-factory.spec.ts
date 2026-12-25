import { describe, it, expect } from 'vitest';
import { TEXT_PARTS } from '@promptscript/core';
import type { ObjectContent, TextContent } from '@promptscript/core';
import {
  bodyLoc,
  makeBlock,
  makeObjectContent,
  makeTextContent,
  VIRTUAL_LOC,
} from '../ast-factory.js';

describe('VIRTUAL_LOC', () => {
  it('has line: 1 and column: 1', () => {
    expect(VIRTUAL_LOC.line).toBe(1);
    expect(VIRTUAL_LOC.column).toBe(1);
  });

  it('has a non-empty file string', () => {
    expect(typeof VIRTUAL_LOC.file).toBe('string');
    expect(VIRTUAL_LOC.file.length).toBeGreaterThan(0);
  });
});

describe('makeObjectContent', () => {
  it('creates ObjectContent with correct type', () => {
    // Arrange
    const properties = { key: 'value' };

    // Act
    const result = makeObjectContent(properties);

    // Assert
    expect(result.type).toBe('ObjectContent');
  });

  it('creates ObjectContent with given properties', () => {
    // Arrange
    const properties = { name: 'hello', count: 42 };

    // Act
    const result = makeObjectContent(properties);

    // Assert
    expect(result.properties).toEqual(properties);
  });

  it('attaches a loc', () => {
    // Arrange / Act
    const result = makeObjectContent({});

    // Assert
    expect(result.loc).toBeDefined();
    expect(result.loc.line).toBe(1);
    expect(result.loc.column).toBe(1);
  });
});

describe('makeTextContent', () => {
  it('creates TextContent with given value', () => {
    // Arrange / Act
    const result = makeTextContent('hello world');

    // Assert
    expect(result.type).toBe('TextContent');
    expect(result.value).toBe('hello world');
  });

  it('uses VIRTUAL_LOC when no file is provided', () => {
    // Arrange / Act
    const result = makeTextContent('some text');

    // Assert
    expect(result.loc).toEqual(VIRTUAL_LOC);
  });

  it('uses file-based loc when file is provided', () => {
    // Arrange
    const file = '/some/path/to/file.md';

    // Act
    const result: TextContent = makeTextContent('content', file);

    // Assert
    expect(result.loc.file).toBe(file);
    expect(result.loc.line).toBe(1);
    expect(result.loc.column).toBe(1);
  });

  it('file-based loc is distinct from VIRTUAL_LOC when file is given', () => {
    // Arrange / Act
    const result = makeTextContent('content', '/some/file.md');

    // Assert
    expect(result.loc).not.toEqual(VIRTUAL_LOC);
  });
});

describe('makeBlock', () => {
  it('creates Block with correct type', () => {
    // Arrange
    const content: ObjectContent = makeObjectContent({});

    // Act
    const result = makeBlock('skills', content);

    // Assert
    expect(result.type).toBe('Block');
  });

  it('creates Block with given name', () => {
    // Arrange
    const content: ObjectContent = makeObjectContent({});

    // Act
    const result = makeBlock('context', content);

    // Assert
    expect(result.name).toBe('context');
  });

  it('creates Block with given content', () => {
    // Arrange
    const content: ObjectContent = makeObjectContent({ foo: 'bar' });

    // Act
    const result = makeBlock('identity', content);

    // Assert
    expect(result.content).toBe(content);
  });

  it('creates Block with TextContent', () => {
    // Arrange
    const content: TextContent = makeTextContent('some text');

    // Act
    const result = makeBlock('context', content);

    // Assert
    expect(result.type).toBe('Block');
    expect(result.content.type).toBe('TextContent');
  });

  it('attaches a loc', () => {
    // Arrange / Act
    const result = makeBlock('identity', makeObjectContent({}));

    // Assert
    expect(result.loc).toBeDefined();
    expect(result.loc.line).toBe(1);
    expect(result.loc.column).toBe(1);
  });
});

describe('bodyLoc', () => {
  const frontmatter = ['---', 'name: a', '---', '', 'Body.', ''];

  it.each([
    ['after frontmatter', frontmatter.join('\n'), { line: 5, column: 1 }],
    ['after CRLF frontmatter', frontmatter.join('\r\n'), { line: 5, column: 1 }],
    ['without frontmatter', 'Body.\n', { line: 1, column: 1 }],
    ['after a byte order mark', '\uFEFFBody.', { line: 1, column: 1 }],
    ['after a marker line', '<!-- x -->\nBody.', { line: 2, column: 1 }],
  ])('locates the body %s', (_name, source, expected) => {
    expect(bodyLoc(source, 'Body.', 'a.md')).toEqual({ file: 'a.md', ...expected });
  });

  it('keeps the line when the body is not verbatim', () => {
    const source = '---\r\nname: a\r\n---\r\nOne.\r\nTwo.\r\n';

    expect(bodyLoc(source, 'One.\nTwo.', 'a.md')).toEqual({ file: 'a.md', line: 4, column: 1 });
  });

  it.each([
    ['spaces', '---\nname: a\n---\n\n    One.\n        Two.\n', 'One.\n    Two.', 5],
    ['CRLF', '---\r\nname: a\r\n---\r\n\r\n    One.\r\n        Two.\r\n', 'One.\r\n    Two.', 5],
    ['a byte order mark', '\uFEFF    One.\n        Two.\n', 'One.\n    Two.', 1],
  ])('gives the written column of a body which lost its indentation, with %s', (...row) => {
    const [, source, body, line] = row;

    expect(bodyLoc(source, body, 'a.md')).toMatchObject({ file: 'a.md', line, column: 5 });
  });

  it('keeps the line when the lines of the body are not those of the source', () => {
    const source = '---\nname: a\n---\n\n    One.\n    Two.\n';

    expect(bodyLoc(source, 'One.\nChanged.', 'a.md')).toEqual({ file: 'a.md', line: 5, column: 1 });
  });

  it('is used by makeTextContent when the source is given', () => {
    expect(makeTextContent('Body.', 'a.md', frontmatter.join('\n')).loc.line).toBe(5);
  });

  it.each([
    [
      'the tab behind a marker',
      '  -\tText',
      '- Text',
      3,
      [
        [0, 0, 2],
        [1, 1, 1],
      ],
    ],
    [
      'every tab behind two markers',
      '  -\t1.\tText',
      '- 1.  Text',
      3,
      [
        [0, 0, 2],
        [1, 1, 1],
        [4, 2, 1],
      ],
    ],
    [
      'a no-break space behind a tab',
      '  -\t\u00A0a\n  \t\u00A0\n  b',
      '- \u00A0a\n\nb',
      3,
      [
        [0, 0, 2],
        [1, 1, 1],
        [5, 0, 4],
        [6, 0, 2],
      ],
    ],
    [
      'a no-break space at the start and the end of the text',
      '  \u00A0a\n  b\u00A0',
      'a\nb',
      4,
      [
        [0, 0, 3],
        [2, 0, 2],
      ],
    ],
    [
      'a zero width no-break space at the start of the text',
      '  \uFEFF- a\n  - b',
      '- a\n- b',
      3,
      [
        [0, 0, 2],
        [4, 0, 2],
      ],
    ],
    [
      'a zero width no-break space behind a tab',
      '  -\t\uFEFFx',
      '- \uFEFFx',
      3,
      [
        [0, 0, 2],
        [1, 1, 1],
      ],
    ],
    [
      'a tab in the first line only',
      '-\ta\n-\tb',
      '- a\n- b',
      1,
      [
        [1, 1, 1],
        [5, 1, 1],
      ],
    ],
  ])('should keep the words outside the edits, for %s', (_name, source, body, column, edits) => {
    const loc = bodyLoc(source, body, 'a.md');

    expect(loc.column).toBe(column);
    expect(loc[TEXT_PARTS]?.[0]?.from?.edits).toEqual(
      edits.map(([at, length, sourceLength]) => ({ at, length, sourceLength }))
    );
  });
});
