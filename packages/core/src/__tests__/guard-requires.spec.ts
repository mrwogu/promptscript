import { describe, it, expect } from 'vitest';
import { CircularGuardRequiresError } from '../errors/index.js';
import type { Program, Block, ObjectContent, TextContent, Value } from '../types/index.js';
import { resolveGuardRequires } from '../guard-requires.js';

const createLoc = () => ({ file: '<test>', line: 1, column: 1 });

const createProgram = (overrides: Partial<Program> = {}): Program => ({
  type: 'Program',
  uses: [],
  blocks: [],
  extends: [],
  loc: createLoc(),
  ...overrides,
});

const createBlock = (name: string, content: Block['content']): Block => ({
  type: 'Block',
  name,
  content,
  loc: createLoc(),
});

const createObjectContent = (properties: Record<string, Value>): ObjectContent => ({
  type: 'ObjectContent',
  properties,
  loc: createLoc(),
});

const createTextContent = (value: string): TextContent => ({
  type: 'TextContent',
  value,
  loc: createLoc(),
});

describe('resolveGuardRequires', () => {
  it('should inject __resolvedRequires for local guard dependencies', () => {
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
            'auth-check': {
              content: 'Check authentication',
              requires: ['logging'],
            },
            logging: {
              content: 'Enable logging',
            },
          })
        ),
      ],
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

  it('should resolve transitive dependencies (a->b->c)', () => {
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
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
          })
        ),
      ],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });

    const props = (result.blocks[0]!.content as ObjectContent).properties;
    const a = props['a'] as Record<string, unknown>;
    expect(a['__resolvedRequires']).toEqual([
      { name: 'c', content: 'Guard C' },
      { name: 'b', content: 'Guard B' },
    ]);
  });

  it('should deduplicate resolved guards (a requires b and c, b requires c)', () => {
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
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
          })
        ),
      ],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });

    const props = (result.blocks[0]!.content as ObjectContent).properties;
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
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
            a: {
              content: 'Guard A',
              requires: ['b'],
            },
            b: {
              content: 'Guard B',
              requires: ['a'],
            },
          })
        ),
      ],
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
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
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
          })
        ),
      ],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 2 });

    const props = (result.blocks[0]!.content as ObjectContent).properties;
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
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
            'auth-check': {
              content: 'Check authentication',
            },
            logging: {
              content: 'Enable logging',
            },
          })
        ),
      ],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    expect(result).toBe(ast);
  });

  it('should skip AST node types like TextContent entries in guard properties', () => {
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
            // A TextContent AST node sitting as a property value — should be skipped
            text: createTextContent('Some raw text'),
            a: {
              content: 'Guard A',
              requires: ['b'],
            },
            b: {
              content: 'Guard B',
            },
          })
        ),
      ],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    const props = (result.blocks[0]!.content as ObjectContent).properties;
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

    const ast = createProgram({
      blocks: [createBlock('guards', createObjectContent(properties))],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 1 });
    const props = (result.blocks[0]!.content as ObjectContent).properties;
    const root = props['root'] as Record<string, unknown>;
    const resolved = root['__resolvedRequires'] as Array<{ name: string; content: string }>;
    // Should be capped at 100
    expect(resolved).toHaveLength(100);
  });

  it('should clamp maxDepth=0 to 1', () => {
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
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
          })
        ),
      ],
    });

    // maxDepth=0 should be clamped to 1, so a->b resolves, but b->c does NOT recurse
    const result = resolveGuardRequires(ast, { maxDepth: 0 });
    const props = (result.blocks[0]!.content as ObjectContent).properties;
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

  it('should return original value when guard has requires but all deps are missing from map (line 99)', () => {
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
            a: {
              content: 'Guard A',
              requires: ['nonexistent'],
            },
          })
        ),
      ],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    const props = (result.blocks[0]!.content as ObjectContent).properties;
    // 'a' has requires but 'nonexistent' is not in the map, so resolved is empty → original value kept (line 210)
    const a = props['a'] as Record<string, unknown>;
    expect(a['__resolvedRequires']).toBeUndefined();
  });

  it('should handle guard content that is neither string nor TextContent (line 38)', () => {
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
            a: {
              content: 'Guard A',
              requires: ['b'],
            },
            b: {
              // content is a number — extractContent returns undefined
              content: 42,
            },
          })
        ),
      ],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    const props = (result.blocks[0]!.content as ObjectContent).properties;
    const a = props['a'] as Record<string, unknown>;
    // b was visited but content extraction returned undefined, so it's not in resolved → original value kept
    expect(a['__resolvedRequires']).toBeUndefined();
  });

  it('should handle collectDeps called on guard with no requires (line 74)', () => {
    // Guard 'a' requires 'b', but 'b' is not in the guardsMap at all (filtered out)
    // This tests line 74: guardProps not found in collectDeps
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
            a: {
              content: 'Guard A',
              requires: ['b'],
            },
            // 'b' is a primitive, not an object → won't be added to guardsMap
            b: 'just a string',
          })
        ),
      ],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });
    const props = (result.blocks[0]!.content as ObjectContent).properties;
    const a = props['a'] as Record<string, unknown>;
    // 'b' not in guardsMap → skip → empty resolved
    expect(a['__resolvedRequires']).toBeUndefined();
  });

  it('should hit MAX_GUARD_COUNT at top of collectDeps (line 69)', () => {
    // Create a setup where collectDeps is called recursively after result already has 100 items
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

    const ast = createProgram({
      blocks: [createBlock('guards', createObjectContent(properties))],
    });

    // maxDepth=2 allows recursion into each dep's requires
    // After resolving 100 deps, collectDeps for 'extra' should hit the top-of-function cap
    const result = resolveGuardRequires(ast, { maxDepth: 2 });
    const props = (result.blocks[0]!.content as ObjectContent).properties;
    const root = props['root'] as Record<string, unknown>;
    const resolved = root['__resolvedRequires'] as Array<{ name: string }>;
    expect(resolved).toHaveLength(100);
  });

  it('should handle TextContent objects as guard content', () => {
    const ast = createProgram({
      blocks: [
        createBlock(
          'guards',
          createObjectContent({
            a: {
              content: createTextContent('Guard A content from TextContent'),
              requires: ['b'],
            },
            b: {
              content: createTextContent('Guard B content from TextContent'),
            },
          })
        ),
      ],
    });

    const result = resolveGuardRequires(ast, { maxDepth: 3 });

    const props = (result.blocks[0]!.content as ObjectContent).properties;
    const a = props['a'] as Record<string, unknown>;
    expect(a['__resolvedRequires']).toEqual([
      { name: 'b', content: 'Guard B content from TextContent' },
    ]);
  });
});

describe('resolveGuardRequires with entries which are wrong or incomplete', () => {
  const resolve = (properties: Record<string, Value>): Program =>
    resolveGuardRequires(
      createProgram({ blocks: [createBlock('guards', createObjectContent(properties))] }),
      { maxDepth: 3 }
    );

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
          loc: createLoc(),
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
