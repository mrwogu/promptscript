import { parseOrThrow } from '@promptscript/parser';
import { describe, expect, it, vi } from 'vitest';
import { applyExtends } from '../extensions.js';

const BASE = `@shortcuts {
  check: { prompt: true content: "Check." }
  plain: "Plain."
  list: ["a"]
  empty: null
  hole: {{who}}
}
`;

const logger = { verbose: vi.fn(), debug: vi.fn(), warn: vi.fn() };

describe('@extend which turns a shortcut into a text', () => {
  it.each([
    ['shortcuts.check { """NOTE""" }', ['check']],
    ['shortcuts { check: """NOTE""" }', ['check']],
    ['shortcuts { check: "NOTE" }', ['check']],
    ['shortcuts.plain { """NOTE""" }', []],
    ['shortcuts.check { description: "Checks" }', []],
    ['shortcuts { list: "NOTE" }', []],
    ['shortcuts { empty: "NOTE" }', []],
    ['shortcuts { hole: "NOTE" }', []],
  ])('warns for @extend %s about %j', (extension, names) => {
    logger.warn.mockClear();

    applyExtends(parseOrThrow(`${BASE}@extend ${extension}`), logger);

    expect(logger.warn.mock.calls.map(([message]) => message)).toEqual(
      names.map((name) =>
        expect.stringContaining(`replaces the fields of shortcut "${name}" with a text.`)
      )
    );
  });
});
