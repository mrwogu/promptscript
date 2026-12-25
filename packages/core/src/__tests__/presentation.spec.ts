import { describe, expect, it } from 'vitest';
import type { BlockEntry, SourceLocation } from '../types/index.js';
import { normalizeLegacyHeadingEntries } from '../presentation.js';

const LOC: SourceLocation = { file: 'presentation.prs', line: 3, column: 3, offset: 42 };

describe('presentation metadata', () => {
  it('preserves legacy headings before syntax 1.5.0', () => {
    const entries: BlockEntry[] = [
      {
        type: 'TextEntry',
        text: '## Project Rules\nKeep the body.',
        loc: LOC,
      },
    ];

    expect(normalizeLegacyHeadingEntries('identity', entries, '1.4.0')).toBe(entries);
  });

  it('ignores blocks without text entries', () => {
    const entries: BlockEntry[] = [];

    expect(normalizeLegacyHeadingEntries('identity', entries, '1.5.0')).toBe(entries);
  });

  it.each(['Plain body text.', '##Missing separator'])('ignores non-heading text: %s', (text) => {
    const entries: BlockEntry[] = [{ type: 'TextEntry', text, loc: LOC }];

    expect(normalizeLegacyHeadingEntries('identity', entries, '1.5.0')).toBe(entries);
  });

  it.each([1, 2, 3])('promotes a heading with an indent of %i spaces', (indent) => {
    const text = `${' '.repeat(indent)}## Rules\nText.`;

    const normalized = normalizeLegacyHeadingEntries(
      'identity',
      [{ type: 'TextEntry', text, loc: LOC }],
      '1.5.0'
    );

    expect(normalized).toMatchObject([
      { type: 'PresentationEntry', title: 'Rules', source: 'legacy' },
      { type: 'TextEntry', text: 'Text.', loc: { line: 4, column: 1, offset: 42 + indent + 9 } },
    ]);
  });

  it.each(['    ## Rules\nText.', '\t## Rules\nText.'])('reads %j as code', (text) => {
    const entries: BlockEntry[] = [{ type: 'TextEntry', text, loc: LOC }];

    expect(normalizeLegacyHeadingEntries('identity', entries, '1.5.0')).toBe(entries);
  });

  it('normalizes tab-separated legacy headings with CRLF endings', () => {
    const entries: BlockEntry[] = [
      {
        type: 'TextEntry',
        text: '##\tProject Rules\r\nKeep the body.',
        loc: LOC,
      },
    ];

    const normalized = normalizeLegacyHeadingEntries('identity', entries, '1.5.0');

    expect(normalized).toMatchObject([
      {
        type: 'PresentationEntry',
        title: 'Project Rules',
        source: 'legacy',
      },
      {
        type: 'TextEntry',
        text: 'Keep the body.',
      },
    ]);
  });

  it('keeps the heading in the text when the block has an explicit @header', () => {
    const entries: BlockEntry[] = [
      {
        type: 'PresentationEntry',
        title: 'Background',
        source: 'explicit',
        loc: LOC,
        titleLoc: LOC,
      },
      { type: 'TextEntry', text: '## A\nText a.', loc: LOC },
    ];

    expect(normalizeLegacyHeadingEntries('context', entries, '1.5.0')).toBe(entries);
  });

  it('still promotes the heading when @header names another section', () => {
    const entries: BlockEntry[] = [
      {
        type: 'PresentationEntry',
        sectionId: 'architecture',
        sectionLoc: LOC,
        title: 'Design',
        source: 'explicit',
        loc: LOC,
        titleLoc: LOC,
      },
      { type: 'TextEntry', text: '## A\nText a.', loc: LOC },
    ];

    expect(normalizeLegacyHeadingEntries('context', entries, '1.5.0')).toMatchObject([
      { type: 'PresentationEntry', title: 'Design', source: 'explicit' },
      { type: 'PresentationEntry', title: 'A', source: 'legacy' },
      { type: 'TextEntry', text: 'Text a.' },
    ]);
  });

  it('ignores whitespace-only headings in linear time', () => {
    const entries: BlockEntry[] = [
      {
        type: 'TextEntry',
        text: `##\t${'\t\t'.repeat(10_000)}`,
        loc: LOC,
      },
    ];

    expect(normalizeLegacyHeadingEntries('identity', entries, '1.5.0')).toBe(entries);
  });
});

describe('legacy heading remainder location', () => {
  it('moves the text location past the heading', () => {
    const entries: BlockEntry[] = [{ type: 'TextEntry', text: '## A\n\nText a.', loc: LOC }];

    const [heading, text] = normalizeLegacyHeadingEntries('identity', entries, '1.5.0');

    expect(heading).toMatchObject({ titleLoc: LOC });
    expect(text).toMatchObject({
      text: '\nText a.',
      loc: { file: LOC.file, line: 4, column: 1, offset: 47 },
    });
  });
});
describe('legacy heading remainder edge cases', () => {
  it('leaves no text entry when the heading is the whole text', () => {
    const entries: BlockEntry[] = [{ type: 'TextEntry', text: '## A', loc: LOC }];

    const normalized = normalizeLegacyHeadingEntries('identity', entries, '1.5.0');

    expect(normalized.map((entry) => entry.type)).toEqual(['PresentationEntry']);
  });

  it('adds no offset to a location that has none', () => {
    const loc: SourceLocation = { file: 'a.prs', line: 1, column: 1 };
    const entries: BlockEntry[] = [{ type: 'TextEntry', text: '## A\nText a.', loc }];

    const [, text] = normalizeLegacyHeadingEntries('identity', entries, '1.5.0');

    expect(text?.loc).toStrictEqual({ file: 'a.prs', line: 2, column: 1 });
  });
});
