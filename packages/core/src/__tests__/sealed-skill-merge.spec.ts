import { describe, expect, it } from 'vitest';
import type { Block, Value } from '../types/index.js';
import {
  assertNotSealed,
  findSealedFileErrors,
  findSealedMergeErrors,
  inheritedSkills,
} from '../block-override.js';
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

const WEAKER = 'Cannot change protected property \'sealed\' on skill "s"';
const open = (property: string): string =>
  `Cannot change property '${property}' on skill "s" because the name '{{q}}' in 'sealed' has no value yet. Pass a value for its parameter.`;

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

  it.each<[Value, Value]>([
    ['c', { type: 'TextContent', value: 'c', loc } as Value],
    [{ type: 'TextContent', value: 'c', loc } as Value, 'c'],
    [{ type: 'TemplateExpression', name: 'p', loc } as Value, '{{p}}'],
  ])('should accept the same text in another notation: %j and %j', (inherited, local) => {
    const base = [skills({ s: { content: inherited, sealed: ['content'] } })];

    expect(errorsOf(base, [skills({ s: { content: local } })])).toEqual([]);
  });

  it('should compare a list without its duplicates and the notation of its texts', () => {
    const text = { type: 'TextContent', value: 'A', loc } as Value;
    const base = [skills({ s: { allowedTools: ['A', 'B', 'A'], sealed: ['allowedTools'] } })];

    const errorsWith = (allowedTools: Value) => errorsOf(base, [skills({ s: { allowedTools } })]);

    expect(errorsWith([text, 'B', 'A'])).toEqual([]);
    expect(errorsWith(['C'])).toHaveLength(1);
  });

  it.each<[Record<string, Value>, string[]]>([
    [{ content: 'c', trigger: 't' }, [open('trigger')]],
    [{ content: 'n', description: 'n' }, [open('content'), open('description')]],
    [{ license: 'l', sealed: false }, [WEAKER, open('license')]],
    [{ sealed: ['{{q}}', 'content'] }, []],
    [{ sealed: true }, []],
    [{ references: ['a.md'] }, []],
  ])('should report a change while a name in sealed has no value: %j', (local, expected) => {
    const errors = errorsOf(sealedBase(['{{q}}']), [skills({ s: local })]);

    expect(new Set(errors)).toEqual(new Set(expected));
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

describe('mergeBlockCollections with one name in sealed', () => {
  const text = (value: string): Value => ({ type: 'TextContent', value, loc }) as Value;

  it.each<[Value, Value | undefined, Value]>([
    ['content', 'description', ['content', 'description']],
    ['content', ['description'], ['content', 'description']],
    [['content'], 'description', ['content', 'description']],
    ['content', text('description'), ['content', text('description')]],
    ['content', 'content', 'content'],
    ['content', undefined, 'content'],
    ['content', true, true],
  ])('should merge %j and %j', (sealed, local, expected) => {
    const fields: Record<string, Value> = local === undefined ? {} : { sealed: local };

    const [block] = merge(sealedBase(sealed), [skills({ s: fields })]);

    expect(block?.content).toMatchObject({ properties: { s: { sealed: expected } } });
  });

  it('should leave a block without fields and a skill which is a text', () => {
    const local: Block = { ...skills({}), content: { type: 'TextContent', value: 't', loc } };

    expect(merge(sealedBase('content'), [local])[0]?.content).toMatchObject({ value: 't' });
    expect(merge(sealedBase('content'), [skills({ s: 'x' })])[0]?.content).toMatchObject({
      properties: { s: 'x' },
    });
  });
});

describe('findSealedFileErrors', () => {
  it('should report a sealed property which the file changes, at the file', () => {
    const errors = findSealedFileErrors(
      's',
      { content: 'c', description: 'd', sealed: ['content'] },
      { content: 'n', description: 'n', sealed: ['content'] },
      '/p/skills/s/SKILL.md',
      'base.prs'
    );

    expect(errors.map(({ message }) => message)).toEqual([
      expect.stringContaining(
        'Cannot change sealed property \'content\' on skill "s". It is sealed in base.prs. Write the sealed value in this SKILL.md, or remove the file.'
      ),
    ]);
    expect(errors[0]?.location).toEqual({ file: '/p/skills/s/SKILL.md', line: 1, column: 1 });
  });
});

describe('findSealedFileErrors with params', () => {
  it.each([
    ['content', true],
    ['description', false],
  ])('should name the params only for a change of the content: %s', (property, hasHint) => {
    const skill = { content: 'c', description: 'd', sealed: [property] };

    const [error] = findSealedFileErrors(
      's',
      skill,
      { ...skill, [property]: 'n' },
      '/p/skills/s/SKILL.md',
      'base.prs',
      ['p']
    );

    expect(error?.message.includes('keep {{p}}')).toBe(hasHint);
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

describe('assertNotSealed', () => {
  it.each<[Value | undefined, string]>([
    [['content'], 'trigger'],
    [['references'], 'references'],
    [['{{q}}'], 'references'],
    [undefined, 'content'],
  ])('should accept sealed %j and a change of %s', (sealed, property) => {
    expect(() => assertNotSealed(sealed, property, loc)).not.toThrow();
  });

  it.each<[Value, string]>([
    [true, "Cannot override sealed property 'content' on skill (sealed by base definition)"],
    [
      ['{{q}}'],
      "Cannot override property 'content' on skill because the name '{{q}}' in 'sealed' has no value yet.",
    ],
  ])('should stop a change of content with sealed %j', (sealed, message) => {
    expect(() => assertNotSealed(sealed, 'content', loc)).toThrow(message);
  });
});
