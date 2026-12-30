import { describe, expect, it, vi } from 'vitest';
import { warnAboutReplacedShortcuts, type Block, type TextContent, type Value } from '../index.js';

const LOC = { file: 'project.prs', line: 1, column: 1, offset: 0 };
const EXTEND_LOC = { file: 'project.prs', line: 7, column: 1, offset: 90 };
const TEXT: TextContent = { type: 'TextContent', value: 'Deploy.', loc: LOC };

function block(name: string, properties: Record<string, Value>): Block {
  return {
    type: 'Block',
    name,
    content: { type: 'ObjectContent', properties, loc: LOC },
    loc: LOC,
  };
}

function warnings(before: Block, after: Block): unknown[] {
  const logger = { warn: vi.fn() };
  warnAboutReplacedShortcuts(before, after, EXTEND_LOC, logger);
  return logger.warn.mock.calls.flat();
}

describe('warnAboutReplacedShortcuts', () => {
  const mixed: Value = { type: 'MixedContent', text: TEXT, properties: { a: 'b' }, loc: LOC };

  it.each<[string, Value, Value]>([
    ['shortcuts', { content: 'Old' }, 'New'],
    ['commands', { content: 'Old' }, TEXT],
    ['shortcuts', mixed, TEXT],
  ])('names the shortcut of @%s and the place of the @extend', (name, old, text) => {
    expect(warnings(block(name, { deploy: old }), block(name, { deploy: text }))).toEqual([
      '@extend at project.prs:7 replaces the fields of shortcut "deploy" with a text.',
    ]);
  });

  it('reads the entries of a block with a text of its own', () => {
    const before = block('shortcuts', {});
    before.content = {
      type: 'MixedContent',
      text: TEXT,
      properties: { deploy: { content: 'Old' } },
      loc: LOC,
    };

    expect(warnings(before, block('shortcuts', { deploy: 'New' }))).toHaveLength(1);
  });

  it.each<[string, Value, Value]>([
    ['a text before', 'Old', 'New'],
    ['a text node before', TEXT, 'New'],
    ['a list before', ['Old'], 'New'],
    ['null before', null, 'New'],
    ['fields after', { content: 'Old' }, { content: 'New' }],
  ])('is silent for %s', (_name, old, now) => {
    expect(warnings(block('shortcuts', { a: old }), block('shortcuts', { a: now }))).toEqual([]);
  });

  it('is silent for other blocks', () => {
    const before = block('standards', { a: { content: 'Old' } });

    expect(warnings(before, block('standards', { a: 'New' }))).toEqual([]);
  });

  it('is silent for a block with only a text', () => {
    const before = block('shortcuts', {});
    before.content = TEXT;

    expect(warnings(before, block('shortcuts', { a: 'New' }))).toEqual([]);
  });

  it('needs no logger', () => {
    const before = block('shortcuts', { a: { content: 'Old' } });

    expect(() =>
      warnAboutReplacedShortcuts(before, block('shortcuts', { a: 'New' }), EXTEND_LOC)
    ).not.toThrow();
  });
});
