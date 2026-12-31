import { describe, expect, it } from 'vitest';
import { blockContentToBody } from '../canonical-ast.js';
import {
  narrowingImport,
  onlyForTargets,
  targetListLocations,
  withImportedLists,
  withOneTargetList,
  withKeptTargetLists,
  withDroppedTargetLists,
  droppedTargets,
  programForTarget,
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

  const TEXT = '__onlyForText';
  const LIST = { onlyFor: ['claude'] };
  const mixed = (properties: Record<string, Value>): Value =>
    ({
      type: 'MixedContent',
      text: { type: 'TextContent', value: 'T', loc },
      properties,
      loc,
    }) as unknown as Value;

  it.each<[string, Value, Value, Value]>([
    ['a text over an object', 'Own', LIMITED, { [TEXT]: 'Own', ...LIST }],
    ['a list over a text', LIST, 'Base', { [TEXT]: 'Base', ...LIST }],
    [
      'a text over a text with a list',
      'Own',
      { [TEXT]: 'Base', ...LIST },
      { [TEXT]: 'Own', ...LIST },
    ],
    ['a list over a text with fields', LIST, mixed({ a: 1 }), mixed({ a: 1, ...LIST })],
    ['a text with fields over an object', mixed({ a: 1 }), LIMITED, mixed({ a: 1, ...LIST })],
    [
      'an object over a text with a list',
      { content: 'y' },
      { [TEXT]: 'Base', ...LIST },
      { content: 'y', ...LIST },
    ],
    [
      'another list over a text with a list',
      { onlyFor: ['cursor'] },
      { [TEXT]: 'Base', ...LIST },
      { [TEXT]: 'Base', onlyFor: ['cursor'] },
    ],
  ])('keeps the list and the winning value with %s', (_name, own, base, expected) => {
    const layers = withOneTargetList(
      block('shortcuts', { a: own }),
      block('shortcuts', { a: base })
    );

    expect(layers.map((layer) => entry(layer, 'a'))).toEqual([expected, expected]);
  });

  it('names the import whose list limits a text', () => {
    const [imported] = withImportedLists([block('shortcuts', { a: LIMITED })], './base');
    const [merged] = withOneTargetList(block('shortcuts', { a: 'Own' }), imported!);

    expect(narrowingImport(entry(merged, 'a'))).toBe('./base');
  });

  it('changes no text without a list', () => {
    const [own, base] = [block('shortcuts', { a: 'Own' }), block('shortcuts', { a: OPEN })];

    expect(withOneTargetList(own, base)).toEqual([own, base]);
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

  it('leaves an empty list for dash entries, which only go to a list', () => {
    const items: BlockContent = { type: 'ArrayContent', elements: ['cursor'], loc };
    const written = {
      ...extend('guards.a.onlyFor', items),
      canonicalBody: blockContentToBody(items),
    };
    const [guard, shortcut, skill] = [
      block('guards', { a: LIMITED }),
      block('shortcuts', { a: 'Build' }),
      block('skills', { a: LIMITED }),
    ].map((target) => entry(withoutReplacedTargetLists(target, ['a', 'onlyFor'], written), 'a'));

    expect(guard).toEqual({ content: 'x', onlyFor: [] });
    expect(shortcut).toEqual({ __onlyForText: 'Build', onlyFor: [] });
    // A skill has its own rules for lists
    expect(skill).toEqual(OPEN);
  });

  it.each<[string, string[], BlockContent, Value]>([
    ['only its list', ['a'], list, { __onlyForText: 'Build' }],
    [
      'only its list in the block',
      [],
      objectOf({ a: { onlyFor: ['x'] } }),
      { __onlyForText: 'Build' },
    ],
    ['a list and fields', ['a'], objectOf({ onlyFor: ['x'], content: 'y' }), 'Build'],
    ['a text', ['a'], text, 'Build'],
  ])('keeps the text of an entry which gets %s', (_name, path, content, expected) => {
    for (const before of ['Build', { __onlyForText: 'Build', onlyFor: ['claude'] }]) {
      const shortcuts = block('shortcuts', { a: before });

      const result = withoutReplacedTargetLists(shortcuts, path, extend('shortcuts', content));

      expect(entry(result, 'a')).toEqual(expected);
    }
  });

  it('gives an entry which was replaced its list again', () => {
    const before = block('guards', { a: LIMITED, b: LIMITED, c: OPEN });
    const after = block('guards', { a: { content: 'y' }, b: { onlyFor: ['x'] }, c: 'z' });

    const kept = withKeptTargetLists(before, after);

    expect(entry(kept, 'a')).toEqual({ content: 'y', onlyFor: ['claude'] });
    expect(entry(kept, 'b')).toEqual({ onlyFor: ['x'] });
    expect(entry(kept, 'c')).toBe('z');
    expect(withKeptTargetLists(block('guards', { a: OPEN }), after)).toBe(after);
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

  it('keeps a note about a list which an @override drops', () => {
    const before = block('shortcuts', { a: LIMITED, b: LIMITED, c: OPEN, d: 'Text' });
    const after = block('shortcuts', { a: OPEN, b: 'Text', c: OPEN, d: 'New' });
    const noted = withDroppedTargetLists(before, after);

    expect(droppedTargets(entry(noted, 'a'))).toEqual(['claude']);
    expect(droppedTargets(entry(noted, 'b'))).toEqual(['claude']);
    expect(entry(noted, 'c')).toBe(OPEN);
    expect(entry(noted, 'd')).toBe('New');
    // A second one does not forget the first
    expect(droppedTargets(entry(withDroppedTargetLists(noted, after), 'a'))).toEqual(['claude']);
    expect(withDroppedTargetLists(before, before)).toBe(before);
  });

  it('forgets the note with a new list, and keeps it in every other layer', () => {
    const noted = withDroppedTargetLists(
      block('shortcuts', { a: LIMITED }),
      block('shortcuts', { a: 'Text' })
    );
    const merged = (strong: Value, isNoteStrong = false): Value | undefined => {
      const layers = [block('shortcuts', { a: strong }), noted] as const;
      const [first, second] = isNoteStrong
        ? withOneTargetList(layers[1], layers[0])
        : withOneTargetList(...layers);
      expect(entry(second, 'a')).toEqual(entry(first, 'a'));
      return entry(first, 'a');
    };

    expect(merged('New')).toEqual({ __onlyForText: 'New', __onlyForDropped: ['claude'] });
    expect(merged(OPEN)).toEqual({ ...OPEN, __onlyForDropped: ['claude'] });
    expect(merged(OPEN, true)).toEqual({ __onlyForText: 'Text', __onlyForDropped: ['claude'] });
    expect(droppedTargets(merged(LIMITED))).toBeUndefined();
    expect(entry(withKeptTargetLists(noted, block('shortcuts', { a: 'New' })), 'a')).toEqual({
      __onlyForText: 'New',
      __onlyForDropped: ['claude'],
    });
  });

  it('writes no note to an output', () => {
    const noted = withDroppedTargetLists(
      block('shortcuts', { a: LIMITED, b: LIMITED }),
      block('shortcuts', { a: 'Text', b: OPEN })
    );
    const program: Program = { type: 'Program', uses: [], extends: [], blocks: [noted], loc };
    const [result] = (programForTarget(program, 'cursor') as Program).blocks;

    expect(entry(result!, 'a')).toBe('Text');
    expect(entry(result!, 'b')).toEqual(OPEN);
  });
});
