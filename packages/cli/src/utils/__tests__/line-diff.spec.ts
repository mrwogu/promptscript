import { describe, it, expect } from 'vitest';
import { diffLines } from '../line-diff.js';

describe('diffLines', () => {
  it('reports only the inserted line, not every line below it', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'inserted', 'b', 'c'])).toEqual([
      { kind: 'added', line: 'inserted' },
    ]);
  });

  it('reports only the removed line, not every line below it', () => {
    expect(diffLines(['a', 'removed', 'b', 'c'], ['a', 'b', 'c'])).toEqual([
      { kind: 'removed', line: 'removed' },
    ]);
  });

  it('reports a replaced line as a removal followed by an addition', () => {
    expect(diffLines(['a', 'old', 'c'], ['a', 'new', 'c'])).toEqual([
      { kind: 'removed', line: 'old' },
      { kind: 'added', line: 'new' },
    ]);
  });

  it('returns nothing for identical input', () => {
    expect(diffLines(['a', 'b'], ['a', 'b'])).toEqual([]);
  });

  it('handles additions and removals at the edges', () => {
    expect(diffLines(['b'], ['a', 'b', 'c'])).toEqual([
      { kind: 'added', line: 'a' },
      { kind: 'added', line: 'c' },
    ]);
    expect(diffLines(['a', 'b', 'c'], ['b'])).toEqual([
      { kind: 'removed', line: 'a' },
      { kind: 'removed', line: 'c' },
    ]);
  });

  it('handles empty input', () => {
    expect(diffLines([], ['a'])).toEqual([{ kind: 'added', line: 'a' }]);
    expect(diffLines(['a'], [])).toEqual([{ kind: 'removed', line: 'a' }]);
    expect(diffLines([], [])).toEqual([]);
  });

  it('reports only sparse edits in a long file', () => {
    const existing = Array.from({ length: 5000 }, (_, i) => `line ${i}`);
    const added = [...existing];
    added.splice(10, 0, 'inserted near the top');
    added.splice(4990, 1, 'changed near the bottom');
    expect(diffLines(existing, added)).toEqual([
      { kind: 'added', line: 'inserted near the top' },
      { kind: 'removed', line: 'line 4989' },
      { kind: 'added', line: 'changed near the bottom' },
    ]);
  });

  it('falls back to removed then added lines beyond the edit-distance cap', () => {
    const existing = Array.from({ length: 2001 }, (_, i) => `old ${i}`);
    const added = Array.from({ length: 2001 }, (_, i) => `new ${i}`);
    const result = diffLines(existing, added);
    expect(result).toHaveLength(4002);
    expect(result.slice(0, 2001).every((e) => e.kind === 'removed')).toBe(true);
    expect(result.slice(2001).every((e) => e.kind === 'added')).toBe(true);
    expect(new Set(result.map((e) => e.line)).size).toBe(4002);
  });

  it('keeps unchanged lines out of the diff beyond the edit-distance cap', () => {
    const existing = Array.from({ length: 3000 }, (_, i) => `line ${i}`);
    const inserted = Array.from({ length: 2001 }, (_, i) => `inserted ${i}`);
    const added = [...inserted, ...existing.slice(0, -1), 'replaced final line'];
    const result = diffLines(existing, added);
    expect(result).toHaveLength(2003);
    expect(result.slice(0, 2001)).toEqual(inserted.map((line) => ({ kind: 'added', line })));
    expect(result.slice(2001)).toEqual([
      { kind: 'removed', line: 'line 2999' },
      { kind: 'added', line: 'replaced final line' },
    ]);
  });

  it('keeps repeated unchanged lines out of the diff beyond the cap', () => {
    const existing = Array.from({ length: 2001 }, () => ['', 'x']).flat();
    const added = Array.from({ length: 2001 }, () => ['', 'y']).flat();
    const result = diffLines(existing, added);
    expect(result).toHaveLength(4002);
    expect(result.some((e) => e.line === '')).toBe(false);
    expect(result.filter((e) => e.kind === 'removed')).toHaveLength(2001);
    expect(result.filter((e) => e.kind === 'added')).toHaveLength(2001);
  });

  it('pairs an extra repeated line with the occurrence that keeps the unchanged run', () => {
    const run = Array.from({ length: 2001 }, () => 'x');
    const oldTail = Array.from({ length: 2001 }, () => 'old');
    const newTail = Array.from({ length: 2001 }, () => 'new');
    const extraInAdded = diffLines([...run, 'a', ...oldTail], ['a', ...run, 'a', ...newTail]);
    expect(extraInAdded).toHaveLength(4003);
    expect(extraInAdded.some((e) => e.line === 'x')).toBe(false);
    expect(extraInAdded.filter((e) => e.kind === 'added' && e.line === 'a')).toHaveLength(1);
    expect(extraInAdded.filter((e) => e.kind === 'removed' && e.line === 'old')).toHaveLength(2001);
    expect(extraInAdded.filter((e) => e.kind === 'added' && e.line === 'new')).toHaveLength(2001);

    const extraInExisting = diffLines(['a', ...run, 'a', ...oldTail], [...run, 'a', ...newTail]);
    expect(extraInExisting).toHaveLength(4003);
    expect(extraInExisting.some((e) => e.line === 'x')).toBe(false);
    expect(extraInExisting.filter((e) => e.kind === 'removed' && e.line === 'a')).toHaveLength(1);
    expect(extraInExisting.filter((e) => e.kind === 'removed' && e.line === 'old')).toHaveLength(
      2001
    );
    expect(extraInExisting.filter((e) => e.kind === 'added' && e.line === 'new')).toHaveLength(
      2001
    );
  });

  it('appends a child region larger than the argument-spread limit', () => {
    const inserted = Array.from({ length: 200_000 }, (_, i) => `inserted ${i}`);
    const result = diffLines(['anchor', 'old'], [...inserted, 'anchor', 'new']);
    expect(result).toHaveLength(200_002);
    expect(result[0]).toEqual({ kind: 'added', line: 'inserted 0' });
    expect(result.slice(-2)).toEqual([
      { kind: 'removed', line: 'old' },
      { kind: 'added', line: 'new' },
    ]);
  });

  it('keeps repeated lines matched by position in the sequence', () => {
    expect(diffLines(['x', 'a', 'x'], ['x', 'x', 'a', 'x'])).toEqual([
      { kind: 'added', line: 'x' },
    ]);
  });
});
