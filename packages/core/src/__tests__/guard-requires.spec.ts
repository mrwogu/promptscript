import { describe, it, expect } from 'vitest';
import { CircularGuardRequiresError } from '../errors/index.js';
import type { Program, Block, ObjectContent, TextContent, Value } from '../types/index.js';
import { resolveGuardRequires } from '../guard-requires.js';

const loc = { file: '<test>', line: 1, column: 1 };

function createProgram({ blocks }: { blocks: Block[] }): Program {
  return { type: 'Program', loc, uses: [], extends: [], blocks };
}

function createBlock(name: string, content: Block['content']): Block {
  return { type: 'Block', loc, name, content };
}

function createObjectContent(properties: Record<string, Value>): ObjectContent {
  return { type: 'ObjectContent', loc, properties };
}

function createTextContent(value: string): TextContent {
  return { type: 'TextContent', loc, value };
}

function guardsProgram(guards: Record<string, Value>): Program {
  return createProgram({ blocks: [createBlock('guards', createObjectContent(guards))] });
}

function propertiesOf(program: Program): Record<string, Value> {
  return (program.blocks[0]!.content as ObjectContent).properties;
}

describe('resolveGuardRequires', () => {
  it('should inject __resolvedRequires for local guard dependencies', () => {
    const ast = guardsProgram({
      'auth-check': {
        content: 'Check authentication',
        requires: ['logging'],
      },
      logging: {
        content: 'Enable logging',
      },
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });

    const guardsBlock = result.blocks[0]!;
    expect(guardsBlock.content.type).toBe('ObjectContent');
    const props = (guardsBlock.content as ObjectContent).properties;
    const authCheck = props['auth-check'] as Record<string, unknown>;
    expect(authCheck['__resolvedRequires']).toEqual([
      { name: 'logging', content: 'Enable logging' },
    ]);
  });

  it('should read a required name which is a text block', () => {
    const ast = guardsProgram({
      a: { requires: [createTextContent(' b ') as unknown as Value] },
      b: { content: 'Guard B' },
    });

    const a = propertiesOf(resolveGuardRequires(ast, { maxDepth: 3 }))['a'];

    expect(a).toMatchObject({ __resolvedRequires: [{ name: 'b', content: 'Guard B' }] });
  });

  it('should resolve transitive dependencies (a->b->c)', () => {
    const ast = guardsProgram({
      a: {
        content: 'Guard A',
        requires: ['b'],
      },
      b: {
        content: 'Guard B',
        requires: ['c'],
      },
      c: {
        content: 'Guard C',
      },
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });

    const props = propertiesOf(result);
    const a = props['a'] as Record<string, unknown>;
    expect(a['__resolvedRequires']).toEqual([
      { name: 'c', content: 'Guard C' },
      { name: 'b', content: 'Guard B' },
    ]);
  });

  it('should deduplicate resolved guards (a requires b and c, b requires c)', () => {
    const ast = guardsProgram({
      a: {
        content: 'Guard A',
        requires: ['b', 'c'],
      },
      b: {
        content: 'Guard B',
        requires: ['c'],
      },
      c: {
        content: 'Guard C',
      },
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });

    const props = propertiesOf(result);
    const a = props['a'] as Record<string, unknown>;
    const resolved = a['__resolvedRequires'] as Array<{ name: string; content: string }>;

    // c should appear only once despite being required by both a and b
    const cEntries = resolved.filter((r) => r.name === 'c');
    expect(cEntries).toHaveLength(1);

    expect(resolved).toEqual([
      { name: 'c', content: 'Guard C' },
      { name: 'b', content: 'Guard B' },
    ]);
  });

  it('should throw CircularGuardRequiresError on cycle (a->b->a)', () => {
    const ast = guardsProgram({
      a: {
        content: 'Guard A',
        requires: ['b'],
      },
      b: {
        content: 'Guard B',
        requires: ['a'],
      },
    });

    let thrown: unknown;
    try {
      resolveGuardRequires(ast, { maxDepth: 3 });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(CircularGuardRequiresError);
    expect(thrown).toHaveProperty('location', ast.blocks[0]!.loc);
  });

  it('should respect maxDepth limit (depth=2 means a->b->c but NOT c->d)', () => {
    const ast = guardsProgram({
      a: {
        content: 'Guard A',
        requires: ['b'],
      },
      b: {
        content: 'Guard B',
        requires: ['c'],
      },
      c: {
        content: 'Guard C',
        requires: ['d'],
      },
      d: {
        content: 'Guard D',
      },
    });

    const result = resolveGuardRequires(ast, { maxDepth: 2 });

    const props = propertiesOf(result);
    const a = props['a'] as Record<string, unknown>;
    const resolved = a['__resolvedRequires'] as Array<{ name: string; content: string }>;

    // a->b (depth 1), b->c (depth 2), c->d would be depth 3 which exceeds maxDepth=2
    const names = resolved.map((r) => r.name);
    expect(names).toContain('b');
    expect(names).toContain('c');
    expect(names).not.toContain('d');
  });

  it('should return ast unchanged when no guards block exists', () => {
    const ast = createProgram({
      blocks: [createBlock('identity', createObjectContent({ role: 'assistant' }))],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    expect(result).toBe(ast);
  });

  it('should return ast unchanged when no guard has requires', () => {
    const ast = guardsProgram({
      'auth-check': {
        content: 'Check authentication',
      },
      logging: {
        content: 'Enable logging',
      },
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    expect(result).toBe(ast);
  });

  it('should skip AST node types like TextContent entries in guard properties', () => {
    const ast = guardsProgram({
      // A TextContent AST node sitting as a property value — should be skipped
      text: createTextContent('Some raw text'),
      a: {
        content: 'Guard A',
        requires: ['b'],
      },
      b: {
        content: 'Guard B',
      },
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    const props = propertiesOf(result);
    const a = props['a'] as Record<string, unknown>;
    expect(a['__resolvedRequires']).toEqual([{ name: 'b', content: 'Guard B' }]);
  });

  it('should cap resolution at MAX_GUARD_COUNT (100)', () => {
    // Create a chain of 120 guards where guard-0 requires guard-1, guard-1 requires guard-2, etc.
    // But since maxDepth also limits, we use a wide fan: one guard requiring 110 others
    const properties: Record<string, Value> = {};
    const depNames: string[] = [];
    for (let i = 0; i < 110; i++) {
      const name = `dep-${i}`;
      depNames.push(name);
      properties[name] = {
        content: `Content ${i}`,
      };
    }
    properties['root'] = {
      content: 'Root guard',
      requires: depNames,
    };

    const ast = guardsProgram(properties);

    const result = resolveGuardRequires(ast, { maxDepth: 1 });
    const props = propertiesOf(result);
    const root = props['root'] as Record<string, unknown>;
    const resolved = root['__resolvedRequires'] as Array<{ name: string; content: string }>;
    // Should be capped at 100
    expect(resolved).toHaveLength(100);
  });

  it('should not add a guard after its requires filled the result', () => {
    const names = Array.from({ length: 99 }, (_, i) => `dep-${i}`);
    const ast = guardsProgram({
      ...Object.fromEntries([...names, 'b', 'c'].map((name) => [name, { content: name }])),
      a: { content: 'A', requires: ['b', 'c'] },
      root: { content: 'Root', requires: [...names, 'a'] },
    });

    const root = propertiesOf(resolveGuardRequires(ast, { maxDepth: 3 }))['root'];

    expect((root as Record<string, unknown[]>)['__resolvedRequires']).toHaveLength(100);
  });

  it('should clamp maxDepth=0 to 1', () => {
    const ast = guardsProgram({
      a: {
        content: 'Guard A',
        requires: ['b'],
      },
      b: {
        content: 'Guard B',
        requires: ['c'],
      },
      c: {
        content: 'Guard C',
      },
    });

    // maxDepth=0 should be clamped to 1, so a->b resolves, but b->c does NOT recurse
    const result = resolveGuardRequires(ast, { maxDepth: 0 });
    const props = propertiesOf(result);
    const a = props['a'] as Record<string, unknown>;
    const resolved = a['__resolvedRequires'] as Array<{ name: string; content: string }>;
    // With effectiveMaxDepth=1, depth starts at 1 which is NOT < 1, so no recursion
    // Only direct dependency b is resolved
    expect(resolved).toEqual([{ name: 'b', content: 'Guard B' }]);
  });

  it('should return ast unchanged when guards block is not ObjectContent', () => {
    const ast = createProgram({
      blocks: [createBlock('guards', createTextContent('Some text'))],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    expect(result).toBe(ast);
  });

  it('should return original value when guard has requires but all deps are missing from map', () => {
    const ast = guardsProgram({
      a: {
        content: 'Guard A',
        requires: ['nonexistent'],
      },
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    const props = propertiesOf(result);
    // 'a' has requires but 'nonexistent' is not in the map, so resolved is empty → original value kept
    const a = props['a'] as Record<string, unknown>;
    expect(a['__resolvedRequires']).toBeUndefined();
  });

  it('should handle guard content that is neither string nor TextContent', () => {
    const ast = guardsProgram({
      a: {
        content: 'Guard A',
        requires: ['b'],
      },
      b: {
        // content is a number — extractContent returns undefined
        content: 42,
      },
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    const props = propertiesOf(result);
    const a = props['a'] as Record<string, unknown>;
    // b was visited but content extraction returned undefined, so it's not in resolved → original value kept
    expect(a['__resolvedRequires']).toBeUndefined();
  });

  it('should handle collectDeps called on guard with no requires', () => {
    // Guard 'a' requires 'b', but 'b' is not in the guardsMap at all (filtered out)
    // guardProps not found in collectDeps
    const ast = guardsProgram({
      a: {
        content: 'Guard A',
        requires: ['b'],
      },
      // 'b' is a primitive, not an object → won't be added to guardsMap
      b: 'just a string',
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    const props = propertiesOf(result);
    const a = props['a'] as Record<string, unknown>;
    // 'b' not in guardsMap → skip → empty resolved
    expect(a['__resolvedRequires']).toBeUndefined();
  });

  it('should stop at 100 guards when the required guards require one more', () => {
    // Guard 'root' requires 100 deps, each of which requires 'extra'
    const properties: Record<string, Value> = {};
    const depNames: string[] = [];
    for (let i = 0; i < 100; i++) {
      const name = `dep-${i}`;
      depNames.push(name);
      properties[name] = {
        content: `Content ${i}`,
        requires: ['extra'],
      };
    }
    properties['extra'] = {
      content: 'Extra guard',
    };
    properties['root'] = {
      content: 'Root guard',
      requires: depNames,
    };

    const ast = guardsProgram(properties);

    // 'extra' is one of the 100, so the last dep of 'root' is left out
    const result = resolveGuardRequires(ast, { maxDepth: 2 });
    const props = propertiesOf(result);
    const root = props['root'] as Record<string, unknown>;
    const resolved = root['__resolvedRequires'] as Array<{ name: string }>;
    expect(resolved).toHaveLength(100);
  });

  it('should handle TextContent objects as guard content', () => {
    const ast = guardsProgram({
      a: {
        content: createTextContent('Guard A content from TextContent'),
        requires: ['b'],
      },
      b: {
        content: createTextContent('Guard B content from TextContent'),
      },
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });

    const props = propertiesOf(result);
    const a = props['a'] as Record<string, unknown>;
    expect(a['__resolvedRequires']).toEqual([
      { name: 'b', content: 'Guard B content from TextContent' },
    ]);
  });
});

describe('resolveGuardRequires with entries which are wrong or incomplete', () => {
  const resolve = (properties: Record<string, Value>): Program =>
    resolveGuardRequires(guardsProgram(properties), { maxDepth: 3 });

  it('refuses a guard which requires itself', () => {
    expect(() => resolve({ a: { content: 'A', requires: ['a'] } })).toThrow(
      CircularGuardRequiresError
    );
  });

  it('adds a required guard without content with an empty text', () => {
    const result = resolve({ a: { content: 'A', requires: ['b'] }, b: { applyTo: ['*'] } });

    expect(result.blocks[0]!.content).toMatchObject({
      properties: { a: { __resolvedRequires: [{ name: 'b', content: '' }] } },
    });
  });

  it('reads no requires from a value which is not a list', () => {
    const properties = { a: { content: 'A', requires: 'b' }, b: { content: 'B' } };

    const result = resolve(properties);

    expect(result.blocks[0]!.content).toMatchObject({ properties });
    expect(result.blocks[0]!.content).not.toHaveProperty('properties.a.__resolvedRequires');
  });

  it('adds the guards which exist and skips the other names', () => {
    const result = resolve({ a: { content: 'A', requires: ['zz', 'b'] }, b: { content: 'B' } });

    expect(result.blocks[0]!.content).toMatchObject({
      properties: { a: { __resolvedRequires: [{ name: 'b', content: 'B' }] } },
    });
  });
});

describe('resolveGuardRequires with guards reached by ways of different length', () => {
  const names = (result: Program, name: string): string[] => {
    const guard = propertiesOf(result)[name] as Record<string, unknown>;
    return (guard['__resolvedRequires'] as Array<{ name: string }>).map((dep) => dep.name);
  };
  const guards = (graph: Record<string, string[]>): Program =>
    guardsProgram(
      Object.fromEntries(
        Object.entries(graph).map(([name, requires]) => [name, { content: name, requires }])
      )
    );
  // From `a`, `c` is one step away, and three steps away through `b` and `d`
  const graph = { b: ['d'], d: ['c'], c: ['e'], e: [] };

  it.each([
    [
      ['b', 'c'],
      ['c', 'd', 'b', 'e'],
    ],
    [
      ['c', 'b'],
      ['e', 'c', 'd', 'b'],
    ],
  ])('adds every guard inside the limit for requires %j', (requires, expected) => {
    const result = resolveGuardRequires(guards({ a: requires, ...graph }), { maxDepth: 3 });

    expect(names(result, 'a')).toEqual(expected);
  });

  it.each([[['b', 'c']], [['c', 'b']]])(
    'finds a circle inside the limit for requires %j',
    (requires) => {
      const ast = guards({ a: requires, b: ['d'], d: ['c'], c: ['a'] });

      expect(() => resolveGuardRequires(ast, { maxDepth: 3 })).toThrow(CircularGuardRequiresError);
    }
  );

  it('adds each guard of a wide and deep graph once', () => {
    // 9 layers of 10 guards, each of which requires all guards of the next layer
    const layer = (level: number): string[] =>
      level > 8 ? [] : Array.from({ length: 10 }, (_, index) => `g${level}-${index}`);
    const graph = Object.fromEntries(
      Array.from({ length: 9 }, (_, level) =>
        layer(level).map((name) => [name, layer(level + 1)])
      ).flat()
    );
    // The long way to each layer comes first
    const root = [...layer(0), ...layer(4), ...layer(8)];

    const result = resolveGuardRequires(guards({ root, ...graph }), { maxDepth: 20 });

    expect(new Set(names(result, 'root')).size).toBe(90);
    expect(names(result, 'root')).toHaveLength(90);
  });
});

describe('resolveGuardRequires with a block which has a text', () => {
  it('adds the required guards and keeps the text', () => {
    const ast = createProgram({
      blocks: [
        createBlock('guards', {
          type: 'MixedContent',
          text: createTextContent('Text'),
          properties: {
            a: { content: 'A', requires: ['b'] },
            b: { content: 'B' },
          },
          loc: loc,
        }),
      ],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });

    expect(result.blocks[0]!.content).toMatchObject({
      type: 'MixedContent',
      text: { value: 'Text' },
      properties: { a: { __resolvedRequires: [{ name: 'b', content: 'B' }] } },
    });
  });
});
