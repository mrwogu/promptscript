import { describe, expect, it } from 'vitest';
import {
  DEFINITION_BASES_KEY,
  findSealedMergeErrors,
  interpolateAST,
  recordRedefinedSkills,
  type Block,
  type SkillFileValues,
  type Value,
} from '../index.js';

type Skill = Record<string, Value>;

const loc = { file: 'project.prs', line: 1, column: 1, offset: 0 };

function block(name: string, properties: Skill): Block {
  return { type: 'Block', name, content: { type: 'ObjectContent', properties, loc }, loc };
}

const skills = (skill: Value): Block[] => [block('skills', { a: skill })];

function skillOf(blocks: readonly Block[]): Skill {
  const { content } = blocks.find(({ name }) => name === 'skills')!;
  return (content as { properties: Record<string, Skill> }).properties['a']!;
}

/** The skill `a` after a statement of the project wrote it again. */
function rewritten(before: Skill, after: Skill, incoming?: Skill, values?: SkillFileValues): Skill {
  const old = skills({ __baseSource: 'base.prs', ...before });
  const now = skills({ __baseSource: 'project.prs', ...after });
  const brought = incoming && skills(incoming);
  return skillOf(recordRedefinedSkills(old, now, 'project.prs', brought, values));
}

const change = (property: string, source = 'project.prs', action = 'replaced'): Skill => ({
  property,
  source,
  strategy: 'replace',
  action,
  bases: ['base.prs'],
});

describe('a skill which a later statement writes again', () => {
  it('records each changed and each lost property with the files which define the skill', () => {
    const skill = rewritten(
      { content: 'old', license: 'MIT', model: 'm' },
      { content: 'new', model: 'm' }
    );

    expect(skill['__layerTrace']).toEqual([
      change('content'),
      change('license', 'project.prs', 'negated'),
    ]);
    expect(skill[DEFINITION_BASES_KEY]).toEqual(['base.prs', 'project.prs']);
  });

  it.each<[string, Skill, Skill]>([
    [
      'the same tools in another form',
      { allowedTools: ['Read', 'Bash'] },
      { allowedTools: 'Bash, Read, Read' },
    ],
    ['the same scripts', { scripts: ['./a.sh'] }, { scripts: ['./a.sh'] }],
    ['a text of a node', { content: 'c' }, { content: { type: 'TextContent', value: 'c', loc } }],
    ['no tools at all', { allowedTools: '' }, {}],
  ])('takes %s as no change', (_, before, after) => {
    expect(rewritten(before, after)).not.toHaveProperty('__layerTrace');
  });

  it('compares references by the files which they name', () => {
    const references = { references: ['./guide.md'] };
    const old = { ...references, __baseSource: '/one/base.prs' };

    expect(rewritten(old, { ...references, __baseSource: '/one/other.prs' })).not.toHaveProperty(
      '__layerTrace'
    );
    expect(
      rewritten(old, { ...references, __baseSource: '/two/other.prs' })['__layerTrace']
    ).toEqual([{ ...change('references'), bases: ['/one/base.prs'] }]);
  });

  it('takes a value which only the skill file has', () => {
    const fromFile: SkillFileValues = () => ({ license: 'MIT' });

    expect(rewritten({ license: 'MIT' }, {}, undefined, fromFile)).not.toHaveProperty(
      '__layerTrace'
    );
  });

  it('takes a value of the skill file for a property which is null', () => {
    const fromFile: SkillFileValues = () => ({ license: 'MIT' });
    const after = { license: null };

    expect(rewritten({ license: 'MIT' }, after, undefined, fromFile)).not.toHaveProperty(
      '__layerTrace'
    );
    expect(rewritten({ license: 'ISC' }, after, undefined, fromFile)['__layerTrace']).toEqual([
      change('license'),
    ]);
  });

  it('records an added reference of a skill with no known file', () => {
    const write = (...references: string[]): Skill =>
      skillOf(
        recordRedefinedSkills(
          skills({ references: ['./guide.md'] }),
          skills({ references }),
          'project.prs'
        )
      );

    expect(write('./guide.md')).not.toHaveProperty('__layerTrace');
    expect(write('./guide.md', './more.md')['__layerTrace']).toEqual([
      { ...change('references'), bases: [] },
    ]);
  });

  it('keeps the bases of a change when the skill still has phases', () => {
    const phases = { __composedFrom: [{ source: 'phase.prs' }] };

    const skill = rewritten({ content: 'old', ...phases }, { content: 'new', ...phases });

    expect(skill['__layerTrace']).toEqual([change('content')]);
    expect(skill[DEFINITION_BASES_KEY]).toEqual(['base.prs', 'project.prs']);
  });

  it('names the files which gave the value to a skill from another file', () => {
    const incoming: Skill = {
      __baseSource: 'lib.prs',
      __composedFrom: [{ source: 'phase.prs' }],
      __layerTrace: [change('content', 'layer.prs'), change('license', 'unrelated.prs')],
    };

    const trace = rewritten({ content: 'old' }, { content: 'new' }, incoming)['__layerTrace'];

    expect(trace).toEqual(
      ['project.prs', 'lib.prs', 'phase.prs', 'layer.prs'].map((file) => change('content', file))
    );
  });

  it('keeps the earlier changes, also for the phases which the skill loses', () => {
    const unbound: Skill = {
      property: 'model',
      source: 'x.prs',
      strategy: 'replace',
      action: 'replaced',
    };
    const before = {
      content: 'c',
      __composedFrom: [{ source: 'phase.prs' }],
      __layerTrace: [change('content', 'layer.prs'), unbound],
    };

    const skill = rewritten(before, {
      content: 'c',
      __layerTrace: [unbound, change('license', 'y.prs')],
    });

    expect(skill['__layerTrace']).toEqual([
      { ...change('content', 'layer.prs'), bases: ['base.prs', 'phase.prs'] },
      unbound,
      change('license', 'y.prs'),
    ]);
    expect(skill[DEFINITION_BASES_KEY]).toEqual(['base.prs', 'project.prs', 'phase.prs']);
  });

  it('leaves out what is no skill, a new skill and the other blocks', () => {
    const before = [block('skills', { a: 'text', same: 'x' })];
    const after = [
      block('context', { a: 'b' }),
      block('skills', { a: { content: 'c' }, added: {} }),
    ];

    expect(recordRedefinedSkills(before, after, 'project.prs')).toEqual(after);
    expect(recordRedefinedSkills([], after, 'project.prs')).toBe(after);
  });
});

it('keeps the files which define a skill when its variables are filled', () => {
  const ast = {
    type: 'Program' as const,
    uses: [],
    extends: [],
    blocks: skills({ content: 'for {{team}}', [DEFINITION_BASES_KEY]: ['base.prs'] }),
    loc,
  };

  const { blocks } = interpolateAST(ast, {
    params: new Map([['team', 'core']]),
    sourceFile: 'one.prs',
  });

  expect(skillOf(blocks)).toMatchObject({
    content: 'for core',
    [DEFINITION_BASES_KEY]: ['base.prs'],
  });
});

it('names a changed field of a sealed skill as a .prs file writes it', () => {
  const before = skills({ sealed: true, argumentHint: 'a', model: 'm', license: 'MIT' });
  const after = skills({ sealed: true, argumentHint: 'b', model: 'n', license: 'MIT' });

  const messages = findSealedMergeErrors(before, after, after).map(({ message }) => message);

  expect(messages).toEqual([
    expect.stringContaining(`Cannot change 'model' on sealed skill "a" (sealed: true)`),
    expect.stringContaining(`Cannot change 'argumentHint' on sealed skill "a" (sealed: true)`),
  ]);
});

describe('the record of a value which an argument fills', () => {
  const at = { ...loc, file: 'caller.prs' };
  const fill = (blocks: Block[]): readonly Block[] =>
    interpolateAST(
      { type: 'Program', uses: [], extends: [], blocks, loc },
      {
        params: new Map([['team', 'core']]),
        args: [{ type: 'ParamArgument', name: 'team', value: 'core', loc: at }],
        sourceFile: 'one.prs',
      }
    ).blocks;
  const filled = {
    property: 'content',
    source: 'caller.prs',
    strategy: 'replace',
    action: 'replaced',
    argument: true,
  };

  it('names the property with the parameter and no other one', () => {
    const skill = skillOf(
      fill(skills({ content: 'for {{team}}', userInvocable: true, license: null, model: 'm' }))
    );

    expect(skill['content']).toBe('for core');
    expect(skill['__layerTrace']).toEqual([filled]);
  });

  it('goes after the changes which the skill has already', () => {
    const before = change('license', 'layer.prs');

    const skill = skillOf(fill(skills({ content: '{{team}}', __layerTrace: [before] })));

    expect(skill['__layerTrace']).toEqual([before, filled]);
  });

  it('is not written to a skill which does not use the parameter', () => {
    expect(skillOf(fill(skills({ content: 'for all' })))).toEqual({ content: 'for all' });
  });

  it('leaves a block of skills which is a text a text', () => {
    const text: Block = {
      type: 'Block',
      name: 'skills',
      content: { type: 'TextContent', value: 'for {{team}}', loc },
      loc,
    };

    expect(fill([text])[0]!.content).toMatchObject({ type: 'TextContent', value: 'for core' });
  });
});
