import { describe, expect, it } from 'vitest';
import {
  allPlaces,
  composedBody,
  createValueNode,
  joinedPlaces,
  moveSkillFileValues,
  OTHER_PLACES,
  reshapedLocation,
  skillListPlaces,
  type Block,
  type ObjectContent,
  type SourceLocation,
  type Value,
  type ValueNode,
} from '../index.js';

const at = (line: number, file = 'a.prs'): SourceLocation => ({ file, line, column: 1 });
const listNode = (...items: [Value, SourceLocation][]): ValueNode => ({
  type: 'ArrayValueNode',
  elements: items.map(([value, loc]) => ({
    type: 'ArrayElementNode',
    value: createValueNode(value, loc),
    loc,
  })),
  loc: at(1),
});

/** A `@skills` block with the given nodes as the fields of its skills. */
function skillsBlock(skills: Record<string, Record<string, ValueNode>>): Block {
  const entries = Object.entries(skills).map(([name, fields]) => ({
    type: 'FieldEntry' as const,
    name,
    value: {
      type: 'ObjectValueNode' as const,
      fields: Object.entries(fields).map(([field, value]) => ({
        type: 'ObjectFieldNode' as const,
        name: field,
        value,
        loc: value.loc,
      })),
      loc: at(1),
    },
    loc: at(1),
  }));
  const body = { type: 'BlockBody' as const, shape: 'object' as const, entries, loc: at(1) };
  const content: ObjectContent = { type: 'ObjectContent', properties: {}, loc: at(1) };
  return { type: 'Block', name: 'skills', content, canonicalBody: body, loc: at(1) };
}

const content = (properties: Record<string, Value>): ObjectContent => ({
  type: 'ObjectContent',
  properties,
  loc: at(1),
});

/** The items of the tools of a skill, with their places. */
function toolPlaces(body: ReturnType<typeof composedBody>, name = 'x'): unknown {
  const entry = body.entries.find((item) => item.type === 'FieldEntry' && item.name === name);
  const skill = entry?.type === 'FieldEntry' ? entry.value : undefined;
  const tools =
    skill?.type === 'ObjectValueNode'
      ? skill.fields.find((field) => field.name === 'allowedTools')?.value
      : undefined;
  if (tools?.type !== 'ArrayValueNode') return tools?.type;
  return tools.elements.map(({ value }) => [
    value.type === 'ScalarValueNode' ? value.value : value.type,
    allPlaces(value.loc),
  ]);
}

describe('the places of a value which several files write', () => {
  it('should keep one place as it is', () => {
    expect(joinedPlaces(at(1), [])).toEqual(at(1));
    expect(joinedPlaces(at(1), [at(1)])).toEqual(at(1));
    expect(allPlaces(at(1))).toEqual([at(1)]);
  });

  it('should name each place once', () => {
    const joined = joinedPlaces(at(1), [joinedPlaces(at(2), [at(1)]), at(1, 'b.prs')]);

    expect(allPlaces(joined)).toEqual([at(1), at(2), at(1, 'b.prs')]);
  });

  it('should count a text of a SKILL.md once for two statements which hold it', () => {
    const native = reshapedLocation('Read', at(3, 'SKILL.md'));
    const parts = Object.getOwnPropertySymbols(native)[0]!;
    const heldBy = (line: number): SourceLocation => ({
      ...at(line),
      ...{ [parts]: (native as unknown as Record<symbol, unknown>)[parts] },
    });

    expect(allPlaces(joinedPlaces(heldBy(1), [heldBy(2)]))).toHaveLength(1);
  });

  it('should stay when a value moves to the statement of an @extend', () => {
    const loc = { ...reshapedLocation('Read', at(3, 'y/SKILL.md')), ...at(1) };
    const tools = listNode(['Read', { ...loc, [OTHER_PLACES]: [at(6, 'ph.prs')] }]);
    const block = skillsBlock({ x: { allowedTools: tools } });

    const moved = moveSkillFileValues(block.canonicalBody!, new Set(['x']));

    const [entry] = moved.entries;
    const skill = entry?.type === 'FieldEntry' ? entry.value : undefined;
    const list = skill?.type === 'ObjectValueNode' ? skill.fields[0]?.value : undefined;
    const item = list?.type === 'ArrayValueNode' ? list.elements[0]?.value : undefined;
    expect(allPlaces(item!.loc)[1]).toEqual(at(6, 'ph.prs'));
  });
});

describe('the body of a composed block', () => {
  const phase = (
    ...items: [Value, SourceLocation][]
  ): Parameters<typeof composedBody>[2][number] => ({
    listPlaces: skillListPlaces('p', skillsBlock({ p: { allowedTools: listNode(...items) } })),
  });
  const own = (...items: [Value, SourceLocation][]): Block =>
    skillsBlock({
      x: { description: createValueNode('d', at(1)), allowedTools: listNode(...items) },
    });

  it('should place the items of phases in their files', () => {
    const block = own(['A', at(2)], ['B', at(3)]);
    const phases = [
      phase(['B', at(6, 'p.prs')], ['C', at(7, 'p.prs')]),
      phase(['C', at(8, 'q.prs')]),
    ];

    const body = composedBody(
      block,
      content({ x: { description: 'd', allowedTools: ['A', 'B', 'C'] } }),
      phases,
      undefined
    );

    expect(toolPlaces(body)).toEqual([
      ['A', [at(2)]],
      ['B', [at(3), at(6, 'p.prs')]],
      ['C', [at(7, 'p.prs'), at(8, 'q.prs')]],
    ]);
  });

  it('should keep the place of each equal item of the skill', () => {
    const block = own(['A', at(2)], ['A', at(3)]);

    const body = composedBody(
      block,
      content({ x: { allowedTools: ['A', 'A'] } }),
      [phase(['A', at(6, 'p.prs')])],
      undefined
    );

    expect(toolPlaces(body)).toEqual([
      ['A', [at(2), at(6, 'p.prs')]],
      ['A', [at(3)]],
    ]);
  });

  it('should leave the place of an item which no list has, and a phase without lists', () => {
    const body = composedBody(
      own(['A', at(2)]),
      content({ x: { allowedTools: ['A', 'Z'] } }),
      [{}],
      undefined
    );

    expect(toolPlaces(body)).toEqual([
      ['A', [at(2)]],
      ['Z', [at(1)]],
    ]);
  });

  it('should change only the skills which got the phases, and only lists', () => {
    const block = skillsBlock({
      x: { allowedTools: createValueNode('Read', at(2)) },
      other: { allowedTools: listNode(['A', at(3)]) },
      text: { allowedTools: listNode(['A', at(4)]) },
    });

    const body = composedBody(
      block,
      content({ x: { allowedTools: 'Read' }, other: { allowedTools: ['A'] }, text: 'words' }),
      [phase(['A', at(6, 'p.prs')])],
      new Set(['x', 'text'])
    );

    expect(toolPlaces(body)).toBe('ScalarValueNode');
    expect(toolPlaces(body, 'other')).toEqual([['A', [at(3)]]]);
    expect(toolPlaces(body, 'text')).toBeUndefined();
  });

  it('should place each tool of a list which is written as one text', () => {
    const block = skillsBlock({ x: { allowedTools: createValueNode('A, B', at(2)) } });
    const text = skillsBlock({ p: { allowedTools: createValueNode('B C', at(6, 'p.prs')) } });

    const body = composedBody(
      block,
      content({ x: { allowedTools: ['A', 'B', 'C'] } }),
      [{ listPlaces: skillListPlaces('p', text) }],
      undefined
    );

    expect(toolPlaces(body)).toEqual([
      ['A', [at(2)]],
      ['B', [at(2), at(6, 'p.prs')]],
      ['C', [at(6, 'p.prs')]],
    ]);
  });

  it('should work for a block without a canonical body', () => {
    const block = { ...own(), canonicalBody: undefined };
    const places = skillListPlaces('x', block);

    const body = composedBody(
      { ...block, content: content({ x: {} }) },
      content({ x: { allowedTools: ['A'] } }),
      [phase(['A', at(6, 'p.prs')])],
      undefined
    );

    expect(places.allowedTools.size).toBe(0);
    expect(toolPlaces(body)).toEqual([['A', [at(6, 'p.prs')]]]);
  });
});
