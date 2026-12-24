import { describe, expect, it } from 'vitest';
import type { Block, Value } from '../types/index.js';
import { findSealedMergeErrors, inheritedSkills } from '../block-override.js';
import { INHERITANCE_MERGE_POLICY, mergeBlockCollections } from '../block-merge.js';
import { blockContentToBody } from '../canonical-ast.js';

const loc = { file: '/p/x.prs', line: 2, column: 1 };

function skills(properties: Record<string, Value>): Block {
  return {
    type: 'Block',
    name: 'skills',
    content: { type: 'ObjectContent', properties, loc },
    loc,
  };
}

const merge = (inherited: Block[], local: Block[]): Block[] =>
  mergeBlockCollections(inherited, local, {
    content: INHERITANCE_MERGE_POLICY,
    outputOrder: 'base',
  });

const errorsOf = (inherited: Block[], local: Block[]): string[] =>
  findSealedMergeErrors(inherited, merge(inherited, local), local).map(({ message }) => message);

const sealedBase = (sealed: Value): Block[] => [
  skills({ s: { description: 'd', content: 'c', sealed } }),
];

describe('findSealedMergeErrors', () => {
  it.each<[Value, Record<string, Value>, string[]]>([
    [['content'], { content: 'n' }, ['Cannot change sealed property \'content\' on skill "s"']],
    [true, { content: 'n' }, ['Cannot change sealed property \'content\' on skill "s"']],
    [true, { trigger: 't' }, ['Cannot change sealed property \'trigger\' on skill "s"']],
    [['content'], { sealed: false }, ['Cannot change protected property \'sealed\' on skill "s"']],
    [true, { sealed: ['content'] }, ['Cannot change protected property \'sealed\' on skill "s"']],
    [
      ['content'],
      { sealed: null, content: 'n' },
      [
        'Cannot change protected property \'sealed\' on skill "s"',
        'Cannot change sealed property \'content\' on skill "s"',
      ],
    ],
    [['content'], { content: 'c', description: 'n' }, []],
    [['content'], { sealed: ['description'] }, []],
    [['content'], { sealed: true }, []],
    [['references'], { content: 'n' }, []],
    [false, { content: 'n', sealed: true }, []],
  ])('should check a base with sealed %j and a local skill %j', (sealed, local, expected) => {
    expect(errorsOf(sealedBase(sealed), [skills({ s: local })])).toEqual(expected);
  });

  it('should report a skill which is replaced with a text', () => {
    expect(errorsOf(sealedBase(true), [skills({ s: 'text' })])).toEqual([
      'Cannot replace skill "s" with non-object content because sealed properties must remain enforceable.',
    ]);
  });

  it('should report a skill which a block without fields removes', () => {
    const text: Block = { ...skills({}), content: { type: 'TextContent', value: 't', loc } };

    const errors = findSealedMergeErrors(sealedBase(true), [text], [text]);

    expect(errors.map(({ message }) => message)).toEqual([
      'Cannot remove skill "s" because it contains sealed properties.',
    ]);
  });

  it('should report the line of the local skill, or of the block', () => {
    const local = skills({ t: 'other', s: { content: 'n' } });
    const placed = { ...loc, line: 5 };
    const body = blockContentToBody(local.content);
    const entries = body.entries.map((entry) => ({ ...entry, loc: placed }));

    const lines = [local, { ...local, canonicalBody: { ...body, entries } }].map(
      (block) =>
        findSealedMergeErrors(sealedBase(true), merge(sealedBase(true), [local]), [block])[0]
          ?.location?.line
    );

    expect(lines).toEqual([2, 5]);
  });

  it.each<[string, Block[], Block[]]>([
    ['no local skills', sealedBase(true), []],
    ['no inherited skills', [], [skills({ s: { content: 'n' } })]],
    ['a skill of another name', sealedBase(true), [skills({ t: { content: 'n' } })]],
    ['an inherited skill which is a text', [skills({ s: 't' })], [skills({ s: 'n' })]],
  ])('should report nothing for %s', (_name, inherited, local) => {
    expect(errorsOf(inherited, local)).toEqual([]);
  });
});

describe('inheritedSkills', () => {
  it('should have the skills of the parent before the merge and the imported skills', () => {
    const parent = [skills({ s: { content: 'c' } })];
    const local = [skills({ s: { content: 'n' }, own: { content: 'o' } })];
    const merged = [
      skills({ s: { content: 'n' }, own: { content: 'o' }, imported: { content: 'i' } }),
    ];

    expect(inheritedSkills(parent, local, merged)).toMatchObject([
      { content: { properties: { s: { content: 'c' }, imported: { content: 'i' } } } },
    ]);
  });

  it('should have the skills of the parent when the merge removed the block', () => {
    const parent = sealedBase(true);

    expect(inheritedSkills(parent, [], [])).toMatchObject(parent);
    expect(inheritedSkills([], [], [])).toEqual([]);
  });
});
