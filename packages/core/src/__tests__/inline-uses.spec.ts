import { describe, expect, it, vi } from 'vitest';
import {
  addedPhases,
  consumeInlineUses,
  createPhaseComposer,
  hasPendingComposition,
  inlineUseSkillNames,
  skillsWithoutPhases,
  splitSkillExtension,
  withInlineUses,
  type Block,
  type ExtendBlock,
  type InlineUseDeclaration,
  type Program,
  type ResolveError,
  type Value,
} from '../index.js';

const LOC = { file: 'inline.prs', line: 1, column: 1, offset: 0 };

function program(blocks: Block[]): Program {
  return {
    type: 'Program',
    uses: [],
    blocks,
    extends: [],
    overrides: [],
    loc: LOC,
  };
}

const INLINE_USE: InlineUseDeclaration = {
  type: 'InlineUseDeclaration',
  path: {
    type: 'PathReference',
    raw: './phase',
    segments: ['phase'],
    isRelative: true,
    loc: LOC,
  },
  loc: LOC,
};

describe('consumeInlineUses', () => {
  it('returns the original program when no inline uses are pending', () => {
    const ast = program([
      {
        type: 'Block',
        name: 'standards',
        content: { type: 'ObjectContent', properties: {}, loc: LOC },
        loc: LOC,
      },
    ]);

    expect(consumeInlineUses(ast)).toBe(ast);
  });

  it('clears pending skill uses without changing unrelated blocks', () => {
    const standards: Block = {
      type: 'Block',
      name: 'standards',
      content: { type: 'ObjectContent', properties: { testing: true }, loc: LOC },
      loc: LOC,
    };
    const ast = program([
      {
        type: 'Block',
        name: 'skills',
        content: {
          type: 'ObjectContent',
          properties: { review: { content: 'Review' } },
          inlineUses: [INLINE_USE],
          loc: LOC,
        },
        loc: LOC,
      },
      standards,
    ]);

    const result = consumeInlineUses(ast);

    expect(result).not.toBe(ast);
    expect(result.blocks[0]?.content).toMatchObject({
      properties: { review: { content: 'Review' } },
      inlineUses: undefined,
    });
    expect(result.blocks[1]).toBe(standards);
    expect((ast.blocks[0]?.content as { inlineUses?: InlineUseDeclaration[] }).inlineUses).toEqual([
      INLINE_USE,
    ]);
  });
});

function skillsBlock(
  properties: Record<string, Value>,
  inlineUses?: InlineUseDeclaration[]
): Block {
  return {
    type: 'Block',
    name: 'skills',
    content: {
      type: 'ObjectContent',
      properties,
      ...(inlineUses ? { inlineUses } : {}),
      loc: LOC,
    },
    loc: LOC,
  };
}

describe('phases which a later merge replaces', () => {
  const OTHER: Block = { ...skillsBlock({ a: { content: 'x' } }, [INLINE_USE]), name: 'context' };
  const composed = [
    OTHER,
    skillsBlock({
      a: { content: { type: 'TextContent', value: 'A P', loc: LOC } },
      b: { content: 'B P' },
      c: { content: 'C' },
      d: 'text',
    }),
  ];
  const pending = skillsBlock({ a: {}, b: { content: 'B' }, c: { content: 'C' }, d: 'text' }, [
    INLINE_USE,
  ]);
  const added = addedPhases([OTHER, pending], composed)!;

  it('should remember the skills which got phases', () => {
    expect(added.inlineUses).toEqual([INLINE_USE]);
    expect([...added.contents]).toEqual([
      ['a', 'A P'],
      ['b', 'B P'],
    ]);
  });

  it('should be nothing without an inline @use', () => {
    expect(addedPhases([OTHER, skillsBlock({ a: {} })], composed)).toBeUndefined();
  });

  it.each<[string, Block[], Record<string, Value>, string[]]>([
    ['replaced', composed, { a: { content: 'BASE' }, b: { content: 'x B P y' } }, ['a']],
    ['removed', composed, { a: {} }, ['a', 'b']],
    ['gone before', [skillsBlock({ a: { content: 'NEW' } })], { a: { content: 'BASE' } }, []],
  ])('should find the skills whose phases are %s', (_name, before, after, expected) => {
    expect(skillsWithoutPhases(added, before, [skillsBlock(after)])).toEqual(new Set(expected));
  });

  it('should put the inline uses into the @skills block only', () => {
    const result = withInlineUses(program([OTHER, skillsBlock({ a: {} })]), added);

    expect(result.blocks[0]).toBe(OTHER);
    expect(result.blocks[1]?.content).toMatchObject({ inlineUses: [INLINE_USE] });
  });
});

const skills = (names: string[], inlineUses?: InlineUseDeclaration[]): Block =>
  skillsBlock(Object.fromEntries(names.map((name) => [name, {}])), inlineUses);

describe('hasPendingComposition', () => {
  it.each([
    ['no inline @use', [skills(['a']), skills(['a'], [])], false],
    ['an inline @use of another block', [{ ...skills([], [INLINE_USE]), name: 'context' }], false],
    ['an inline @use in @skills', [skills(['a']), skills(['a'], [INLINE_USE])], true],
  ])('should look at @skills blocks: %s', (_name, blocks, expected) => {
    expect(hasPendingComposition(blocks)).toBe(expected);
  });
});

describe('inlineUseSkillNames', () => {
  it('should give the skills of the blocks with an inline @use only', () => {
    const warn = vi.fn();

    const names = inlineUseSkillNames([skills(['a']), skills(['b', 'c'], [INLINE_USE])], { warn });

    expect(names).toEqual(new Set(['b', 'c']));
    expect(warn).not.toHaveBeenCalled();
  });

  it('should give nothing when no @skills block has an inline @use', () => {
    const other: Block = { ...skills(['a'], [INLINE_USE]), name: 'context' };

    expect(inlineUseSkillNames([other, skills(['a']), skills(['b'], [])])).toBeUndefined();
  });

  it('should warn about an inline @use in a block which names no skill', () => {
    const warn = vi.fn();

    const names = inlineUseSkillNames([skills([], [INLINE_USE])], { warn });

    expect(names).toEqual(new Set());
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Inline @use "./phase" (inline.prs:1) has no effect: the @skills block names no skill. ' +
        'Name the skill which gets the phases in the same block.'
    );
  });

  it('should warn about a skill which is only a text', () => {
    const warn = vi.fn();
    const block = skillsBlock({ a: 'text', b: {} }, [INLINE_USE, INLINE_USE]);

    const names = inlineUseSkillNames([block], { warn });

    expect(names).toEqual(new Set(['b']));
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Inline @use "./phase", "./phase" (inline.prs:1) have no effect on skill "a", which is ' +
        'only a text. Write the text in its content field.'
    );
  });
});

describe('createPhaseComposer', () => {
  /** Adds P to the content of the named skills, or of every skill. */
  const resolve = vi.fn(async (ast: Program, names?: ReadonlySet<string>): Promise<Program> => {
    const blocks = ast.blocks.map((block) => {
      if (block.content.type !== 'ObjectContent' || !block.content.inlineUses) return block;
      const { properties } = block.content;
      const composed = Object.entries(properties).map(([name, value]): [string, Value] => {
        const skill = value as Record<string, Value>;
        return [
          name,
          names?.has(name) === false ? skill : { ...skill, content: `${skill['content']} P` },
        ];
      });
      return skillsBlock(Object.fromEntries(composed));
    });
    return { ...ast, blocks };
  });
  const above = program([skillsBlock({ a: { content: 'A' }, b: { content: 'B' } }, [INLINE_USE])]);
  const inherited = (a: Record<string, Value>): Program =>
    program([skillsBlock({ a, b: { content: 'B P' } })]);

  it('should compose again only the skills whose phases a merge replaced', async () => {
    const errors: ResolveError[] = [];
    const composer = createPhaseComposer(resolve, errors);
    const { blocks: before } = await composer.compose(above);

    const merged = await composer.composeAgain(inherited({ content: 'BASE' }), before);
    const again = await composer.composeAgain(inherited({ content: 'NEW' }), merged.blocks);

    expect(merged.blocks[0]?.content).toMatchObject({
      properties: { a: { content: 'BASE P' }, b: { content: 'B P' } },
    });
    expect(again.blocks[0]?.content).toMatchObject({ properties: { a: { content: 'NEW P' } } });
    expect(errors).toEqual([]);
  });

  it('should report a sealed content which the phases change', async () => {
    const errors: ResolveError[] = [];
    const composer = createPhaseComposer(resolve, errors);
    const { blocks: before } = await composer.compose(above, new Set(['a']));

    await composer.composeAgain(inherited({ content: 'BASE', sealed: ['content'] }), before);

    expect(errors.map(({ message, location }) => [message, location])).toEqual([
      [expect.stringContaining("sealed property 'content'"), LOC],
    ]);
  });

  it('should leave a program without replaced phases as it is', async () => {
    const composer = createPhaseComposer(resolve, []);
    const plain = program([skillsBlock({ a: { content: 'A' } })]);

    expect(await composer.composeAgain(await composer.compose(plain), plain.blocks)).toEqual(plain);
  });
});

describe('list entries which were removed before the phases are composed again', () => {
  const text = (value: string): Value => ({ type: 'TextContent', value, loc: LOC });
  const withFields = (properties: Record<string, Value>): Value => ({
    type: 'MixedContent',
    properties,
    loc: LOC,
  });
  /** Not `@skills` blocks, or blocks without a map of skills. */
  const others: Block[] = [
    { ...skillsBlock({ a: { references: ['other.md'] } }), name: 'context' },
    {
      type: 'Block',
      name: 'skills',
      content: { type: 'ArrayContent', elements: [], loc: LOC },
      loc: LOC,
    },
  ];

  const skillsOf = (ast: Program): unknown =>
    (ast.blocks[2]!.content as { properties: unknown }).properties;

  it('should take out only the entries which are missing before and after the merge', async () => {
    const composed = {
      a: withFields({
        content: 'P',
        references: ['./gone.md', text('kept.md'), 'parent.md', 7],
        requires: 'no list',
      }),
      b: 'a text',
      c: { references: ['gone.md'] },
      d: { references: ['added.md'] },
    };
    const composer = createPhaseComposer(
      async () => program([...others, skillsBlock(composed)]),
      []
    );
    const first = await composer.compose(
      program([skillsBlock({ a: { content: 'A' } }, [INLINE_USE])])
    );
    const before = [
      ...others,
      skillsBlock({
        a: withFields({ content: 'P', references: [text('./kept.md')] }),
        b: composed.b,
        c: composed.c,
      }),
    ];

    const result = await composer.composeAgain(
      program([...others, skillsBlock({ a: { content: 'BASE', references: ['parent.md'] } })]),
      before
    );

    expect(first.blocks).toHaveLength(3);
    expect(skillsOf(result)).toEqual({
      ...composed,
      a: withFields({
        content: 'P',
        references: [text('kept.md'), 'parent.md', 7],
        requires: 'no list',
      }),
    });
    expect(result.blocks.slice(0, 2)).toEqual(others);
  });

  it('should keep the skills which did not lose their phases, and a skill which is a text', async () => {
    const before = [...others, skillsBlock({ a: { content: 'P', references: ['r.md'] } })];
    let calls = 0;
    const composer = createPhaseComposer(
      async () =>
        program(
          calls++ === 0 ? before : [...others, skillsBlock({ a: 'a text', b: { references: [] } })]
        ),
      []
    );
    await composer.compose(program([skillsBlock({ a: {} }, [INLINE_USE])]));

    const result = await composer.composeAgain(
      program([...others, skillsBlock({ a: { content: 'BASE' } })]),
      before
    );

    expect(skillsOf(result)).toEqual({ a: 'a text', b: { references: [] } });
  });
});

describe('splitSkillExtension', () => {
  const extend = (targetPath: string, content: Block['content']): ExtendBlock => ({
    type: 'ExtendBlock',
    targetPath,
    content,
    loc: LOC,
  });
  const using = (targetPath: string, inlineUses = [INLINE_USE]): ExtendBlock =>
    extend(targetPath, { type: 'ObjectContent', properties: { k: 'v' }, inlineUses, loc: LOC });

  it('should put the inline uses of an extension into the @skills block for its skill', () => {
    const warn = vi.fn();
    const ast = program([skills(['a', 'b'])]);

    const { extension, addUses, skillNames } = splitSkillExtension(using('skills.a'), 'skills.a', {
      warn,
    });

    expect(extension.content).toEqual({
      type: 'ObjectContent',
      properties: { k: 'v' },
      inlineUses: undefined,
      loc: LOC,
    });
    expect(addUses(ast).blocks).toEqual([skills(['a', 'b'], [INLINE_USE])]);
    expect(skillNames).toEqual(new Set(['a']));
    expect(warn).not.toHaveBeenCalled();
  });

  it('should find the skill after another block', () => {
    const other: Block = {
      type: 'Block',
      name: 'standards',
      content: { type: 'ObjectContent', properties: {}, loc: LOC },
      loc: LOC,
    };

    const { addUses } = splitSkillExtension(using('skills.a'), 'skills.a');

    expect(addUses(program([other, skills(['a'])])).blocks).toEqual([
      other,
      skills(['a'], [INLINE_USE]),
    ]);
  });

  it('should read the path without the import alias', () => {
    const { skillNames } = splitSkillExtension(using('base.skills.a'), 'skills.a');

    expect(skillNames).toEqual(new Set(['a']));
  });

  it.each<[string, ExtendBlock]>([
    ['the whole @skills block', using('skills')],
    ['another block', using('context.a')],
    ['no inline @use', using('skills.a', [])],
    [
      'no list of inline @use',
      extend('skills.a', {
        type: 'ObjectContent',
        properties: {},
        inlineUses: undefined,
        loc: LOC,
      }),
    ],
    ['a text', extend('skills.a', { type: 'TextContent', value: 'x', loc: LOC })],
  ])('should not change an extension of %s', (_name, written) => {
    const ast = program([skills(['a'])]);

    const { extension, addUses, skillNames } = splitSkillExtension(written, written.targetPath);

    expect(extension).toBe(written);
    expect(addUses(ast)).toBe(ast);
    expect(skillNames).toBeUndefined();
  });

  it('should warn about an inline @use in a field of a skill', () => {
    const warn = vi.fn();
    const ast = program([skills(['a'])]);
    const written = using('skills.a.metadata');

    const { extension, addUses } = splitSkillExtension(written, written.targetPath, { warn });

    expect(extension.content).toMatchObject({ inlineUses: undefined });
    expect(addUses(ast)).toBe(ast);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Inline @use "./phase" (inline.prs:1) has no effect on "skills.a.metadata". ' +
        'Write it in @extend skills.a.'
    );
  });

  const mixedSkills: Block = {
    ...skills(['a']),
    content: {
      type: 'MixedContent',
      text: { type: 'TextContent', value: 'text', loc: LOC },
      properties: { a: { content: 'a' } },
      loc: LOC,
    },
  };

  it('should put the inline uses into a @skills block with a text', () => {
    const { addUses } = splitSkillExtension(using('skills.a'), 'skills.a');

    expect(addUses(program([mixedSkills])).blocks).toEqual([
      { ...mixedSkills, content: { ...mixedSkills.content, inlineUses: [INLINE_USE] } },
    ]);
  });

  it.each<[string, Block[], string]>([
    [
      'which is only a text',
      [skillsBlock({ a: 'text' })],
      ' on skill "a", which is only a text. Write the text in its content field.',
    ],
    ['which does not exist', [skills(['b'])], ' on skill "a".'],
    ['without a @skills block', [], ' on skill "a".'],
  ])('should warn about a skill %s', (_name, blocks, message) => {
    const warn = vi.fn();
    const ast = program(blocks);

    const { addUses } = splitSkillExtension(using('skills.a'), 'skills.a', { warn });

    expect(addUses(ast)).toBe(ast);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      `Inline @use "./phase" (inline.prs:1) has no effect${message}`
    );
  });
});
