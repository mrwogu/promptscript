import { describe, expect, it } from 'vitest';
import type { Block, Value } from '../types/index.js';
import {
  keepMergedReferenceSources,
  listSkillReferences,
  recordCreatedReferenceSources,
  recordOverrideReferenceSources,
  skillReferenceSources,
} from '../skill-references.js';

describe('skillReferenceSources', () => {
  it('orders the file that defines the skill before the block file', () => {
    const sources = skillReferenceSources({ __baseSource: '/r/a/SKILL.md' }, '/r/a');

    expect(sources).toEqual(['/r/a/SKILL.md', '/r/a']);
  });

  it('skips missing, empty and repeated files', () => {
    expect(skillReferenceSources({ __baseSource: '/r/p.prs' }, '/r/p.prs')).toEqual(['/r/p.prs']);
    expect(skillReferenceSources({ __baseSource: 1 }, '')).toEqual([]);
  });

  it('takes the file of @extend for a path that it added', () => {
    const skill = { __baseSource: '/r/a/SKILL.md', __referenceSources: { 'l.md': '/p/x.prs' } };

    expect(skillReferenceSources(skill, '/r/a', 'l.md')).toEqual(['/p/x.prs']);
    expect(skillReferenceSources(skill, '/r/a', 'r.md')).toEqual(['/r/a/SKILL.md', '/r/a']);
  });

  it('takes every recorded file of a path in order', () => {
    const skill = { __baseSource: '/p/x.prs', __referenceSources: { 'a.md': ['/r/b.prs', '/p'] } };

    expect(skillReferenceSources(skill, '/p', 'a.md')).toEqual(['/r/b.prs', '/p']);
  });

  it('does not take a recorded value which is no file', () => {
    const skill = { __baseSource: '/p/x.prs', __referenceSources: { 'a.md': [1, ''] } };

    expect(skillReferenceSources(skill, '/p/x.prs', 'a.md')).toEqual(['/p/x.prs']);
  });
});

/** A block with these skills, as the resolver places it in `file`. */
function skillsIn(file: string, skills: Record<string, Value>, text?: string): Block {
  const loc = { file, line: 1, column: 1 };
  const content = text
    ? ({ type: 'MixedContent', text: { type: 'TextContent', value: text, loc } } as const)
    : ({ type: 'ObjectContent' } as const);
  return { type: 'Block', name: 'skills', content: { ...content, properties: skills, loc }, loc };
}

const skillOf = (blocks: Block[]): Value | undefined => {
  const content = blocks.find(({ name }) => name === 'skills')?.content;
  return content && 'properties' in content ? content.properties['s'] : undefined;
};

const base = { __baseSource: '/r/b.prs', references: ['a.md', 'both.md'] };

describe('keepMergedReferenceSources', () => {
  it.each([undefined, 'text'])('keeps the files of both skills in a block with %s', (text) => {
    const local = { __baseSource: '/p/x.prs', references: ['both.md', 'own.md'] };
    const merged = { __baseSource: '/p/x.prs', references: ['a.md', 'both.md', 'own.md'] };

    const blocks = keepMergedReferenceSources(
      [skillsIn('/r/b.prs', { s: base }, text)],
      [skillsIn('/p/x.prs', { s: local }, text)],
      [skillsIn('/p/x.prs', { s: merged }, text)]
    );

    expect(skillOf(blocks)).toEqual({
      ...merged,
      __referenceSources: {
        'a.md': ['/r/b.prs'],
        'both.md': ['/r/b.prs', '/p/x.prs'],
        'own.md': ['/p/x.prs'],
      },
    });
  });

  it('keeps the file which an @extend of the inherited file recorded', () => {
    const inherited = { ...base, __referenceSources: { 'a.md': '/r/overlay.prs' } };

    const blocks = keepMergedReferenceSources(
      [skillsIn('/r/b.prs', { s: inherited })],
      [skillsIn('/p/x.prs', { s: { __baseSource: '/p/x.prs' } })],
      [skillsIn('/p/x.prs', { s: { ...inherited, __baseSource: '/p/x.prs' } })]
    );

    expect(skillOf(blocks)).toMatchObject({
      __referenceSources: { 'a.md': ['/r/overlay.prs'], 'both.md': ['/r/b.prs'] },
    });
  });

  it.each<[string, Block[], Block[]]>([
    ['only one side has the skill', [skillsIn('/r/b.prs', { s: base })], []],
    [
      'no side has references',
      [skillsIn('/r/b.prs', { s: { description: 'd' } })],
      [skillsIn('/p/x.prs', { s: { description: 'e' } })],
    ],
    [
      'a skill is no object',
      [skillsIn('/r/b.prs', { s: 'text' })],
      [skillsIn('/p/x.prs', { s: base })],
    ],
  ])('changes nothing when %s', (_name, inherited, local) => {
    const other = { ...skillsIn('/p/x.prs', {}), name: 'standards' };
    const merged = [skillsIn('/p/x.prs', { s: base, t: 'text' }), other];

    expect(keepMergedReferenceSources(inherited, local, merged)).toEqual(merged);
  });

  it('leaves a block which is a text as it is', () => {
    const loc = { file: '/p/x.prs', line: 1, column: 1 };
    const text: Block = {
      type: 'Block',
      name: 'skills',
      content: { type: 'TextContent', value: 't', loc },
      loc,
    };

    expect(keepMergedReferenceSources([text], [text], [text])).toEqual([text]);
  });
});

describe('recordOverrideReferenceSources', () => {
  const before = [skillsIn('/r/b.prs', { s: base })];

  it('looks for a new path next to the @override first and keeps the file of the others', () => {
    const after = [skillsIn('/r/b.prs', { s: { ...base, references: ['a.md', 'new.md'] } })];

    const blocks = recordOverrideReferenceSources(before, after, '/p/x.prs');

    expect(skillOf(blocks)).toMatchObject({
      __referenceSources: { 'a.md': ['/r/b.prs'], 'new.md': ['/p/x.prs', '/r/b.prs'] },
    });
  });

  it('records only the first file which has the new path next to it', () => {
    const after = [skillsIn('/r/b.prs', { s: { ...base, references: ['a.md', 'new.md'] } })];

    const blocks = recordOverrideReferenceSources(
      before,
      after,
      '/p/x.prs',
      (file, path) => file === '/r/b.prs' && path === 'new.md'
    );

    expect(skillOf(blocks)).toMatchObject({
      __referenceSources: { 'a.md': ['/r/b.prs'], 'new.md': ['/r/b.prs'] },
    });
  });

  it('records the files of a skill which lost its own file', () => {
    const after = [skillsIn('/r', { s: { references: ['a.md'] } })];

    const blocks = recordOverrideReferenceSources(before, after, '/p/x.prs');

    expect(skillOf(blocks)).toMatchObject({ __referenceSources: { 'a.md': ['/r/b.prs'] } });
  });

  it('records the file of the @override for a new skill', () => {
    const after = [skillsIn('/r/b.prs', { s: { references: ['a.md'] } })];

    const blocks = recordOverrideReferenceSources([skillsIn('/r/b.prs', {})], after, '/p/x.prs');

    expect(skillOf(blocks)).toMatchObject({ __referenceSources: { 'a.md': ['/p/x.prs'] } });
  });

  it('changes nothing when the skill has no new path', () => {
    const after = [skillsIn('/r/b.prs', { s: { ...base, description: 'n' } })];

    expect(recordOverrideReferenceSources(before, after, '/p/x.prs')).toEqual(after);
  });
});

describe('listSkillReferences', () => {
  it('lists the paths of each skill, also of text blocks and next to a text', () => {
    const loc = { file: 'x.prs', line: 1, column: 1 };
    const a = { references: ['a.md', { type: 'TextContent', value: ' b.md\n', loc }, 1] };
    const properties = { a, text: 'T', none: { description: 'd' }, one: { references: 'c.md' } };
    const skills = { name: 'skills', content: { type: 'MixedContent', properties } };
    const others = [
      { name: 'skills', content: { type: 'TextContent', value: 'T' } },
      { name: 'agents', content: { properties } },
    ];

    expect(listSkillReferences([skills, ...others])).toEqual([
      { reference: 'a.md', skill: a, block: skills },
      { reference: 'b.md', skill: a, block: skills },
    ]);
  });
});

describe('recordCreatedReferenceSources', () => {
  const loc = { file: '/r/b.prs', line: 1, column: 1 };
  const block = (properties: Record<string, Value>): Block => ({
    type: 'Block',
    name: 'skills',
    content: { type: 'ObjectContent', properties, loc },
    loc,
  });

  it('should record the file of the @extend for a skill which it creates only', () => {
    const s = { references: ['s.md'] };

    const result = recordCreatedReferenceSources(
      block({ s }),
      block({ s, z: { references: ['z.md'] }, plain: { description: 'd' } }),
      '/p.prs'
    );

    expect(result.content).toMatchObject({
      properties: {
        s,
        z: { references: ['z.md'], __referenceSources: { 'z.md': ['/p.prs'] } },
        plain: { description: 'd' },
      },
    });
    expect(result.content).not.toHaveProperty('properties.s.__referenceSources');
  });
});
