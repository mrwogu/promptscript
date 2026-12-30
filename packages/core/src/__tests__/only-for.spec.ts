import { describe, expect, it } from 'vitest';
import {
  canLimitEntries,
  getMinimumVersionForFeature,
  hasTargetLists,
  limitedEntries,
  normalizeProgram,
  onlyForTargets,
  programForTarget,
  toLegacyProgram,
  withTargetList,
  withImportedLists,
  withOneTargetList,
  SYNTAX_FEATURES,
  type ObjectContent,
  type Program,
  type ProgramInput,
  type Value,
} from '../index.js';

const loc = { file: 'project.prs', line: 1, column: 1 };

function program(blockName: string, properties: Record<string, Value>, text?: string): Program {
  const content = text
    ? {
        type: 'MixedContent' as const,
        text: { type: 'TextContent' as const, value: text, loc },
        properties,
        loc,
      }
    : { type: 'ObjectContent' as const, properties, loc };
  return {
    type: 'Program',
    uses: [],
    extends: [],
    blocks: [{ type: 'Block', name: blockName, content, loc }],
    loc,
  };
}

const namesFor = (input: Program, target: string): string[] | undefined => {
  const result = programForTarget(input, target) as Program;
  const content = result.blocks[0]?.content;
  return content && 'properties' in content ? Object.keys(content.properties) : undefined;
};

const namesAndEntries = (input: ProgramInput): Record<string, Value> =>
  ((input as Program).blocks[0]!.content as ObjectContent).properties;

describe('onlyFor lists', () => {
  it('reads one name, a list, and nothing', () => {
    expect(onlyForTargets({ onlyFor: 'claude' })).toEqual(['claude']);
    expect(onlyForTargets({ onlyFor: ['claude', 'cursor'] })).toEqual(['claude', 'cursor']);
    expect(onlyForTargets({ content: 'x' })).toBeUndefined();
    expect(onlyForTargets('text')).toBeUndefined();
  });

  it('knows the blocks with entries', () => {
    expect(canLimitEntries('guards')).toBe(true);
    expect(canLimitEntries('context')).toBe(false);
    expect(limitedEntries(program('context', { a: { onlyFor: ['claude'] } }))).toEqual([]);
  });

  it('keeps the entries of the target and does not change the input', () => {
    const input = program('guards', { a: { onlyFor: ['claude'] }, b: { content: 'x' } });
    const before = structuredClone(input);

    expect(namesFor(input, 'claude')).toEqual(['a', 'b']);
    expect(namesFor(input, 'cursor')).toEqual(['b']);
    expect(input).toEqual(before);
    expect(limitedEntries(programForTarget(input, 'claude'))).toEqual([]);
  });

  it('returns a program without a list as it is', () => {
    const input = program('guards', { b: { content: 'x' } });

    expect(programForTarget(input, 'claude')).toBe(input);
  });

  it('drops a block without entries, but keeps its text', () => {
    const only = { a: { onlyFor: ['claude'] } };

    expect(programForTarget(program('guards', only), 'cursor').blocks).toEqual([]);
    expect(programForTarget(program('guards', only, 'Intro'), 'cursor').blocks).toHaveLength(1);
  });

  it('gives the same for a canonical program', () => {
    const input = program('guards', { a: { onlyFor: ['claude'] }, b: { content: 'x' } });

    const result = programForTarget(normalizeProgram(input), 'cursor');

    expect(result.type).toBe('CanonicalProgram');
    // Read the result itself: `namesFor` filters again
    const [guards] = toLegacyProgram(result as never).blocks;
    expect(Object.keys((guards!.content as ObjectContent).properties)).toEqual(['b']);
  });

  it('limits an entry with a text next to its fields', () => {
    const entry = {
      type: 'MixedContent',
      text: { type: 'TextContent', value: 'Text', loc },
      properties: { onlyFor: ['claude'], tool: 'x' },
      loc,
    } as unknown as Value;
    const input = program('skills', { a: entry, b: { content: 'x' } });

    expect(namesFor(input, 'cursor')).toEqual(['b']);
    const kept = programForTarget(input, 'claude') as Program;
    expect(JSON.stringify(kept)).not.toContain('onlyFor');
    expect(JSON.stringify(kept)).toContain('"tool":"x"');
  });

  it('writes another list for one entry', () => {
    const input = program('guards', { a: { onlyFor: ['claude'] }, b: { content: 'x' } });

    expect(namesFor(withTargetList(input, { block: 'guards', name: 'a' }, []), 'claude')).toEqual([
      'b',
    ]);
  });

  it('gives the frontmatter of a file to the cleaner of the caller', () => {
    const input = program('skills', { a: { onlyFor: ['claude'], __rawFrontmatter: 'name: a' } });

    const cleaned = programForTarget(input, 'claude', (text) => `${text}!`);

    expect(JSON.stringify(cleaned)).toContain('"name: a!"');
    expect(JSON.stringify(programForTarget(input, 'claude'))).toContain('"name: a"');
  });
});

describe('a program with an older syntax version', () => {
  const withSyntax = (syntax: Value, properties: Record<string, Value>): Program => ({
    ...program('guards', properties),
    meta: { type: 'MetaBlock', fields: { syntax }, loc },
  });

  it('starts to limit entries with the version which has the feature', () => {
    expect(getMinimumVersionForFeature(SYNTAX_FEATURES.ONLY_FOR)).toBe('1.8.0');
    expect(hasTargetLists(withSyntax('1.7.0', {}))).toBe(false);
    expect(hasTargetLists(withSyntax('1.8.0', {}))).toBe(true);
    expect(hasTargetLists(withSyntax('soon', {}))).toBe(true);
    expect(hasTargetLists(program('guards', {}))).toBe(true);
  });

  it('keeps the entry and its field', () => {
    const input = withSyntax('1.7.0', { a: { onlyFor: ['claude'], content: 'x' } });

    expect(limitedEntries(input)).toEqual([]);
    expect(programForTarget(input, 'cursor')).toBe(input);
  });

  it('has no data of the resolver on an entry', () => {
    const [imported] = withImportedLists(
      [withSyntax('1.7.0', { a: { onlyFor: ['claude'] }, b: { onlyFor: ['claude'] } }).blocks[0]!],
      './base'
    );
    const [strong] = withOneTargetList(program('guards', { a: 'Text' }).blocks[0]!, imported!);
    const input = (blocks: Program['blocks']): Program => ({ ...withSyntax('1.7.0', {}), blocks });

    expect(namesAndEntries(programForTarget(input([strong]), 'cursor'))).toEqual({ a: 'Text' });
    expect(namesAndEntries(programForTarget(input([imported!]), 'cursor'))).toEqual({
      a: { onlyFor: ['claude'] },
      b: { onlyFor: ['claude'] },
    });
  });
});
