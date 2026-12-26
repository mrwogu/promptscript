import { describe, expect, it } from 'vitest';
import { blockContentToBody } from '../canonical-ast.js';
import {
  joinedSeal,
  keepSeals,
  recordSeals,
  SEALED_BY_KEY,
  skillSeals,
  withForeignSeals,
  withoutSeals,
} from '../skill-seals.js';
import type { Block, ObjectContent, Program, Value } from '../types/index.js';

const loc = { file: 'test.prs', line: 1, column: 1 };

function block(properties: Record<string, Value>, name = 'skills'): Block {
  const content: ObjectContent = { type: 'ObjectContent', properties, loc };
  return { type: 'Block', name, content, canonicalBody: blockContentToBody(content), loc };
}

function program(...blocks: Block[]): Program {
  return { type: 'Program', uses: [], blocks, extends: [], loc };
}

function skillOf(blocks: readonly Block[], name = 's'): Record<string, Value> {
  return (blocks[0]!.content as ObjectContent).properties[name] as Record<string, Value>;
}

describe('recordSeals', () => {
  it('should record each file which seals more names', () => {
    const first = recordSeals(program(block({ s: { sealed: ['content'] } })), 'a.prs');
    const same = recordSeals(first, 'b.prs');
    const more = recordSeals(
      program(block({ s: { ...skillOf(first.blocks), sealed: ['content', 'description'] } })),
      'b.prs'
    );
    const all = recordSeals(
      program(block({ s: { ...skillOf(more.blocks), sealed: true } })),
      'c.prs'
    );
    const after = recordSeals(all, 'd.prs');

    expect(same).toBe(first);
    expect(skillSeals(skillOf(all.blocks)).map(({ file }) => file)).toEqual([
      'a.prs',
      'b.prs',
      'c.prs',
    ]);
    expect(after).toBe(all);
  });

  it('should keep what has no sealed skill', () => {
    const text: Block = {
      ...block({}),
      content: { type: 'TextContent', value: 'x', loc },
    };
    const ast = program(
      block({ s: { sealed: true } }, 'context'),
      text,
      block({ s: 'x', t: { content: 'c' } })
    );

    expect(recordSeals(ast, 'a.prs')).toBe(ast);
  });
});

describe('keepSeals', () => {
  it('should give the seals to a skill which was replaced', () => {
    const before = recordSeals(
      program(block({ s: { sealed: true }, t: { content: 'c' } })),
      'a.prs'
    );
    const own = [{ file: 'b.prs', sealed: true }] as unknown as Value;

    const kept = keepSeals(before.blocks, [
      block({ s: { content: 'n' }, t: { content: 'n' }, u: { [SEALED_BY_KEY]: own } }),
    ]);

    expect(skillSeals(skillOf(kept))).toEqual([{ file: 'a.prs', sealed: true }]);
    expect(skillSeals(skillOf(kept, 't'))).toEqual([]);
    expect(skillSeals(skillOf(kept, 'u'))).toEqual([{ file: 'b.prs', sealed: true }]);
  });
});

describe('joinedSeal', () => {
  it.each<[Value[], Value | undefined]>([
    [[], undefined],
    [
      [['content'], ['content', 'description']],
      ['content', 'description'],
    ],
    [[['content'], true], true],
  ])('should join %j', (seals, expected) => {
    expect(joinedSeal(seals.map((sealed) => ({ file: 'a.prs', sealed })))).toEqual(expected);
  });
});

describe('withForeignSeals', () => {
  it('should keep only what the foreign files seal', () => {
    const seals = [
      { file: 'own.prs', sealed: ['content'] },
      { file: 'base.prs', sealed: ['description'] },
    ] as unknown as Value;
    const blocks = [
      block({
        s: { sealed: true, [SEALED_BY_KEY]: seals },
        t: { sealed: true, content: 'c' },
        u: { content: 'c' },
      }),
    ];

    const result = withForeignSeals(blocks, (file) => file === 'base.prs');

    expect(skillOf(result)['sealed']).toEqual(['description']);
    expect(skillOf(result, 't')).toEqual({ content: 'c' });
    expect(skillOf(result, 'u')).toEqual({ content: 'c' });
  });
});

describe('withoutSeals', () => {
  it('should remove the files from the content and the body', () => {
    const recorded = recordSeals(program(block({ s: { sealed: true } })), 'a.prs');
    const withBody = program(
      {
        ...recorded.blocks[0]!,
        canonicalBody: blockContentToBody(recorded.blocks[0]!.content),
      },
      { ...recorded.blocks[0]!, canonicalBody: undefined }
    );

    const result = withoutSeals(withBody);

    expect(JSON.stringify(result.blocks)).not.toContain(SEALED_BY_KEY);
    expect(result.blocks[1]?.canonicalBody).toBeUndefined();
  });

  it('should keep the fields of a body which has no seals', () => {
    const sealed = block({ s: { [SEALED_BY_KEY]: [] } });
    const plain = block({ s: { content: 'c' }, t: 'x' });
    const result = withoutSeals(program({ ...sealed, canonicalBody: plain.canonicalBody }));

    expect(result.blocks[0]?.canonicalBody).toEqual(plain.canonicalBody);
  });

  it('should keep a program without seals', () => {
    const ast = program(block({ s: { content: 'c' } }));

    expect(withoutSeals(ast)).toBe(ast);
  });
});
