import { describe, expect, it } from 'vitest';
import {
  narrowingImport,
  onlyForTargets,
  programForTarget,
  targetListLocations,
  withImportedLists,
  withOneTargetList,
  withoutReplacedTargetLists,
} from '../only-for.js';
import { getSyntaxFeatureUsages, SYNTAX_FEATURES } from '../syntax-versions.js';
import type { Block, BlockContent, ExtendBlock, Program, Value } from '../types/index.js';

const loc = { file: 'project.prs', line: 1, column: 1 };
const LIMITED: Value = { content: 'x', onlyFor: ['claude'] };
const OPEN: Value = { content: 'x' };

const objectOf = (properties: Record<string, Value>): BlockContent => ({
  type: 'ObjectContent',
  properties,
  loc,
});

const block = (name: string, properties: Record<string, Value>): Block => ({
  type: 'Block',
  name,
  content: objectOf(properties),
  loc,
});

const extend = (targetPath: string, content: BlockContent, line = 1): ExtendBlock => ({
  type: 'ExtendBlock',
  targetPath,
  content,
  loc: { ...loc, line },
});

const entry = ({ content }: Block, name: string): Value | undefined =>
  'properties' in content ? content.properties[name] : undefined;

describe('onlyFor lists of two layers', () => {
  it('uses the list of the strong layer', () => {
    const [strong, weak] = withOneTargetList(
      block('guards', { a: { onlyFor: ['cursor'] } }),
      block('guards', { a: LIMITED, b: LIMITED })
    );

    expect(onlyForTargets(entry(strong, 'a'))).toEqual(['cursor']);
    expect(entry(weak, 'a')).toEqual(OPEN);
    expect(onlyForTargets(entry(weak, 'b'))).toEqual(['claude']);
  });

  it('keeps the list of the weak layer when the strong one has none', () => {
    const [, weak] = withOneTargetList(
      block('guards', { a: OPEN }),
      block('guards', { a: LIMITED })
    );

    expect(entry(weak, 'a')).toBe(LIMITED);
  });

  it.each([
    ['strong', true],
    ['weak', false],
  ])('names the import when its list in the %s layer limits an entry', (_name, isStrong) => {
    const [imported] = withImportedLists([block('guards', { a: LIMITED, b: LIMITED })], './base');
    const own = block('guards', { a: OPEN });
    const layers = isStrong ? withOneTargetList(imported!, own) : withOneTargetList(own, imported!);
    const merged = layers[isStrong ? 0 : 1];

    expect(narrowingImport(entry(imported!, 'a'))).toBeUndefined();
    expect(narrowingImport(entry(merged, 'a'))).toBe('./base');
    expect(narrowingImport(entry(merged, 'b'))).toBeUndefined();
    // The next import does not take the name of the first one
    const [again] = withImportedLists([merged], './other');
    expect(narrowingImport(entry(again!, 'a'))).toBe('./base');
  });

  it('changes no import without a list', () => {
    const open = block('guards', { a: OPEN, text: 'x' });

    expect(withImportedLists([open], './base')[0]).toBe(open);
  });
});

describe('onlyFor in an @extend', () => {
  const skills = block('skills', { a: LIMITED, b: LIMITED });
  const list = objectOf({ onlyFor: ['cursor'] });
  const text: BlockContent = { type: 'TextContent', value: 'x', loc };

  it.each<[string, string[], BlockContent, string[]]>([
    ['the entry', ['a'], list, ['a']],
    ['the field', ['a', 'onlyFor'], text, ['a']],
    ['the block', [], objectOf({ b: LIMITED, c: OPEN }), ['b']],
    ['another field', ['a', 'content'], text, []],
    ['an entry without a list', ['a'], objectOf({ content: 'y' }), []],
    ['a text', ['a'], text, []],
  ])('removes the old list for %s', (_name, path, content, changed) => {
    const result = withoutReplacedTargetLists(skills, path, extend('skills', content));

    for (const name of ['a', 'b']) {
      expect(entry(result, name)).toEqual(changed.includes(name) ? OPEN : LIMITED);
    }
  });

  it('leaves other blocks alone', () => {
    const context = block('context', { a: LIMITED });

    expect(withoutReplacedTargetLists(context, ['a'], extend('context.a', list))).toBe(context);
  });

  it('is found as a use of the syntax feature, also below an alias', () => {
    const program: Program = {
      type: 'Program',
      uses: [],
      blocks: [skills, block('guards', { a: OPEN })],
      extends: [
        extend('base.skills.a', list, 2),
        extend('skills.a', objectOf({ content: 'y' }), 3),
        extend('context', list, 4),
      ],
      loc,
    };

    expect(targetListLocations(program).map(({ line }) => line)).toEqual([1, 2]);
    expect(
      getSyntaxFeatureUsages(program)
        .filter(({ feature }) => feature === SYNTAX_FEATURES.ONLY_FOR)
        .map(({ location }) => location.line)
    ).toEqual([1, 2]);
  });
});

describe('requires of a guard', () => {
  it('has no text of a guard which the target does not get', () => {
    const resolved = (name: string): Value => ({ name, content: 'x' });
    const guards = block('guards', {
      a: { ...(OPEN as object), __resolvedRequires: [resolved('b'), resolved('c'), 'text'] },
      b: LIMITED,
      c: OPEN,
    });
    const program: Program = { type: 'Program', uses: [], extends: [], blocks: [guards], loc };

    const [result] = (programForTarget(program, 'cursor') as Program).blocks;

    expect(entry(result!, 'a')).toEqual({
      content: 'x',
      __resolvedRequires: [resolved('c'), 'text'],
    });
  });
});
