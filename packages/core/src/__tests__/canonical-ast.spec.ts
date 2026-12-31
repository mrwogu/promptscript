import { describe, expect, it } from 'vitest';
import type {
  Block,
  BlockBody,
  BlockContent,
  BlockEntry,
  ExtendBlock,
  ObjectFieldNode,
  Program,
  ValueNode,
  ObjectValueNode,
  ArrayValueNode,
} from '../types/ast.js';
import type { ObjectContent, SourceLocation, Value } from '../types/index.js';
import { SYNTAX_FEATURES } from '../syntax-versions.js';
import { IMPORT_MERGE_POLICY, mergeBlockCollections } from '../block-merge.js';
import {
  composeBlockBodies,
  createBlockBody,
  createCanonicalBlock,
  createCanonicalExtendBlock,
  createCanonicalOverrideBlock,
  createCanonicalProgram,
  createValueNode,
  blockBodyToContent,
  blockContentToBody,
  getBlockItems,
  getCanonicalBlocks,
  getBlockProperties,
  getBlockText,
  getInlineUses,
  normalizeProgram,
  prepareBlockContentForMerge,
  reconcileBlockBodyAtPath,
  listContentAtPath,
  contentBesideEntries,
  listContentOverList,
  withUniqueEntries,
  reconcileBlockBody,
  reconcileValueNode,
  mergeValueNodeLocations,
  toLegacyProgram,
  updateCanonicalProgramOperations,
  updateCanonicalBlockBody,
  valueNodeToValue,
} from '../canonical-ast.js';

const LOC = { file: 'legacy.prs', line: 1, column: 1, offset: 0 };

describe('canonical AST compatibility', () => {
  it('keeps a field named __proto__ as an own property', () => {
    const body = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: '__proto__',
          value: createValueNode('x', LOC),
          loc: LOC,
        },
      ],
      LOC
    );

    const content = blockBodyToContent(body);

    expect(content.type).toBe('ObjectContent');
    const properties = (content as { properties: Record<string, unknown> }).properties;
    expect(Object.hasOwn(properties, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(properties)).toBe(Object.prototype);
  });

  it('round-trips agent provenance through canonical and legacy projections', () => {
    const provenance = [
      {
        name: 'team.reviewer',
        source: 'team.prs',
        namespace: 'team',
        action: 'qualified' as const,
        loc: LOC,
      },
    ];
    const legacy: Program = {
      type: 'Program',
      uses: [],
      blocks: [],
      extends: [],
      agentProvenance: provenance,
      loc: LOC,
    };

    const canonical = normalizeProgram(legacy);
    const projection = toLegacyProgram(canonical);

    expect(canonical.agentProvenance).toEqual(provenance);
    expect(projection.agentProvenance).toEqual(provenance);
    expect(projection.agentProvenance).not.toBe(provenance);
  });

  it('normalizes existing Program object literals without new fields', () => {
    const legacy: Program = {
      type: 'Program',
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'context',
          content: {
            type: 'ObjectContent',
            properties: { runtime: 'node' },
            loc: LOC,
          },
          loc: LOC,
        },
      ],
      extends: [],
      loc: LOC,
    };

    const canonical = normalizeProgram(legacy);

    expect(canonical.operations.map((operation) => operation.type)).toEqual(['BlockOperation']);
    expect(getBlockProperties(canonical.blocks[0]!)).toEqual({ runtime: 'node' });
    expect(Object.isFrozen(canonical.blocks[0]!.content)).toBe(true);
  });

  it('creates detached legacy projections', () => {
    const legacy: Program = {
      type: 'Program',
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'identity',
          content: { type: 'TextContent', value: 'Original', loc: LOC },
          loc: LOC,
        },
      ],
      extends: [],
      loc: LOC,
    };
    const canonical = normalizeProgram(legacy);
    const projection = toLegacyProgram(canonical);

    if (projection.blocks[0]!.content.type !== 'TextContent') {
      throw new Error('Expected text projection');
    }
    projection.blocks[0]!.content.value = 'Changed';

    expect(getBlockText(canonical.blocks[0]!)).toBe('Original');
    expect(getBlockText(projection.blocks[0]!)).toBe('Changed');
  });

  it('projects canonical overrides with the legacy discriminant', () => {
    const override = createCanonicalOverrideBlock(
      'standards.testing',
      {
        type: 'ValueReplacement',
        value: createValueNode(['Use Vitest'], LOC),
        loc: LOC,
      },
      LOC
    );
    const canonical = createCanonicalProgram({
      operations: [
        {
          type: 'OverrideOperation',
          override,
          sourceLayerId: LOC.file,
          loc: LOC,
        },
      ],
      loc: LOC,
    });

    const legacy = toLegacyProgram(canonical);

    expect(legacy.overrides).toEqual([
      expect.objectContaining({
        type: 'OverrideBlock',
        targetPath: 'standards.testing',
      }),
    ]);
  });

  it('normalizes legacy overrides into ordered canonical operations', () => {
    const canonical = normalizeProgram({
      type: 'Program',
      uses: [],
      blocks: [],
      extends: [],
      overrides: [
        {
          type: 'OverrideBlock',
          targetPath: 'standards.testing',
          replacement: {
            type: 'ValueReplacement',
            value: createValueNode(['Use Vitest'], LOC),
            loc: LOC,
          },
          loc: LOC,
        },
      ],
      loc: LOC,
    });

    expect(canonical.operations).toEqual([
      expect.objectContaining({
        type: 'OverrideOperation',
        override: expect.objectContaining({ targetPath: 'standards.testing' }),
      }),
    ]);
  });

  it('creates immutable updates without modifying the original graph', () => {
    const canonical = normalizeProgram({
      type: 'Program',
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'identity',
          content: { type: 'TextContent', value: 'Original', loc: LOC },
          loc: LOC,
        },
      ],
      extends: [],
      loc: LOC,
    });

    const updated = updateCanonicalProgramOperations(canonical, []);

    expect(updated).not.toBe(canonical);
    expect(updated.operations).toEqual([]);
    expect(canonical.operations).toHaveLength(1);
    expect(Object.isFrozen(updated)).toBe(true);
    expect(Object.isFrozen(updated.operations)).toBe(true);
  });

  it('retains inline uses when text is projected to legacy content', () => {
    const block = createCanonicalBlock(
      'skills',
      createBlockBody(
        [
          { type: 'TextEntry', text: 'Instructions', loc: LOC },
          {
            type: 'InlineUseEntry',
            declaration: {
              type: 'InlineUseDeclaration',
              path: {
                type: 'PathReference',
                raw: './shared',
                namespace: undefined,
                segments: ['shared'],
                version: undefined,
                isRelative: true,
                loc: LOC,
              },
              loc: LOC,
            },
            loc: LOC,
          },
        ],
        LOC
      ),
      LOC
    );

    expect(block.content.type).toBe('MixedContent');
    expect(getInlineUses(block)).toHaveLength(1);
  });

  it('freezes detached copies of caller-supplied canonical programs', () => {
    const mutableCanonical = {
      type: 'CanonicalProgram' as const,
      uses: [],
      blocks: [],
      extends: [],
      operations: [],
      loc: { ...LOC },
    };

    const normalized = normalizeProgram(mutableCanonical);
    mutableCanonical.loc.line = 9;

    expect(normalized).not.toBe(mutableCanonical);
    expect(normalized.loc.line).toBe(1);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(Object.isFrozen(normalized.operations)).toBe(true);
  });

  it('recovers legacy operation order from source offsets', () => {
    const canonical = normalizeProgram({
      type: 'Program',
      uses: [
        {
          type: 'UseDeclaration',
          path: {
            type: 'PathReference',
            raw: './shared',
            namespace: undefined,
            segments: ['shared'],
            version: undefined,
            isRelative: true,
            loc: { ...LOC, offset: 10 },
          },
          loc: { ...LOC, offset: 10 },
        },
      ],
      blocks: [
        {
          type: 'Block',
          name: 'identity',
          content: { type: 'TextContent', value: 'Identity', loc: { ...LOC, offset: 1 } },
          loc: { ...LOC, offset: 1 },
        },
      ],
      extends: [],
      loc: LOC,
    });

    expect(canonical.operations.map((operation) => operation.type)).toEqual([
      'BlockOperation',
      'UseOperation',
    ]);
  });

  it('reads list items from mixed content', () => {
    const items = getBlockItems({
      type: 'Block',
      name: 'context',
      content: {
        type: 'MixedContent',
        text: { type: 'TextContent', value: 'Context', loc: LOC },
        properties: { items: ['one', 'two'] },
        loc: LOC,
      },
      loc: LOC,
    });

    expect(items).toEqual(['one', 'two']);
  });

  it('preserves legacy array projection across canonical updates', () => {
    const canonical = normalizeProgram({
      type: 'Program',
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'restrictions',
          content: { type: 'ArrayContent', elements: ['one'], loc: LOC },
          loc: LOC,
        },
      ],
      extends: [],
      loc: LOC,
    });

    const updated = updateCanonicalProgramOperations(canonical, canonical.operations);
    const legacy = toLegacyProgram(updated);

    expect(legacy.blocks[0]!.content.type).toBe('ArrayContent');
    expect(getCanonicalBlocks(legacy)).toHaveLength(1);
  });

  it('keeps explicit items fields separate from dash-list entries', () => {
    const block = createCanonicalBlock(
      'context',
      createBlockBody(
        [
          {
            type: 'FieldEntry',
            name: 'items',
            value: createValueNode(['field-value'], LOC),
            loc: LOC,
          },
          {
            type: 'ListEntry',
            value: createValueNode('list-value', LOC),
            loc: LOC,
          },
        ],
        LOC
      ),
      LOC
    );

    expect(block.content).toMatchObject({
      properties: { items: ['field-value'] },
      listItems: ['list-value'],
    });
    expect(getBlockItems(block)).toEqual(['list-value']);
  });

  it('does not reinterpret explicit items fields as dash lists during reconciliation', () => {
    const body = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 'items',
          value: createValueNode(['field-value'], LOC),
          loc: LOC,
        },
        {
          type: 'ListEntry',
          value: createValueNode('list-value', { ...LOC, offset: 2 }),
          loc: { ...LOC, offset: 2 },
        },
      ],
      LOC
    );

    const reconciled = reconcileBlockBody(body, {
      type: 'ObjectContent',
      properties: { items: ['updated-field'] },
      loc: LOC,
    });

    expect(reconciled.entries.map((entry) => entry.type)).toEqual(['FieldEntry', 'ListEntry']);
    expect(blockBodyToContent(reconciled)).toMatchObject({
      properties: { items: ['updated-field'] },
      listItems: ['list-value'],
    });
  });

  it('preserves canonical object field order over legacy projection order', () => {
    const body = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 'coverage',
          value: createValueNode({ minimum: 95 }, LOC),
          loc: LOC,
        },
        {
          type: 'FieldEntry',
          name: 'testing',
          value: createValueNode(['Use Jest'], LOC),
          loc: LOC,
        },
        {
          type: 'FieldEntry',
          name: 'linting',
          value: createValueNode(['Use Biome'], LOC),
          loc: LOC,
        },
      ],
      LOC
    );

    const reconciled = reconcileBlockBody(body, {
      type: 'ObjectContent',
      properties: {
        testing: ['Use Jest'],
        linting: ['Use Biome'],
        coverage: { minimum: 95 },
      },
      loc: LOC,
    });

    expect(
      reconciled.entries
        .filter(
          (entry): entry is Extract<BlockEntry, { type: 'FieldEntry' }> =>
            entry.type === 'FieldEntry'
        )
        .map((entry) => entry.name)
    ).toEqual(['coverage', 'testing', 'linting']);
  });

  it('uses declaration files as legacy operation source layers', () => {
    const canonical = normalizeProgram({
      type: 'Program',
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'identity',
          content: { type: 'TextContent', value: 'Imported', loc: LOC },
          loc: { ...LOC, file: 'imported.prs' },
        },
      ],
      extends: [],
      loc: { ...LOC, file: 'root.prs' },
    });

    expect(canonical.operations[0]!.sourceLayerId).toBe('imported.prs');
  });

  it('preserves resolved block order across noncontiguous source layers', () => {
    const rootLoc = { ...LOC, file: 'root.prs' };
    const importedLoc = { ...LOC, file: 'imported.prs' };
    const canonical = normalizeProgram({
      type: 'Program',
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'root-before',
          content: { type: 'ObjectContent', properties: {}, loc: rootLoc },
          loc: { ...rootLoc, offset: 10 },
        },
        {
          type: 'Block',
          name: 'imported',
          content: { type: 'ObjectContent', properties: {}, loc: importedLoc },
          loc: { ...importedLoc, offset: 1 },
        },
        {
          type: 'Block',
          name: 'root-after',
          content: { type: 'ObjectContent', properties: {}, loc: rootLoc },
          loc: { ...rootLoc, offset: 20 },
        },
      ],
      extends: [],
      loc: rootLoc,
    });

    expect(canonical.blocks.map((block) => block.name)).toEqual([
      'root-before',
      'imported',
      'root-after',
    ]);
  });

  it('sorts legacy body entries by source location', () => {
    const body = blockContentToBody({
      type: 'MixedContent',
      text: {
        type: 'TextContent',
        value: 'Text',
        loc: { ...LOC, offset: 10 },
      },
      properties: {
        field: {
          type: 'TextContent',
          value: 'Field',
          loc: { ...LOC, offset: 20 },
        },
      },
      listItems: [
        {
          type: 'TextContent',
          value: 'List',
          loc: { ...LOC, offset: 15 },
        },
      ],
      inlineUses: [
        {
          type: 'InlineUseDeclaration',
          path: {
            type: 'PathReference',
            raw: './first',
            namespace: undefined,
            segments: ['first'],
            version: undefined,
            isRelative: true,
            loc: { ...LOC, offset: 5 },
          },
          loc: { ...LOC, offset: 5 },
        },
      ],
      loc: LOC,
    });

    expect(body.entries.map((entry) => entry.type)).toEqual([
      'InlineUseEntry',
      'TextEntry',
      'ListEntry',
      'FieldEntry',
    ]);
  });

  it('preserves array projection when updating a canonical block body', () => {
    const canonical = normalizeProgram({
      type: 'Program',
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'restrictions',
          content: { type: 'ArrayContent', elements: ['one'], loc: LOC },
          loc: LOC,
        },
      ],
      extends: [],
      loc: LOC,
    });

    const updated = updateCanonicalBlockBody(
      canonical.blocks[0]!,
      createBlockBody([{ type: 'ListEntry', value: createValueNode('two', LOC), loc: LOC }], LOC)
    );

    expect(updated.content.type).toBe('ArrayContent');
  });

  it('does not retain stale array projection for mixed-body updates', () => {
    const canonical = normalizeProgram({
      type: 'Program',
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'restrictions',
          content: { type: 'ArrayContent', elements: ['one'], loc: LOC },
          loc: LOC,
        },
      ],
      extends: [],
      loc: LOC,
    });

    const updated = updateCanonicalBlockBody(
      canonical.blocks[0]!,
      createBlockBody(
        [
          {
            type: 'FieldEntry',
            name: 'mode',
            value: createValueNode('strict', LOC),
            loc: LOC,
          },
          {
            type: 'ListEntry',
            value: createValueNode('two', LOC),
            loc: LOC,
          },
        ],
        LOC
      )
    );

    expect(updated.content.type).toBe('ObjectContent');
    expect(getBlockProperties(updated)).toMatchObject({
      mode: 'strict',
      items: ['two'],
    });
  });

  it('clones block bodies before freezing canonical output', () => {
    const entries: BlockEntry[] = [
      {
        type: 'FieldEntry',
        name: 'runtime',
        value: createValueNode('node', LOC),
        loc: LOC,
      },
    ];
    const body: BlockBody = {
      type: 'BlockBody',
      shape: 'object',
      entries,
      loc: { ...LOC },
    };

    const block = createCanonicalBlock('context', body, LOC);
    entries.push({
      type: 'FieldEntry',
      name: 'version',
      value: createValueNode(22, LOC),
      loc: LOC,
    });

    expect(Object.isFrozen(body)).toBe(false);
    expect(entries).toHaveLength(2);
    expect(block.body.entries).toHaveLength(1);
  });

  it('derives projections from cloned operations without freezing caller input', () => {
    const declaration = {
      type: 'UseDeclaration' as const,
      path: {
        type: 'PathReference' as const,
        raw: './shared',
        namespace: undefined,
        segments: ['shared'],
        version: undefined,
        isRelative: true,
        loc: LOC,
      },
      loc: LOC,
    };
    const operation = {
      type: 'UseOperation' as const,
      declaration,
      sourceLayerId: LOC.file,
      loc: LOC,
    };

    const canonical = createCanonicalProgram({
      operations: [operation],
      loc: LOC,
    });

    expect(Object.isFrozen(operation)).toBe(false);
    expect(canonical.operations[0]).not.toBe(operation);
    expect(canonical.operations[0]!.type).toBe('UseOperation');
    if (canonical.operations[0]!.type !== 'UseOperation') {
      throw new Error('Expected use operation');
    }
    expect(canonical.uses[0]).toBe(canonical.operations[0]!.declaration);
  });

  it('does not regroup noncontiguous source layers', () => {
    const canonical = normalizeProgram({
      type: 'Program',
      uses: [
        {
          type: 'UseDeclaration',
          path: {
            type: 'PathReference',
            raw: './a',
            namespace: undefined,
            segments: ['a'],
            version: undefined,
            isRelative: true,
            loc: { ...LOC, file: 'a.prs', offset: 100 },
          },
          loc: { ...LOC, file: 'a.prs', offset: 100 },
        },
      ],
      blocks: [
        {
          type: 'Block',
          name: 'from-b',
          content: { type: 'TextContent', value: 'B', loc: LOC },
          loc: { ...LOC, file: 'b.prs', offset: 1 },
        },
        {
          type: 'Block',
          name: 'from-a',
          content: { type: 'TextContent', value: 'A', loc: LOC },
          loc: { ...LOC, file: 'a.prs', offset: 2 },
        },
      ],
      extends: [],
      loc: LOC,
    });

    expect(canonical.operations.map((operation) => operation.sourceLayerId)).toEqual([
      'a.prs',
      'b.prs',
      'a.prs',
    ]);
    expect(canonical.operations.map((operation) => operation.loc.offset)).toEqual([100, 1, 2]);
  });

  it('keeps user objects with AST-like fields as object values', () => {
    const node = createValueNode(
      {
        type: 'TextContent',
        value: 'user data',
        extra: true,
        loc: LOC,
      },
      { ...LOC, line: 2 }
    );

    expect(node.type).toBe('ObjectValueNode');
    if (node.type !== 'ObjectValueNode') {
      throw new Error('Expected object value node');
    }
    expect(node.fields.map((field) => field.name)).toEqual(['type', 'value', 'extra', 'loc']);
  });

  it('falls back when value location metadata is malformed', () => {
    const fallback = { ...LOC, line: 4, column: 8 };

    const node = createValueNode(
      {
        type: 'TemplateExpression',
        name: 'user data',
        loc: { file: 42 },
      },
      fallback
    );

    expect(node.type).toBe('ObjectValueNode');
    expect(node.loc).toEqual(fallback);
  });

  it('preserves empty legacy items fields', () => {
    const canonical = normalizeProgram({
      type: 'Program',
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'restrictions',
          content: {
            type: 'ObjectContent',
            properties: { items: [] },
            loc: LOC,
          },
          loc: LOC,
        },
      ],
      extends: [],
      loc: LOC,
    });

    expect(toLegacyProgram(canonical).blocks[0]!.content).toMatchObject({
      properties: { items: [] },
    });
    expect(canonical.blocks[0]!.body.entries[0]!.type).toBe('FieldEntry');
  });

  it('retains exact canonical bodies through mutable compatibility projections', () => {
    const fieldLoc = { ...LOC, offset: 5, column: 6 };
    const textLoc = { ...LOC, offset: 20, column: 21 };
    const block = createCanonicalBlock(
      'context',
      createBlockBody(
        [
          {
            type: 'FieldEntry',
            name: 'runtime',
            value: createValueNode('node', fieldLoc),
            loc: fieldLoc,
          },
          {
            type: 'TextEntry',
            text: 'After field',
            loc: textLoc,
          },
        ],
        LOC
      ),
      LOC
    );
    const canonical = createCanonicalProgram({
      operations: [
        {
          type: 'UseOperation',
          declaration: {
            type: 'UseDeclaration',
            path: {
              type: 'PathReference',
              raw: './shared.prs',
              namespace: undefined,
              segments: ['shared.prs'],
              version: undefined,
              isRelative: true,
              loc: LOC,
            },
            loc: LOC,
          },
          sourceLayerId: LOC.file,
          loc: LOC,
        },
        {
          type: 'BlockOperation',
          block,
          sourceLayerId: LOC.file,
          loc: LOC,
        },
      ],
      loc: LOC,
    });

    const restored = normalizeProgram(toLegacyProgram(canonical, { preserveCanonicalBody: true }));
    const entries = restored.blocks[0]!.body.entries;

    expect(entries.map((entry) => entry.type)).toEqual(['FieldEntry', 'TextEntry']);
    expect(entries[0]!.loc).toEqual(fieldLoc);
    expect(entries[0]!.type).toBe('FieldEntry');
    if (entries[0]!.type !== 'FieldEntry') {
      throw new Error('Expected field entry');
    }
    expect(entries[0]!.value.loc).toEqual(fieldLoc);
    expect(restored.uses[0]!.path.raw).toBe('./shared.prs');
  });

  it('reconciles transformed content without losing order or nested locations', () => {
    const fieldLoc = { ...LOC, offset: 5, column: 6 };
    const textLoc = { ...LOC, offset: 20, column: 21 };
    const block = createCanonicalBlock(
      'context',
      createBlockBody(
        [
          {
            type: 'FieldEntry',
            name: 'config',
            value: createValueNode({ nested: { left: 'base' } }, fieldLoc),
            loc: fieldLoc,
          },
          { type: 'TextEntry', text: 'After field', loc: textLoc },
        ],
        LOC
      ),
      LOC
    );
    const canonical = createCanonicalProgram({
      operations: [
        {
          type: 'BlockOperation',
          block,
          sourceLayerId: LOC.file,
          loc: LOC,
        },
      ],
      loc: LOC,
    });
    const legacy = toLegacyProgram(canonical, { preserveCanonicalBody: true });
    if (legacy.blocks[0]!.content.type !== 'MixedContent') {
      throw new Error('Expected mixed content');
    }
    legacy.blocks[0]!.content.properties['config'] = {
      nested: { left: 'changed', right: true },
    };
    if (!legacy.blocks[0]!.content.text) {
      throw new Error('Expected mixed text');
    }
    legacy.blocks[0]!.content.text.value = 'Changed text';

    const restored = normalizeProgram(legacy);
    const entries = restored.blocks[0]!.body.entries;

    expect(entries.map((entry) => entry.type)).toEqual(['FieldEntry', 'TextEntry']);
    expect(entries[0]!.loc).toEqual(fieldLoc);
    expect(entries[0]!.type).toBe('FieldEntry');
    if (entries[0]!.type !== 'FieldEntry' || entries[0]!.value.type !== 'ObjectValueNode') {
      throw new Error('Expected object field');
    }
    expect(entries[0]!.value.loc).toEqual(fieldLoc);
    expect(entries[0]!.value.fields[0]!.value.loc).toEqual(fieldLoc);
    expect(entries[1]).toMatchObject({ type: 'TextEntry', text: 'Changed text' });
  });

  it('reconciles changed list values in place', () => {
    const itemLoc = { ...LOC, offset: 9, column: 10 };
    const body = createBlockBody(
      [
        { type: 'TextEntry', text: 'Before', loc: LOC },
        {
          type: 'ListEntry',
          value: createValueNode('old', itemLoc),
          loc: itemLoc,
        },
      ],
      LOC
    );

    const reconciled = reconcileBlockBody(body, {
      type: 'MixedContent',
      text: { type: 'TextContent', value: 'Before', loc: LOC },
      properties: {},
      listItems: ['new'],
      loc: LOC,
    });

    expect(reconciled.entries.map((entry) => entry.type)).toEqual(['TextEntry', 'ListEntry']);
    expect(reconciled.entries[1]!.loc).toEqual(itemLoc);
    expect(reconciled.entries[1]).toMatchObject({
      type: 'ListEntry',
      value: { type: 'ScalarValueNode', value: 'new', loc: itemLoc },
    });
  });

  it('preserves list provenance when merged values are deduplicated', () => {
    const baseLoc = { ...LOC, offset: 3, column: 4 };
    const duplicateLoc = { ...LOC, file: 'incoming.prs', offset: 7, column: 8 };
    const tailLoc = { ...LOC, file: 'incoming.prs', offset: 11, column: 12 };
    const body = createBlockBody(
      [
        {
          type: 'ListEntry',
          value: createValueNode('same', baseLoc),
          loc: baseLoc,
        },
        {
          type: 'ListEntry',
          value: createValueNode('same', duplicateLoc),
          loc: duplicateLoc,
        },
        {
          type: 'ListEntry',
          value: createValueNode('tail', tailLoc),
          loc: tailLoc,
        },
      ],
      LOC
    );

    const reconciled = reconcileBlockBody(body, {
      type: 'ObjectContent',
      properties: { items: ['same', 'tail'] },
      loc: LOC,
    });
    const listEntries = reconciled.entries.filter(
      (entry): entry is Extract<BlockEntry, { type: 'ListEntry' }> => entry.type === 'ListEntry'
    );

    expect(listEntries.map((entry) => valueNodeToValue(entry.value))).toEqual(['same', 'tail']);
    expect(listEntries.map((entry) => entry.loc)).toEqual([baseLoc, tailLoc]);
  });

  it('reconciles the last duplicate nested field', () => {
    const firstLoc = { ...LOC, offset: 3 };
    const lastLoc = { ...LOC, offset: 8 };
    const body = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 'config',
          value: {
            type: 'ObjectValueNode',
            fields: [
              {
                type: 'ObjectFieldNode',
                name: 'duplicate',
                value: createValueNode('first', firstLoc),
                loc: firstLoc,
              },
              {
                type: 'ObjectFieldNode',
                name: 'duplicate',
                value: createValueNode('last', lastLoc),
                loc: lastLoc,
              },
            ],
            loc: LOC,
          },
          loc: LOC,
        },
      ],
      LOC
    );

    const reconciled = reconcileBlockBody(body, {
      type: 'ObjectContent',
      properties: { config: { duplicate: 'updated' } },
      loc: LOC,
    });
    const entry = reconciled.entries[0]!;
    if (entry.type !== 'FieldEntry' || entry.value.type !== 'ObjectValueNode') {
      throw new Error('Expected object field');
    }

    expect(entry.value.fields.map((field) => valueNodeToValue(field.value))).toEqual([
      'first',
      'updated',
    ]);
    expect(entry.value.fields[1]!.loc).toEqual(lastLoc);
  });

  it('deep-freezes merged value-node locations', () => {
    const incomingLoc = { ...LOC, file: 'incoming.prs' };
    const baseArray = createValueNode(['same'], LOC);
    const incomingArray = createValueNode(['same'], incomingLoc);
    const baseObject = createValueNode({ base: true }, LOC);
    const incomingObject = createValueNode({ incoming: true }, LOC);

    const array = mergeValueNodeLocations(
      baseArray,
      incomingArray,
      ['same'],
      'incoming',
      incomingArray
    );
    const object = mergeValueNodeLocations(
      baseObject,
      incomingObject,
      { base: true, incoming: true },
      'incoming',
      incomingObject
    );

    expect(Object.isFrozen(array)).toBe(true);
    expect(array.type).toBe('ArrayValueNode');
    if (array.type !== 'ArrayValueNode') throw new Error('Expected array value');
    expect(Object.isFrozen(array.elements)).toBe(true);
    expect(array.elements[0]!.loc).toEqual(incomingLoc);
    expect(Object.isFrozen(object)).toBe(true);
    expect(object.type).toBe('ObjectValueNode');
    if (object.type !== 'ObjectValueNode') throw new Error('Expected object value');
    expect(Object.isFrozen(object.fields)).toBe(true);
  });

  it('round-trips and reconciles exact value node variants', () => {
    const fallbackLoc = { ...LOC, line: 4, column: 5, offset: 8 };
    const sourceLoc = { ...LOC, file: 'source.prs', line: 7, column: 3, offset: 20 };
    const text = { type: 'TextContent' as const, value: 'before', loc: sourceLoc };
    const template = { type: 'TemplateExpression' as const, name: 'before', loc: sourceLoc };
    const expression = {
      type: 'TypeExpression' as const,
      kind: 'string' as const,
      constraints: { min: 2 },
      loc: sourceLoc,
    };

    const textNode = reconcileValueNode(createValueNode(text, fallbackLoc), {
      ...text,
      value: 'after',
    });
    const templateNode = reconcileValueNode(createValueNode(template, fallbackLoc), {
      ...template,
      name: 'after',
    });
    const expressionNode = reconcileValueNode(createValueNode(expression, fallbackLoc), {
      ...expression,
      constraints: { min: 4 },
    });
    const arrayNode = reconcileValueNode(createValueNode(['first'], fallbackLoc), [
      'updated',
      text,
    ]);

    expect(valueNodeToValue(textNode)).toEqual({ ...text, value: 'after' });
    expect(valueNodeToValue(templateNode)).toEqual({ ...template, name: 'after' });
    expect(valueNodeToValue(expressionNode)).toEqual({
      ...expression,
      constraints: { min: 4 },
    });
    expect(valueNodeToValue(arrayNode)).toEqual(['updated', text]);
    expect(textNode.loc).toEqual(sourceLoc);
    expect(templateNode.loc).toEqual(sourceLoc);
    expect(expressionNode.loc).toEqual(sourceLoc);
    expect(arrayNode.loc).toEqual(fallbackLoc);
    if (arrayNode.type !== 'ArrayValueNode') throw new Error('Expected array value');
    expect(arrayNode.elements.map((element) => element.loc)).toEqual([fallbackLoc, sourceLoc]);
    expect(Object.isFrozen(textNode)).toBe(true);
    expect(Object.isFrozen(templateNode)).toBe(true);
    expect(Object.isFrozen(expressionNode)).toBe(true);
    expect(Object.isFrozen(arrayNode.elements)).toBe(true);
  });

  it('prepares only synthetic legacy items projections for merging', () => {
    const listBody = createBlockBody(
      [{ type: 'ListEntry', value: createValueNode('dash item', LOC), loc: LOC }],
      LOC
    );
    const legacyProjection = {
      type: 'ObjectContent' as const,
      properties: { items: ['dash item'] },
      loc: LOC,
    };
    const explicitBody = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 'items',
          value: createValueNode(['field item'], LOC),
          loc: LOC,
        },
      ],
      LOC
    );

    const prepared = prepareBlockContentForMerge(listBody, legacyProjection);
    const explicit = prepareBlockContentForMerge(explicitBody, legacyProjection);
    const detached = prepareBlockContentForMerge(undefined, legacyProjection);

    expect(prepared).toEqual({
      type: 'ObjectContent',
      properties: {},
      listItems: ['dash item'],
      loc: LOC,
    });
    expect(explicit).toEqual(legacyProjection);
    expect(detached).toEqual(legacyProjection);
    expect(detached).not.toBe(legacyProjection);
  });

  it('composes nested fields with incoming provenance and represented entries', () => {
    const baseLoc = { ...LOC, file: 'base.prs', offset: 2 };
    const incomingLoc = { ...LOC, file: 'incoming.prs', offset: 12 };
    const declaration = {
      type: 'InlineUseDeclaration' as const,
      path: {
        type: 'PathReference' as const,
        raw: './shared',
        namespace: undefined,
        segments: ['shared'],
        version: undefined,
        isRelative: true,
        loc: baseLoc,
      },
      loc: baseLoc,
    };
    const baseBody = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 'config',
          value: createValueNode({ nested: { base: true } }, baseLoc),
          loc: baseLoc,
        },
        { type: 'TextEntry', text: 'Instructions', loc: baseLoc },
        { type: 'ListEntry', value: createValueNode('keep', baseLoc), loc: baseLoc },
        { type: 'InlineUseEntry', declaration, loc: baseLoc },
      ],
      baseLoc
    );
    const incomingBody = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 'config',
          value: createValueNode({ nested: { incoming: true } }, incomingLoc),
          loc: incomingLoc,
        },
      ],
      incomingLoc
    );
    const baseContent = blockBodyToContent(baseBody);
    const incomingContent = blockBodyToContent(incomingBody);
    const mergedContent = {
      type: 'MixedContent' as const,
      text: { type: 'TextContent' as const, value: 'Instructions', loc: baseLoc },
      properties: { config: { nested: { base: true, incoming: true } } },
      listItems: ['keep'],
      inlineUses: [declaration],
      loc: incomingLoc,
    };

    const composed = composeBlockBodies(
      baseBody,
      incomingBody,
      baseContent,
      incomingContent,
      mergedContent
    );
    const config = composed.entries.find(
      (entry): entry is Extract<BlockEntry, { type: 'FieldEntry' }> =>
        entry.type === 'FieldEntry' && entry.name === 'config'
    );

    expect(config && valueNodeToValue(config.value)).toEqual({
      nested: { base: true, incoming: true },
    });
    if (!config || config.value.type !== 'ObjectValueNode') {
      throw new Error('Expected config object field');
    }
    const nested = config.value.fields[0]!.value;
    if (nested.type !== 'ObjectValueNode') throw new Error('Expected nested object');
    expect(nested.fields.find((field) => field.name === 'incoming')?.loc).toEqual(incomingLoc);
    expect(composed.entries.map((entry) => entry.type)).toEqual([
      'FieldEntry',
      'TextEntry',
      'ListEntry',
      'InlineUseEntry',
    ]);
    expect(composed.entries[1]).toMatchObject({ type: 'TextEntry', text: 'Instructions' });
    expect(composed.entries[2]).toMatchObject({
      type: 'ListEntry',
      value: { type: 'ScalarValueNode', value: 'keep' },
    });
    expect(composed.entries[3]).toMatchObject({
      type: 'InlineUseEntry',
      declaration,
    });
  });

  it('keeps composed fields at the position the base declared them', () => {
    const baseLoc = { ...LOC, file: 'base.prs', offset: 2 };
    const incomingLoc = { ...LOC, file: 'incoming.prs', offset: 12 };
    const field = (
      name: string,
      value: string,
      loc: typeof baseLoc
    ): Extract<BlockEntry, { type: 'FieldEntry' }> => ({
      type: 'FieldEntry',
      name,
      value: createValueNode(value, loc),
      loc,
    });
    const baseBody = createBlockBody(
      [
        field('testing', 'jest', baseLoc),
        field('linting', 'eslint', baseLoc),
        field('coverage', 'text', baseLoc),
      ],
      baseLoc
    );
    const incomingBody = createBlockBody(
      [field('linting', 'biome', incomingLoc), field('docs', 'typedoc', incomingLoc)],
      incomingLoc
    );
    const mergedContent = {
      type: 'ObjectContent' as const,
      properties: { testing: 'jest', linting: 'biome', coverage: 'text', docs: 'typedoc' },
      loc: incomingLoc,
    };

    const composed = composeBlockBodies(
      baseBody,
      incomingBody,
      blockBodyToContent(baseBody),
      blockBodyToContent(incomingBody),
      mergedContent
    );

    expect(
      composed.entries
        .filter(
          (entry): entry is Extract<BlockEntry, { type: 'FieldEntry' }> =>
            entry.type === 'FieldEntry'
        )
        .map((entry) => [entry.name, valueNodeToValue(entry.value)])
    ).toEqual([
      ['testing', 'jest'],
      ['linting', 'biome'],
      ['coverage', 'text'],
      ['docs', 'typedoc'],
    ]);
  });

  it('reconciles deep extension paths without losing canonical provenance', () => {
    const baseLoc = { ...LOC, file: 'base.prs', offset: 3 };
    const incomingLoc = { ...LOC, file: 'incoming.prs', offset: 30 };
    const baseContent = {
      type: 'ObjectContent' as const,
      properties: { config: { nested: { left: 'base', right: 'base' } } },
      loc: baseLoc,
    };
    const incomingContent = {
      type: 'ObjectContent' as const,
      properties: { right: 'incoming' },
      loc: incomingLoc,
    };
    const mergedContent = {
      type: 'ObjectContent' as const,
      properties: { config: { nested: { left: 'base', right: 'incoming' } } },
      loc: incomingLoc,
    };
    const baseBody = blockContentToBody(baseContent);
    const incomingBody = blockContentToBody(incomingContent);

    const reconciled = reconcileBlockBodyAtPath(
      baseBody,
      incomingBody,
      baseContent,
      incomingContent,
      mergedContent,
      ['config', 'nested']
    );
    const root = reconciled.entries[0]!;

    expect(blockBodyToContent(reconciled)).toMatchObject({
      properties: mergedContent.properties,
    });
    if (root.type !== 'FieldEntry' || root.value.type !== 'ObjectValueNode') {
      throw new Error('Expected config object field');
    }
    const nested = root.value.fields[0]!.value;
    if (nested.type !== 'ObjectValueNode') throw new Error('Expected nested object');
    expect(nested.fields.map((field) => valueNodeToValue(field.value))).toEqual([
      'base',
      'incoming',
    ]);
    expect(nested.fields.map((field) => field.loc)).toEqual([baseLoc, incomingLoc]);
    expect(root.loc).toEqual(baseLoc);

    const mixedBaseContent = {
      type: 'ObjectContent' as const,
      properties: {
        summary: {
          type: 'MixedContent' as const,
          text: { type: 'TextContent', value: 'Base text', loc: baseLoc },
          properties: { audience: 'developers' },
          loc: baseLoc,
        },
      },
      loc: baseLoc,
    };
    const textExtension = {
      type: 'TextContent' as const,
      value: 'Incoming text',
      loc: incomingLoc,
    };
    const mixedMergedContent = {
      type: 'ObjectContent' as const,
      properties: {
        summary: {
          type: 'MixedContent',
          text: { type: 'TextContent', value: 'Incoming text', loc: incomingLoc },
          properties: { audience: 'developers' },
          loc: incomingLoc,
        },
      },
      loc: incomingLoc,
    };

    const mixed = reconcileBlockBodyAtPath(
      blockContentToBody(mixedBaseContent),
      blockContentToBody(textExtension),
      mixedBaseContent,
      textExtension,
      mixedMergedContent,
      ['summary']
    );
    const summary = mixed.entries[0]!;

    expect(blockBodyToContent(mixed)).toMatchObject({
      properties: mixedMergedContent.properties,
    });
    if (summary.type !== 'FieldEntry' || summary.value.type !== 'ObjectValueNode') {
      throw new Error('Expected mixed summary field');
    }
    expect(summary.value.fields.find((field) => field.name === 'text')?.loc).toEqual(incomingLoc);
  });

  it('keeps the optional mark and default of fields merged at an extension path', () => {
    const field = {
      type: 'FieldEntry' as const,
      name: 'y',
      value: createValueNode('b', LOC),
      optional: true,
      defaultValue: createValueNode('c', LOC),
      loc: LOC,
    };
    const objectContent = (properties: Record<string, Value>) => ({
      type: 'ObjectContent' as const,
      properties,
      loc: LOC,
    });
    const merge = (incomingContent: BlockContent, merged: Value): BlockBody =>
      reconcileBlockBodyAtPath(
        undefined,
        createBlockBody([field], LOC),
        objectContent({ a: { x: 1 } }),
        incomingContent,
        objectContent({ a: merged }),
        ['a']
      );
    const marked = { name: 'y', optional: true, defaultValue: { value: 'c' } };

    const plain = merge(objectContent({ y: 'b' }), { x: 1, y: 'b' });

    expect(plain.entries[0]).toMatchObject({ value: { fields: [{ name: 'x' }, marked] } });
  });

  it('round-trips canonical extensions and program compatibility metadata', () => {
    const inheritLoc = { ...LOC, offset: 1 };
    const extensionLoc = { ...LOC, offset: 10 };
    const replacement = {
      type: 'ReplaceModifier' as const,
      property: 'testing',
      loc: extensionLoc,
    };
    const extension = createCanonicalExtendBlock(
      'standards',
      createBlockBody(
        [
          {
            type: 'FieldEntry',
            name: 'testing',
            value: createValueNode(['Vitest'], extensionLoc),
            loc: extensionLoc,
          },
        ],
        extensionLoc
      ),
      [replacement],
      extensionLoc
    );
    const inherit = {
      type: 'InheritDeclaration' as const,
      path: {
        type: 'PathReference' as const,
        raw: './base',
        namespace: undefined,
        segments: ['base'],
        version: undefined,
        isRelative: true,
        loc: inheritLoc,
      },
      loc: inheritLoc,
    };
    const canonical = createCanonicalProgram({
      operations: [
        {
          type: 'InheritOperation',
          declaration: inherit,
          sourceLayerId: LOC.file,
          loc: inheritLoc,
        },
        {
          type: 'ExtendOperation',
          extension,
          sourceLayerId: LOC.file,
          loc: extensionLoc,
        },
      ],
      syntaxFeatures: [{ feature: SYNTAX_FEATURES.REGULAR_BLOCK_REPLACE, location: extensionLoc }],
      loc: LOC,
    });

    const legacy = toLegacyProgram(canonical);
    const restored = normalizeProgram(legacy);

    expect(legacy.inherit).toEqual(inherit);
    expect(legacy.extends[0]!.replacements).toEqual([replacement]);
    expect(legacy.syntaxFeatures).toEqual(canonical.syntaxFeatures);
    expect(restored.inherit).toEqual(inherit);
    expect(restored.extends[0]!.replacements).toEqual([replacement]);
    expect(restored.syntaxFeatures).toEqual(canonical.syntaxFeatures);
    expect(Object.isFrozen(restored.extends[0])).toBe(true);
  });

  it('projects array and inline-use body shapes directly', () => {
    const declaration = {
      type: 'InlineUseDeclaration' as const,
      path: {
        type: 'PathReference' as const,
        raw: './shared',
        namespace: undefined,
        segments: ['shared'],
        version: undefined,
        isRelative: true,
        loc: LOC,
      },
      loc: LOC,
    };
    const array = createBlockBody(
      [
        { type: 'ListEntry', value: createValueNode('one', LOC), loc: LOC },
        { type: 'ListEntry', value: createValueNode('two', LOC), loc: LOC },
      ],
      LOC,
      { projection: 'ArrayContent' }
    );
    const mixed = createBlockBody(
      [
        { type: 'TextEntry', text: 'Instructions', loc: LOC },
        { type: 'InlineUseEntry', declaration, loc: LOC },
      ],
      LOC
    );
    const inlineOnly = createBlockBody([{ type: 'InlineUseEntry', declaration, loc: LOC }], LOC);
    const mixedSeparateItems = createBlockBody(
      [
        { type: 'TextEntry', text: 'Instructions', loc: LOC },
        {
          type: 'FieldEntry',
          name: 'items',
          value: createValueNode(['field item'], LOC),
          loc: LOC,
        },
        { type: 'ListEntry', value: createValueNode('dash item', LOC), loc: LOC },
      ],
      LOC
    );

    expect(blockBodyToContent(array)).toEqual({
      type: 'ArrayContent',
      elements: ['one', 'two'],
      loc: LOC,
    });
    expect(blockBodyToContent(mixed)).toEqual({
      type: 'MixedContent',
      text: { type: 'TextContent', value: 'Instructions', loc: LOC },
      properties: {},
      inlineUses: [declaration],
      loc: LOC,
    });
    expect(blockBodyToContent(inlineOnly)).toEqual({
      type: 'ObjectContent',
      properties: {},
      inlineUses: [declaration],
      loc: LOC,
    });
    expect(blockBodyToContent(mixedSeparateItems)).toEqual({
      type: 'MixedContent',
      text: { type: 'TextContent', value: 'Instructions', loc: LOC },
      properties: { items: ['field item'] },
      listItems: ['dash item'],
      loc: LOC,
    });
  });

  it('keeps the place of an object when an empty one is merged into it', () => {
    const at = (file: string): SourceLocation => ({ file, line: 1, column: 1 });
    const base = createValueNode({ one: 'text' }, at('base.prs'));
    const empty = createValueNode({}, at('incoming.prs'));

    const kept = mergeValueNodeLocations(base, empty, { one: 'text' }, 'incoming', empty);
    const cleared = mergeValueNodeLocations(base, empty, {}, 'incoming', empty);

    expect(kept).toEqual(base);
    expect(cleared).toEqual(empty);
  });

  describe('entries which a path adds to the dash entries of a block', () => {
    const at = (file: string, line: number): SourceLocation => ({ file, line, column: 1 });
    const entryAt = (text: string, loc: SourceLocation): BlockEntry => ({
      type: 'ListEntry',
      value: createValueNode(text, loc),
      loc,
    });
    const baseLoc = at('base.prs', 1);
    const loc = at('project.prs', 1);
    const baseBody = createBlockBody(
      [
        entryAt('a', at('base.prs', 2)),
        { type: 'TextEntry', text: 'Text', loc: at('base.prs', 3) },
        entryAt('b', at('base.prs', 4)),
      ],
      baseLoc
    );
    const incomingBody = createBlockBody(
      [entryAt('b', at('project.prs', 2)), entryAt('c', at('project.prs', 3))],
      loc
    );
    const incoming: BlockContent = { type: 'ArrayContent', elements: ['b', 'c'], loc };
    const merge = (
      base: BlockBody | undefined,
      written: BlockBody | undefined,
      writtenContent: BlockContent,
      items: Value,
      path: string[] = ['items']
    ): string[] => {
      const baseContent: BlockContent = base
        ? blockBodyToContent(base)
        : { type: 'ObjectContent', properties: { items: ['a', 'b'] }, loc: baseLoc };
      const fields = 'properties' in baseContent ? baseContent.properties : {};
      const merged: BlockContent = {
        ...baseContent,
        type: 'ObjectContent',
        properties: { ...fields, [path[0]!]: items },
        loc: baseLoc,
      };
      const body = reconcileBlockBodyAtPath(
        base,
        written,
        baseContent,
        writtenContent,
        merged,
        path
      );
      const places: string[] = [];
      const collect = (node: ValueNode): void => {
        if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
        else places.push(`${String(valueNodeToValue(node))} ${node.loc.file}:${node.loc.line}`);
      };
      for (const entry of body.entries) {
        if (entry.type === 'ListEntry' || entry.type === 'FieldEntry') collect(entry.value);
      }
      return places;
    };
    const joined = ['a', 'b', 'c'];
    const placed = ['a base.prs:2', 'b project.prs:2', 'c project.prs:3'];

    it('have their own place, also an entry which is there already', () => {
      expect(merge(baseBody, incomingBody, incoming, joined)).toEqual(placed);
    });

    it('have their own place when the block has a legacy text', () => {
      const legacy = createBlockBody(baseBody.entries, baseLoc, {
        projection: 'MixedContent',
        text: { type: 'TextContent', value: 'Text', loc: at('base.prs', 3) },
      });

      expect(merge(legacy, incomingBody, incoming, joined)).toEqual(placed);
    });

    it('have the place of the statement when it has no body', () => {
      expect(merge(baseBody, undefined, incoming, joined)).toEqual([
        'a base.prs:2',
        'b project.prs:1',
        'c project.prs:1',
      ]);
    });

    it('have their own place in a field `items`', () => {
      expect(merge(undefined, incomingBody, incoming, joined)).toEqual([
        'a base.prs:1',
        'b project.prs:2',
        'c project.prs:3',
      ]);
    });

    it('stay apart from the dash entries next to a field `items`', () => {
      const withField = createBlockBody(
        [
          entryAt('b', at('base.prs', 2)),
          {
            type: 'FieldEntry',
            name: 'items',
            value: createValueNode(['a'], at('base.prs', 3)),
            loc: at('base.prs', 3),
          },
        ],
        baseLoc
      );

      expect(merge(withField, incomingBody, incoming, joined)).toEqual([
        'b base.prs:2',
        'a base.prs:3',
        'b project.prs:2',
        'c project.prs:3',
      ]);
    });

    it('do not change the block for an object or another path', () => {
      const object: BlockContent = { type: 'ObjectContent', properties: { k: 'v' }, loc };
      const kept = ['a base.prs:2', 'b base.prs:4'];

      expect(merge(baseBody, undefined, object, joined).slice(0, 2)).toEqual(kept);
      expect(merge(baseBody, incomingBody, incoming, ['b', 'c'], ['other'])).toEqual([
        ...kept,
        'b project.prs:2',
        'c project.prs:3',
      ]);
    });
  });

  it('keeps the place of `items` which replaces the dash entries next to it', () => {
    const at = (file: string, line: number): SourceLocation => ({ file, line, column: 1 });
    const loc = at('project.prs', 1);
    const written = createBlockBody(
      [
        { type: 'ListEntry', value: createValueNode('e', at('project.prs', 2)), loc },
        {
          type: 'FieldEntry',
          name: 'items',
          value: createValueNode('S', at('project.prs', 3)),
          loc: at('project.prs', 3),
        },
      ],
      loc
    );
    const incoming = prepareBlockContentForMerge(written, blockBodyToContent(written));
    const place = (items: Value): unknown => {
      const content = (skill: Value): BlockContent => ({
        type: 'ObjectContent',
        properties: { skill },
        loc: at('base.prs', 1),
      });
      const body = reconcileBlockBodyAtPath(
        undefined,
        written,
        content({ items: 'old' }),
        incoming,
        content({ items }),
        ['skill']
      );
      return body.entries[0];
    };
    const field = (value: object): object => ({ value: { fields: [{ name: 'items', value }] } });

    expect(place('S')).toMatchObject(field({ value: 'S', loc: at('project.prs', 3) }));
    expect(place(['e', 'S'])).toMatchObject(
      field({
        elements: [
          { value: { value: 'e', loc: at('project.prs', 2) } },
          { value: { value: 'S', loc: at('project.prs', 3) } },
        ],
      })
    );
  });

  it('reads a dash list as the value of a path', () => {
    const loc: SourceLocation = { file: 'x.prs', line: 1, column: 1 };
    const base = {
      type: 'ObjectContent' as const,
      properties: { list: ['a'], object: { k: 1 } },
      loc,
    };
    const body = blockContentToBody({ type: 'ArrayContent', elements: ['b'], loc });
    const empty = blockContentToBody({ type: 'ObjectContent', properties: {}, loc });
    const list = { type: 'ArrayContent', elements: ['b'], loc };

    expect(listContentAtPath(body, base, ['list'], loc)).toEqual(list);
    expect(listContentAtPath(body, base, ['none', 'deep'], loc)).toEqual(list);
    expect(listContentAtPath(body, base, ['object'], loc)).toBeUndefined();
    expect(listContentAtPath(body, base, ['object'], loc, true)).toEqual(list);
    expect(listContentAtPath(empty, base, ['list'], loc)).toEqual({ ...list, elements: [] });
    expect(listContentAtPath(empty, base, ['none'], loc, true)).toBeUndefined();
    expect(listContentAtPath(blockContentToBody(base), base, ['list'], loc)).toBeUndefined();
    expect(listContentOverList(body, base, ['list'], loc)).toEqual(list);
    expect(listContentOverList(body, base, ['none'], loc)).toBeUndefined();
    expect(listContentOverList(body, base, ['object'], loc)).toBeUndefined();
    expect(listContentAtPath(undefined, base, ['list'], loc)).toBeUndefined();

    const text = { type: 'TextContent' as const, value: 'Text', loc };
    const mixed = { ...base, type: 'MixedContent' as const, text };
    expect(listContentAtPath(empty, mixed, ['list'], loc)).toEqual({ ...list, elements: [] });
    expect(listContentAtPath(body, mixed, ['object'], loc)).toBeUndefined();
    expect(listContentAtPath(body, text, ['object'], loc)).toEqual(list);
    expect(listContentAtPath(empty, text, ['list'], loc)).toBeUndefined();

    const nested = { ...base, properties: { a: mixed as unknown as Value } };
    expect(listContentAtPath(body, nested, ['a', 'object'], loc)).toBeUndefined();
    expect(listContentAtPath(body, nested, ['a', 'none'], loc)).toEqual(list);
    expect(listContentAtPath(empty, nested, ['a', 'list'], loc)).toEqual({ ...list, elements: [] });
  });

  it.each([
    ['an object', { n: 'new' }, { n: 'new' }, undefined],
    ['a field next to the properties', { m: 'new' }, {}, 'new'],
  ])('places %s written into a text with fields', (_name, written, properties, beside) => {
    const baseLoc = { ...LOC, file: 'base.prs' };
    const incomingLoc = { ...LOC, file: 'incoming.prs' };
    const mixed = (fields: Record<string, Value>, rest: Record<string, Value> = {}): Value => ({
      type: 'MixedContent',
      properties: fields,
      loc: baseLoc,
      ...rest,
    });
    const base = createValueNode(mixed({ n: 'old' }), baseLoc);
    const incoming = createValueNode(written, incomingLoc);
    const value = mixed({ n: 'old', ...properties }, beside ? { m: beside } : {});

    const merged = mergeValueNodeLocations(base, incoming, value, 'incoming', incoming);

    expect(valueNodeToValue(merged)).toEqual(value);
    expect(JSON.stringify(merged)).toContain('"value":"new","loc":{"file":"incoming.prs"');
  });

  it('places a field called text below the properties', () => {
    const baseLoc = { ...LOC, file: 'base.prs' };
    const incomingLoc = { ...LOC, file: 'incoming.prs' };
    const mixed = (text: Value): Value => ({
      type: 'MixedContent',
      properties: { text },
      loc: baseLoc,
    });
    const base = createValueNode(mixed('old'), baseLoc);
    const incoming = createValueNode({ text: { b: 'new' } }, incomingLoc);

    const merged = mergeValueNodeLocations(
      base,
      incoming,
      mixed({ b: 'new' }),
      'incoming',
      incoming
    );

    expect(valueNodeToValue(merged)).toEqual(mixed({ b: 'new' }));
    expect(JSON.stringify(merged)).toContain('"value":"new","loc":{"file":"incoming.prs"');
  });

  it.each([
    ['below the properties', { k2: 'o', k: 'new' }, {}],
    ['next to the properties', { k2: 'o' }, { k2: 'new' }],
  ])('has each name once for a field written %s', (_where, properties, beside) => {
    const mixed = (fields: Record<string, Value>, rest: Record<string, Value>): Value => ({
      type: 'MixedContent',
      properties: fields,
      loc: LOC,
      ...rest,
    });
    const base = createValueNode(mixed({ k: 'old' }, {}), LOC);
    const incoming = createValueNode({ properties: { k2: 'o' }, k2: 'new' }, LOC);
    const value = mixed({ k: 'old', ...properties }, beside);

    const merged = mergeValueNodeLocations(base, incoming, value, 'incoming', incoming);
    const names = (node: unknown): string[][] =>
      typeof node === 'object' && node !== null
        ? [
            ...('fields' in node ? [(node.fields as { name: string }[]).map((f) => f.name)] : []),
            ...Object.values(node).flatMap(names),
          ]
        : [];

    for (const list of names(merged)) expect(list).toEqual([...new Set(list)]);
  });

  it.each([
    ['a string', 'new'],
    ['a list', ['new']],
    ['a number', 5],
  ])('keeps a value with fields and no text when %s is not taken', (_kind, written) => {
    const kept = { type: 'MixedContent', properties: { a: '1' }, loc: LOC };
    const block = (n: unknown): Block => {
      const content = {
        type: 'ObjectContent' as const,
        properties: { c: { n: n as Value } },
        loc: LOC,
      };
      const canonicalBody = blockContentToBody(content);
      return { type: 'Block', name: 'standards', content, canonicalBody, loc: LOC };
    };

    const [merged] = mergeBlockCollections([block(kept)], [block(written)], {
      content: IMPORT_MERGE_POLICY,
      outputOrder: 'base',
    });

    expect(merged!.content).toMatchObject({ properties: { c: { n: kept } } });
  });

  it('places a text written into a text with fields', () => {
    const baseLoc = { ...LOC, file: 'base.prs' };
    const incomingLoc = { ...LOC, file: 'incoming.prs' };
    const text = (value: string, loc: SourceLocation): Value => ({
      type: 'TextContent',
      value,
      loc,
    });
    const mixed = (value: Value): Value => ({
      type: 'MixedContent',
      text: value,
      properties: {},
      loc: baseLoc,
    });
    const base = createValueNode(mixed(text('old', baseLoc)), baseLoc);
    const incoming = createValueNode(text('new', incomingLoc), incomingLoc);
    const value = mixed(text('new', incomingLoc));

    const merged = mergeValueNodeLocations(base, incoming, value, 'incoming', incoming);

    expect(merged.type === 'ObjectValueNode' && merged.fields[1]?.value.loc.file).toBe(
      'incoming.prs'
    );
  });

  it('places fields written into a field called properties', () => {
    const baseLoc = { ...LOC, file: 'base.prs' };
    const incomingLoc = { ...LOC, file: 'incoming.prs' };
    const mixed = (k: string): Value => ({
      type: 'MixedContent',
      properties: { properties: { k } },
      loc: baseLoc,
    });
    const base = createValueNode(mixed('old'), baseLoc);
    const incoming = createValueNode({ properties: { k: 'new' } }, incomingLoc);

    const merged = mergeValueNodeLocations(base, incoming, mixed('new'), 'incoming', incoming);

    expect(JSON.stringify(merged)).toContain('"value":"new","loc":{"file":"incoming.prs"');
  });

  it('merges array and scalar locations by precedence and value match', () => {
    const baseLoc = { ...LOC, file: 'base.prs', offset: 2 };
    const incomingLoc = { ...LOC, file: 'incoming.prs', offset: 12 };
    const fallbackLoc = { ...LOC, file: 'merged.prs', offset: 20 };
    const base = createValueNode(['base-only', 'shared'], baseLoc);
    const incoming = createValueNode(['incoming-only', 'shared'], incomingLoc);
    const fallback = createValueNode([], fallbackLoc);
    const value = ['base-only', 'shared', 'incoming-only', 'new'];

    const baseResult = mergeValueNodeLocations(base, incoming, value, 'base', fallback);
    const incomingResult = mergeValueNodeLocations(base, incoming, value, 'incoming', fallback);

    expect(valueNodeToValue(baseResult)).toEqual(value);
    expect(valueNodeToValue(incomingResult)).toEqual(value);
    if (baseResult.type !== 'ArrayValueNode' || incomingResult.type !== 'ArrayValueNode') {
      throw new Error('Expected array values');
    }
    expect(baseResult.elements.map((element) => element.loc)).toEqual([
      baseLoc,
      baseLoc,
      incomingLoc,
      fallbackLoc,
    ]);
    expect(incomingResult.elements.map((element) => element.loc)).toEqual([
      baseLoc,
      incomingLoc,
      incomingLoc,
      fallbackLoc,
    ]);

    const baseScalar = createValueNode('same', baseLoc);
    const incomingScalar = createValueNode('same', incomingLoc);
    const fallbackScalar = createValueNode('fallback', fallbackLoc);
    const bothMatch = mergeValueNodeLocations(
      baseScalar,
      incomingScalar,
      'same',
      'base',
      fallbackScalar
    );
    const neitherMatches = mergeValueNodeLocations(
      baseScalar,
      incomingScalar,
      'changed',
      'incoming',
      fallbackScalar
    );

    expect(valueNodeToValue(bothMatch)).toBe('same');
    expect(bothMatch.loc).toEqual(baseLoc);
    expect(valueNodeToValue(neitherMatches)).toBe('changed');
    expect(neitherMatches.loc).toEqual(fallbackLoc);
  });

  it('merges object field values and locations by precedence', () => {
    const baseLoc = { ...LOC, file: 'base.prs', offset: 2 };
    const incomingLoc = { ...LOC, file: 'incoming.prs', offset: 12 };
    const fallbackLoc = { ...LOC, file: 'merged.prs', offset: 20 };
    const base = createValueNode({ baseOnly: 'base', shared: 'base' }, baseLoc);
    const incoming = createValueNode({ incomingOnly: 'incoming', shared: 'incoming' }, incomingLoc);
    const fallback = createValueNode({}, fallbackLoc);
    const value = {
      baseOnly: 'base',
      incomingOnly: 'incoming',
      shared: 'incoming',
      brandNew: true,
    };

    const incomingResult = mergeValueNodeLocations(base, incoming, value, 'incoming', fallback);
    const baseResult = mergeValueNodeLocations(
      base,
      incoming,
      { ...value, shared: 'base' },
      'base',
      fallback
    );
    const removedResult = reconcileValueNode(base, { baseOnly: 'base' });

    expect(valueNodeToValue(incomingResult)).toEqual(value);
    if (incomingResult.type !== 'ObjectValueNode' || baseResult.type !== 'ObjectValueNode') {
      throw new Error('Expected object values');
    }
    expect(incomingResult.fields.map((field) => field.name)).toEqual([
      'baseOnly',
      'incomingOnly',
      'shared',
      'brandNew',
    ]);
    expect(incomingResult.fields.map((field) => field.loc)).toEqual([
      baseLoc,
      incomingLoc,
      incomingLoc,
      fallbackLoc,
    ]);
    expect(baseResult.fields.find((field) => field.name === 'shared')).toMatchObject({
      value: { type: 'ScalarValueNode', value: 'base', loc: baseLoc },
      loc: baseLoc,
    });
    expect(valueNodeToValue(removedResult)).toEqual({ baseOnly: 'base' });
  });

  it('reconciles added entry kinds and changed array items', () => {
    const useLoc = { ...LOC, file: 'base.prs', offset: 2 };
    const contentLoc = { ...LOC, file: 'incoming.prs', offset: 20 };
    const textLoc = { ...contentLoc, offset: 24 };
    const secondUseLoc = { ...contentLoc, offset: 22 };
    const firstUse = {
      type: 'InlineUseDeclaration' as const,
      path: {
        type: 'PathReference' as const,
        raw: './first',
        namespace: undefined,
        segments: ['first'],
        version: undefined,
        isRelative: true,
        loc: useLoc,
      },
      loc: useLoc,
    };
    const secondUse = {
      type: 'InlineUseDeclaration' as const,
      path: {
        type: 'PathReference' as const,
        raw: './second',
        namespace: undefined,
        segments: ['second'],
        version: undefined,
        isRelative: true,
        loc: secondUseLoc,
      },
      loc: secondUseLoc,
    };
    const reconciled = reconcileBlockBody(
      createBlockBody([{ type: 'InlineUseEntry', declaration: firstUse, loc: useLoc }], useLoc),
      {
        type: 'MixedContent',
        text: { type: 'TextContent', value: 'Instructions', loc: textLoc },
        properties: { runtime: 'node' },
        listItems: ['list item'],
        inlineUses: [firstUse, secondUse],
        loc: contentLoc,
      }
    );

    expect(reconciled.entries.map((entry) => entry.type)).toEqual([
      'InlineUseEntry',
      'FieldEntry',
      'ListEntry',
      'InlineUseEntry',
      'TextEntry',
    ]);
    expect(
      reconciled.entries.map((entry) =>
        entry.type === 'FieldEntry'
          ? [entry.name, valueNodeToValue(entry.value)]
          : entry.type === 'InlineUseEntry'
            ? entry.declaration.path.raw
            : entry.type === 'TextEntry'
              ? entry.text
              : entry.type === 'ListEntry'
                ? valueNodeToValue(entry.value)
                : entry.title
      )
    ).toEqual(['./first', ['runtime', 'node'], 'list item', './second', 'Instructions']);
    expect(reconciled.entries.map((entry) => entry.loc)).toEqual([
      useLoc,
      contentLoc,
      contentLoc,
      secondUseLoc,
      textLoc,
    ]);

    const firstItemLoc = { ...LOC, offset: 4 };
    const arrayBody = createBlockBody(
      [{ type: 'ListEntry', value: createValueNode('old', firstItemLoc), loc: firstItemLoc }],
      LOC,
      { projection: 'ArrayContent' }
    );
    const arrayResult = reconcileBlockBody(arrayBody, {
      type: 'ArrayContent',
      elements: ['changed', 'appended'],
      loc: contentLoc,
    });

    expect(blockBodyToContent(arrayResult)).toEqual({
      type: 'ArrayContent',
      elements: ['changed', 'appended'],
      loc: LOC,
    });
    expect(arrayResult.entries.map((entry) => entry.loc)).toEqual([firstItemLoc, contentLoc]);

    const secondItemLoc = { ...LOC, offset: 8 };
    const reordered = reconcileBlockBody(
      createBlockBody(
        [
          { type: 'ListEntry', value: createValueNode('first', firstItemLoc), loc: firstItemLoc },
          {
            type: 'ListEntry',
            value: createValueNode('second', secondItemLoc),
            loc: secondItemLoc,
          },
        ],
        LOC
      ),
      {
        type: 'ObjectContent',
        properties: { items: ['second', 'first'] },
        loc: contentLoc,
      }
    );

    expect(
      reordered.entries.map((entry) =>
        entry.type === 'ListEntry' ? valueNodeToValue(entry.value) : undefined
      )
    ).toEqual(['second', 'first']);
    expect(reordered.entries.map((entry) => entry.loc)).toEqual([secondItemLoc, firstItemLoc]);
  });

  it('uses compatibility fallbacks for incompatible and absent content', () => {
    const textBlock = createCanonicalBlock(
      'identity',
      createBlockBody([{ type: 'TextEntry', text: 'Original', loc: LOC }], LOC, {
        projection: 'TextContent',
      }),
      LOC
    );
    const updated = updateCanonicalBlockBody(
      textBlock,
      createBlockBody(
        [
          {
            type: 'FieldEntry',
            name: 'runtime',
            value: createValueNode('node', LOC),
            loc: LOC,
          },
        ],
        LOC
      )
    );
    const extension = createCanonicalExtendBlock(
      'standards',
      createBlockBody([], LOC),
      undefined,
      LOC
    );

    expect(updated.content).toEqual({
      type: 'ObjectContent',
      properties: { runtime: 'node' },
      loc: LOC,
    });
    expect(extension).not.toHaveProperty('replacements');
    expect(
      getBlockProperties({
        type: 'Block',
        name: 'identity',
        content: { type: 'TextContent', value: 'Text', loc: LOC },
        loc: LOC,
      })
    ).toEqual({});
    expect(
      getBlockText({
        type: 'Block',
        name: 'context',
        content: { type: 'MixedContent', properties: { runtime: 'node' }, loc: LOC },
        loc: LOC,
      })
    ).toBeUndefined();
    expect(
      getBlockItems({
        type: 'Block',
        name: 'context',
        content: { type: 'ObjectContent', properties: { runtime: 'node' }, loc: LOC },
        loc: LOC,
      })
    ).toEqual([]);
  });

  it('preserves mixed extension substructures and their source locations', () => {
    const baseLoc = { ...LOC, file: 'base.prs', offset: 2 };
    const incomingLoc = { ...LOC, file: 'incoming.prs', offset: 20 };
    const baseUse = {
      type: 'InlineUseDeclaration' as const,
      path: {
        type: 'PathReference' as const,
        raw: './base',
        segments: ['base'],
        isRelative: true,
        loc: baseLoc,
      },
      loc: baseLoc,
    };
    const incomingUse = {
      type: 'InlineUseDeclaration' as const,
      path: {
        type: 'PathReference' as const,
        raw: './incoming',
        segments: ['incoming'],
        isRelative: true,
        loc: incomingLoc,
      },
      loc: incomingLoc,
    };
    const baseSummary = {
      type: 'MixedContent' as const,
      text: { type: 'TextContent' as const, value: 'Base', loc: baseLoc },
      properties: { base: true },
      listItems: ['base item'],
      inlineUses: [baseUse],
      loc: baseLoc,
    };
    const incomingSummary = {
      type: 'MixedContent' as const,
      text: { type: 'TextContent' as const, value: 'Incoming', loc: incomingLoc },
      properties: { incoming: true },
      listItems: ['incoming item'],
      inlineUses: [incomingUse],
      loc: incomingLoc,
    };
    const mergedSummary = {
      type: 'MixedContent' as const,
      text: {
        type: 'TextContent' as const,
        value: 'Base\n\nIncoming',
        loc: incomingLoc,
      },
      properties: { base: true, incoming: true },
      listItems: ['base item', 'incoming item'],
      inlineUses: [baseUse, incomingUse],
      loc: incomingLoc,
    };
    const baseContent = {
      type: 'ObjectContent' as const,
      properties: { summary: baseSummary },
      loc: baseLoc,
    };
    const mergedContent = {
      type: 'ObjectContent' as const,
      properties: { summary: mergedSummary },
      loc: incomingLoc,
    };

    const reconciled = reconcileBlockBodyAtPath(
      blockContentToBody(baseContent),
      blockContentToBody(incomingSummary),
      baseContent,
      incomingSummary,
      mergedContent,
      ['summary']
    );
    const summary = reconciled.entries[0]!;

    expect(blockBodyToContent(reconciled)).toMatchObject({
      properties: mergedContent.properties,
    });
    if (summary.type !== 'FieldEntry' || summary.value.type !== 'ObjectValueNode') {
      throw new Error('Expected mixed summary field');
    }
    const fields = new Map(summary.value.fields.map((field) => [field.name, field]));
    expect(fields.get('text')?.loc).toEqual(incomingLoc);
    expect(fields.get('listItems')?.loc).toEqual(incomingLoc);
    expect(fields.get('inlineUses')?.loc).toEqual(incomingLoc);
    expect(fields.get('properties')?.value).toMatchObject({
      type: 'ObjectValueNode',
      fields: [
        { name: 'base', loc: baseLoc },
        { name: 'incoming', loc: incomingLoc },
      ],
    });
  });

  it('preserves array and text provenance at extension paths', () => {
    const baseLoc = { ...LOC, file: 'base.prs', offset: 2 };
    const incomingLoc = { ...LOC, file: 'incoming.prs', offset: 20 };
    const baseContent = {
      type: 'ObjectContent' as const,
      properties: { rules: ['base'], summary: 'Base' },
      loc: baseLoc,
    };
    const arrayExtension = {
      type: 'ArrayContent' as const,
      elements: ['incoming'],
      loc: incomingLoc,
    };
    const arrayMerged = {
      type: 'ObjectContent' as const,
      properties: { rules: ['base', 'incoming'], summary: 'Base' },
      loc: incomingLoc,
    };
    const arrayBody = reconcileBlockBodyAtPath(
      blockContentToBody(baseContent),
      blockContentToBody(arrayExtension),
      baseContent,
      arrayExtension,
      arrayMerged,
      ['rules']
    );
    const rules = arrayBody.entries.find(
      (entry): entry is Extract<BlockEntry, { type: 'FieldEntry' }> =>
        entry.type === 'FieldEntry' && entry.name === 'rules'
    );

    expect(rules && valueNodeToValue(rules.value)).toEqual(['base', 'incoming']);
    if (!rules || rules.value.type !== 'ArrayValueNode') {
      throw new Error('Expected rules array');
    }
    expect(rules.value.elements.map((element) => element.loc)).toEqual([baseLoc, incomingLoc]);

    const textExtension = {
      type: 'TextContent' as const,
      value: 'Incoming',
      loc: incomingLoc,
    };
    const textMerged = {
      type: 'ObjectContent' as const,
      properties: { rules: ['base'], summary: 'Base\n\nIncoming' },
      loc: incomingLoc,
    };
    const textBody = reconcileBlockBodyAtPath(
      blockContentToBody(baseContent),
      blockContentToBody(textExtension),
      baseContent,
      textExtension,
      textMerged,
      ['summary']
    );
    const summary = textBody.entries.find(
      (entry): entry is Extract<BlockEntry, { type: 'FieldEntry' }> =>
        entry.type === 'FieldEntry' && entry.name === 'summary'
    );

    expect(summary && valueNodeToValue(summary.value)).toBe('Base\n\nIncoming');
    expect(summary?.value.loc).toEqual(baseLoc);
  });

  it('adds missing nested extension paths with incoming provenance', () => {
    const baseLoc = { ...LOC, file: 'base.prs', offset: 2 };
    const incomingLoc = { ...LOC, file: 'incoming.prs', offset: 20 };
    const baseContent = {
      type: 'ObjectContent' as const,
      properties: { config: { existing: true } },
      loc: baseLoc,
    };
    const incomingContent = {
      type: 'ObjectContent' as const,
      properties: { enabled: true },
      loc: incomingLoc,
    };
    const nestedMerged = {
      type: 'ObjectContent' as const,
      properties: {
        config: {
          existing: true,
          feature: { enabled: true },
          sibling: true,
        },
      },
      loc: incomingLoc,
    };
    const nested = reconcileBlockBodyAtPath(
      blockContentToBody(baseContent),
      blockContentToBody(incomingContent),
      baseContent,
      incomingContent,
      nestedMerged,
      ['config', 'feature']
    );
    const rootMerged = {
      type: 'ObjectContent' as const,
      properties: {
        config: { existing: true },
        feature: { enabled: true },
      },
      loc: incomingLoc,
    };
    const root = reconcileBlockBodyAtPath(
      blockContentToBody(baseContent),
      blockContentToBody(incomingContent),
      baseContent,
      incomingContent,
      rootMerged,
      ['feature']
    );

    expect(blockBodyToContent(nested)).toMatchObject({
      properties: nestedMerged.properties,
    });
    expect(blockBodyToContent(root)).toMatchObject({
      properties: rootMerged.properties,
    });
    const nestedConfig = nested.entries.find(
      (entry): entry is Extract<BlockEntry, { type: 'FieldEntry' }> =>
        entry.type === 'FieldEntry' && entry.name === 'config'
    );
    if (!nestedConfig || nestedConfig.value.type !== 'ObjectValueNode') {
      throw new Error('Expected nested config object');
    }
    expect(nestedConfig.value.fields.find((field) => field.name === 'feature')?.loc).toEqual(
      incomingLoc
    );
    expect(
      root.entries.find(
        (entry): entry is Extract<BlockEntry, { type: 'FieldEntry' }> =>
          entry.type === 'FieldEntry' && entry.name === 'feature'
      )?.loc
    ).toEqual(incomingLoc);
  });

  it('reconciles mixed and mismatched nested extension values', () => {
    const baseLoc = { ...LOC, file: 'base.prs', offset: 2 };
    const incomingLoc = { ...LOC, file: 'incoming.prs', offset: 20 };
    const plainBase = {
      type: 'ObjectContent' as const,
      properties: { summary: { audience: 'developers' } },
      loc: baseLoc,
    };
    const textExtension = {
      type: 'TextContent' as const,
      value: 'Incoming',
      loc: incomingLoc,
    };
    const mixedMerged = {
      type: 'ObjectContent' as const,
      properties: {
        summary: {
          type: 'MixedContent',
          text: textExtension,
          properties: { audience: 'developers' },
          loc: incomingLoc,
        },
      },
      loc: incomingLoc,
    };
    const mixed = reconcileBlockBodyAtPath(
      blockContentToBody(plainBase),
      blockContentToBody(textExtension),
      plainBase,
      textExtension,
      mixedMerged,
      ['summary']
    );

    expect(blockBodyToContent(mixed)).toMatchObject({
      properties: mixedMerged.properties,
    });

    const objectBase = {
      type: 'ObjectContent' as const,
      properties: { config: { existing: true } },
      loc: baseLoc,
    };
    const arrayExtension = {
      type: 'ArrayContent' as const,
      elements: ['replacement'],
      loc: incomingLoc,
    };
    const arrayMerged = {
      type: 'ObjectContent' as const,
      properties: { config: ['replacement'] },
      loc: incomingLoc,
    };
    const array = reconcileBlockBodyAtPath(
      blockContentToBody(objectBase),
      blockContentToBody(arrayExtension),
      objectBase,
      arrayExtension,
      arrayMerged,
      ['config', 'nested']
    );
    const unchanged = reconcileBlockBodyAtPath(
      blockContentToBody(objectBase),
      undefined,
      objectBase,
      objectBase,
      objectBase,
      ['config', 'missing']
    );
    const removedMerged = {
      type: 'ObjectContent' as const,
      properties: { config: { feature: { enabled: true } } },
      loc: incomingLoc,
    };
    const removed = reconcileBlockBodyAtPath(
      blockContentToBody(objectBase),
      blockContentToBody({
        type: 'ObjectContent',
        properties: { enabled: true },
        loc: incomingLoc,
      }),
      objectBase,
      {
        type: 'ObjectContent',
        properties: { enabled: true },
        loc: incomingLoc,
      },
      removedMerged,
      ['config', 'feature']
    );

    expect(blockBodyToContent(array)).toMatchObject({
      properties: arrayMerged.properties,
    });
    expect(blockBodyToContent(unchanged)).toEqual(objectBase);
    expect(blockBodyToContent(removed)).toEqual({
      type: 'ObjectContent',
      properties: removedMerged.properties,
      loc: baseLoc,
    });
  });

  it('returns reconciled content for empty or inapplicable extension paths', () => {
    const content = {
      type: 'ObjectContent' as const,
      properties: { existing: true },
      loc: LOC,
    };
    const body = blockContentToBody(content);
    const changed = {
      type: 'ObjectContent' as const,
      properties: { existing: true, added: true },
      loc: LOC,
    };
    const text = { type: 'TextContent' as const, value: 'Text', loc: LOC };

    const emptyPath = reconcileBlockBodyAtPath(body, undefined, content, changed, changed, []);
    const textContent = reconcileBlockBodyAtPath(body, undefined, content, text, text, [
      'existing',
    ]);
    const emptyRoot = reconcileBlockBodyAtPath(body, undefined, content, changed, changed, ['']);
    const missingRoot = reconcileBlockBodyAtPath(body, undefined, content, changed, changed, [
      'missing',
    ]);

    expect(blockBodyToContent(emptyPath)).toEqual(changed);
    expect(blockBodyToContent(textContent)).toEqual(text);
    expect(blockBodyToContent(emptyRoot)).toEqual(changed);
    expect(blockBodyToContent(missingRoot)).toEqual(changed);
  });

  it('preserves extension bodies and inline-use compatibility projections', () => {
    const block = createCanonicalBlock(
      'identity',
      createBlockBody([{ type: 'TextEntry', text: 'Text', loc: LOC }], LOC, {
        projection: 'TextContent',
      }),
      LOC
    );
    const extension = createCanonicalExtendBlock(
      'context',
      createBlockBody(
        [
          {
            type: 'FieldEntry',
            name: 'runtime',
            value: createValueNode('node', LOC),
            loc: LOC,
          },
        ],
        LOC
      ),
      undefined,
      LOC
    );
    const canonical = createCanonicalProgram({
      operations: [
        {
          type: 'BlockOperation',
          block,
          sourceLayerId: LOC.file,
          loc: LOC,
        },
        {
          type: 'ExtendOperation',
          extension,
          sourceLayerId: LOC.file,
          loc: LOC,
        },
      ],
      meta: { type: 'MetaBlock', fields: { id: 'example' }, loc: LOC },
      loc: LOC,
    });
    const legacy = toLegacyProgram(canonical, { preserveCanonicalBody: true });

    expect(legacy.blocks[0]!.canonicalBody).toEqual(block.body);
    expect(legacy.extends[0]!.canonicalBody).toEqual(extension.body);
    expect(legacy.meta).toEqual(canonical.meta);
    expect(
      getBlockText({
        type: 'Block',
        name: 'context',
        content: { type: 'ObjectContent', properties: {}, loc: LOC },
        loc: LOC,
      })
    ).toBeUndefined();
    expect(
      getBlockItems({
        type: 'Block',
        name: 'standards',
        content: { type: 'ArrayContent', elements: ['one'], loc: LOC },
        loc: LOC,
      })
    ).toEqual(['one']);
    expect(
      getInlineUses({
        type: 'Block',
        name: 'identity',
        content: { type: 'TextContent', value: 'Text', loc: LOC },
        loc: LOC,
      })
    ).toEqual([]);
  });
});

describe('the places of a list entry next to `items`', () => {
  const at = (line: number): SourceLocation => ({ file: 'p.prs', line, column: 1, offset: 0 });
  const field = (name: string, value: ValueNode, line: number): ObjectFieldNode => ({
    type: 'ObjectFieldNode',
    name,
    value,
    loc: at(line),
  });
  const map = (fields: ObjectFieldNode[], line: number): ValueNode => ({
    type: 'ObjectValueNode',
    fields,
    loc: at(line),
  });
  const incoming = (items: ValueNode): BlockBody =>
    createBlockBody(
      [
        { type: 'ListEntry', value: createValueNode('entry', at(11)), loc: at(11) },
        { type: 'FieldEntry', name: 'items', value: items, loc: at(12) },
        { type: 'FieldEntry', name: 'other', value: createValueNode('o', at(15)), loc: at(15) },
      ],
      at(10)
    );
  const content = (items: Value): BlockContent => ({
    type: 'ObjectContent',
    properties: { items, other: 'o' },
    listItems: ['entry'],
    loc: at(10),
  });

  /** The lines of the `items` list of the value `a` after the merge. */
  function lines(baseItems: ValueNode, written: ValueNode, merged: Value[]): unknown[] {
    const base = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 'a',
          value: map([field('items', baseItems, 2)], 1),
          loc: at(1),
        },
      ],
      at(1)
    );
    const body = reconcileBlockBodyAtPath(
      base,
      incoming(written),
      blockBodyToContent(base),
      content(valueNodeToValue(written)),
      { type: 'ObjectContent', properties: { a: { items: merged } }, loc: at(1) },
      ['a']
    );
    const entry = body.entries[0] as { value: ValueNode };
    const result: unknown[] = [];
    const collect = (node: ValueNode): void => {
      if (node.type === 'ObjectValueNode') node.fields.forEach((item) => collect(item.value));
      else if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
      else result.push([valueNodeToValue(node), node.loc.line]);
    };
    collect(entry.value);
    return result;
  }

  it('are kept next to the value of the field', () => {
    const written = map([field('k', createValueNode('value', at(13)), 13)], 12);

    expect(lines(createValueNode('old', at(3)), written, ['entry', { k: 'value' }])).toEqual([
      ['entry', 11],
      ['value', 13],
    ]);
  });

  it('keep the places of a base map which the map joins', () => {
    const base = map([field('m', createValueNode('base', at(3)), 3)], 2);
    const written = map([field('k', createValueNode('value', at(13)), 13)], 12);

    expect(lines(base, written, ['entry', { m: 'base', k: 'value' }])).toEqual([
      ['entry', 11],
      ['base', 3],
      ['value', 13],
    ]);
  });

  it('leave the other fields of the statement as written', () => {
    const written = createValueNode(['listed'], at(14));
    const base = map([field('m', createValueNode('base', at(3)), 3)], 2);

    expect(lines(base, written, ['entry', 'listed'])).toEqual([
      ['entry', 11],
      ['listed', 14],
    ]);
  });

  it('are kept before the elements of a list', () => {
    const written = createValueNode(['listed'], at(14));

    expect(lines(createValueNode('old', at(3)), written, ['entry', 'listed'])).toEqual([
      ['entry', 11],
      ['listed', 14],
    ]);
  });
});

describe('the places of a list entry next to fields of a text', () => {
  const at = (line: number): SourceLocation => ({ file: 'p.prs', line, column: 1, offset: 0 });
  const mixed = (properties: Record<string, Value>, listItems?: Value[]): Value =>
    ({
      type: 'MixedContent',
      text: { type: 'TextContent', value: 'T', loc: at(1) },
      properties,
      ...(listItems ? { listItems } : {}),
      loc: at(1),
    }) as unknown as Value;
  const block = (properties: Record<string, Value>): BlockContent => ({
    type: 'ObjectContent',
    properties,
    loc: at(1),
  });

  it('are in `listItems`, also below a text with fields', () => {
    const baseContent = block({ a: mixed({ n: mixed({}) }) });
    const items = { k: 'v' };
    const incomingContent: BlockContent = {
      type: 'ObjectContent',
      properties: { items },
      listItems: ['entry'],
      loc: at(10),
    };
    const written = createBlockBody(
      [
        { type: 'ListEntry', value: createValueNode('entry', at(11)), loc: at(11) },
        { type: 'FieldEntry', name: 'items', value: createValueNode(items, at(12)), loc: at(12) },
      ],
      at(10)
    );

    const body = reconcileBlockBodyAtPath(
      blockContentToBody(baseContent),
      written,
      baseContent,
      incomingContent,
      block({ a: mixed({ n: mixed({ items }, ['entry']) }) }),
      ['a', 'n']
    );

    const lines: Record<string, number> = {};
    const collect = (node: ValueNode): void => {
      if (node.type === 'ObjectValueNode') node.fields.forEach((field) => collect(field.value));
      else if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
      else lines[String(valueNodeToValue(node))] = node.loc.line;
    };
    collect((body.entries[0] as { value: ValueNode }).value);
    expect(lines['entry']).toBe(11);
  });
});

describe('the places in a joined `items` list', () => {
  const at = (line: number): SourceLocation => ({ file: 'p.prs', line, column: 1, offset: 0 });
  const text = (value: string, line: number): Value =>
    ({ type: 'TextContent', value, loc: at(line) }) as unknown as Value;
  const mixed = (value: string, properties: Record<string, Value>, line: number): Value =>
    ({
      type: 'MixedContent',
      text: text(value, line),
      properties,
      loc: at(line),
    }) as unknown as Value;
  const list = (...elements: [Value, number][]): ValueNode => ({
    type: 'ArrayValueNode',
    elements: elements.map(([value, line]) => ({
      type: 'ArrayElementNode',
      value: createValueNode(value, at(line)),
      loc: at(line),
    })),
    loc: at(1),
  });

  /** The line of each element, and of each field of an object element. */
  function lines(node: ValueNode): unknown[] {
    if (node.type !== 'ArrayValueNode') return [];
    return node.elements.map(({ value }): unknown => {
      if (value.type !== 'ObjectValueNode') return value.loc.line;
      return Object.fromEntries(value.fields.map((item) => [item.name, item.value.loc.line]));
    });
  }

  const merge = (
    base: ValueNode,
    written: ValueNode,
    value: Value[],
    precedence: 'base' | 'incoming' = 'incoming'
  ): unknown[] => lines(mergeValueNodeLocations(base, written, value, precedence, written));

  it('merges a written map into the map of the list', () => {
    const base = list(['e', 2], [{ q: 'Q' }, 3]);

    const result = merge(base, createValueNode({ j: 'J' }, at(9)), ['e', { q: 'Q', j: 'J' }]);

    expect(result).toEqual([2, { q: 3, j: 9 }]);
  });

  it('keeps the entries of both sides when the base wins', () => {
    const base = list(['e', 2], [{ q: 'Q' }, 3]);

    const result = merge(
      base,
      list(['f', 8], [{ j: 'J' }, 9]),
      ['e', 'f', 'new', { q: 'Q', j: 'J' }],
      'base'
    );

    expect(result.slice(0, 2)).toEqual([2, 8]);
    expect(result[3]).toEqual({ q: 3, j: 9 });
  });

  it('keeps the map of the base when the statement writes none', () => {
    const base = list(['e', 2], [{ q: 'Q' }, 3]);

    const result = merge(base, list(['f', 8]), ['e', 'f', { q: 'Q' }]);

    expect(result).toEqual([2, 8, { q: 3 }]);
  });

  it('keeps the line of each text when an equal one is not the last', () => {
    const text = (value: string, line: number): [Value, number] => [
      { type: 'TextContent', value, loc: at(line) } as unknown as Value,
      line,
    ];
    const value = [text('c', 1)[0], text('a', 1)[0], text('b', 1)[0]];

    const result = merge(list(text('a', 2)), list(text('b', 5), text('a', 6)), value);

    // No source has the first text, so it takes the place of the base list
    expect(result).toEqual([1, 6, 5]);
  });

  it('leaves the list as written when the base has no such part', () => {
    const result = merge(list(['e', 2]), list(['f', 8]), ['f', { q: 'Q' }]);

    expect(result[0]).toBe(8);
  });

  it('merges a written text with fields into the map of the list', () => {
    const base = list(['e', 2], [{ q: 'Q' }, 3]);
    const statement = createValueNode(mixed('T', { j: 'J' }, 9), at(9));

    const result = merge(base, statement, ['e', mixed('T', { q: 'Q', j: 'J' }, 9)]);

    expect(result).toHaveLength(2);
    expect(result[0]).toBe(2);
  });

  it('keeps the place of a text entry', () => {
    const base = list([text('entry', 2), 2], [{ q: 'Q' }, 3]);

    const result = merge(base, list([{ j: 'J' }, 9]), [text('entry', 2), { q: 'Q', j: 'J' }]);

    expect(result[0]).toBe(2);
  });

  it('gives a text which gets fields its own place', () => {
    const base = list(['e', 2], [text('T', 3), 3]);
    const value = mixed('T', { k: 'K' }, 3);

    const node = mergeValueNodeLocations(
      base,
      createValueNode({ k: 'K' }, at(9)),
      ['e', value],
      'incoming',
      base
    );

    const part = node.type === 'ArrayValueNode' ? node.elements[1]!.value : node;
    const fields = part.type === 'ObjectValueNode' ? part.fields : [];
    const properties = fields.find((item) => item.name === 'properties')!.value;
    expect(fields.find((item) => item.name === 'text')!.value.loc.line).toBe(3);
    expect(properties.loc.line).toBe(9);
  });

  it('merges a map into a text which has fields', () => {
    const base = list(['e', 2], [mixed('T', { k: 'K' }, 3), 3]);
    const value = mixed('T', { k: 'K', j: 'J' }, 3);

    const node = mergeValueNodeLocations(
      base,
      createValueNode({ j: 'J' }, at(9)),
      ['e', value],
      'incoming',
      base
    );

    expect(valueNodeToValue(node)).toMatchObject(['e', { properties: { k: 'K', j: 'J' } }]);
  });

  it.each([
    ['a list without a part over a list', ['old'], ['f']],
    ['a map over a map', { q: 'Q' }, { j: 'J' }],
    ['an empty list over a map', { q: 'Q' }, []],
  ])('writes the statement as it is for %s', (_name, before: Value, items: Value) => {
    const field = (value: ValueNode, line: number): ObjectFieldNode => ({
      type: 'ObjectFieldNode',
      name: 'items',
      value,
      loc: at(line),
    });
    const base = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 'a',
          value: {
            type: 'ObjectValueNode',
            fields: [field(createValueNode(before, at(2)), 2)],
            loc: at(1),
          },
          loc: at(1),
        },
      ],
      at(1)
    );
    const written = createBlockBody(
      [{ type: 'FieldEntry', name: 'items', value: createValueNode(items, at(9)), loc: at(9) }],
      at(8)
    );

    const body = reconcileBlockBodyAtPath(
      base,
      written,
      blockBodyToContent(base),
      blockBodyToContent(written),
      { type: 'ObjectContent', properties: { a: { items: ['x'] } }, loc: at(1) },
      ['a']
    );

    const value = (body.entries[0] as { value: ValueNode }).value;
    expect(valueNodeToValue(value)).toHaveProperty('items');
  });

  const bodyWithItems = (items: ValueNode): BlockBody =>
    createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 'a',
          value: {
            type: 'ObjectValueNode',
            fields: [{ type: 'ObjectFieldNode', name: 'items', value: items, loc: at(2) }],
            loc: at(1),
          },
          loc: at(1),
        },
      ],
      at(1)
    );

  /** The node of `a.items` after a statement at `path` wrote one field. */
  function written(items: ValueNode, field: string, merged: Value[], path: string[]): ValueNode {
    const base = bodyWithItems(items);
    const statement = createBlockBody(
      [{ type: 'FieldEntry', name: field, value: createValueNode('D', at(9)), loc: at(9) }],
      at(8)
    );
    const body = reconcileBlockBodyAtPath(
      base,
      statement,
      blockBodyToContent(base),
      blockBodyToContent(statement),
      { type: 'ObjectContent', properties: { a: { items: merged } }, loc: at(1) },
      path
    );
    const value = (body.entries[0] as { value: ValueNode }).value;
    return value.type === 'ObjectValueNode' ? value.fields[0]!.value : value;
  }

  it('keeps the places beside a path below a joined list', () => {
    const items = list(['e', 2], [{ q: 'Q', b: { c: 'C' } }, 3]);
    const merged = ['e', { q: 'Q', b: { c: 'C', d: 'D' } }];

    const node = written(items, 'd', merged, ['a', 'items', 'b']);

    expect(valueNodeToValue(node)).toEqual(merged);
    expect(lines(node).at(0)).toBe(2);
  });

  it.each<[string, ValueNode]>([
    ['a list', list([{ q: 'Q' }, 3])],
    ['a map', createValueNode({ q: 'Q' }, at(3))],
  ])('keeps the place of %s which an empty map is written over', (_name, items) => {
    const base = bodyWithItems(items);
    const statement = createBlockBody(
      [
        { type: 'ListEntry', value: createValueNode('f', at(8)), loc: at(8) },
        { type: 'FieldEntry', name: 'items', value: createValueNode({}, at(9)), loc: at(9) },
      ],
      at(8)
    );

    const body = reconcileBlockBodyAtPath(
      base,
      statement,
      blockBodyToContent(base),
      blockBodyToContent(statement),
      { type: 'ObjectContent', properties: { a: { items: ['f', { q: 'Q' }] } }, loc: at(1) },
      ['a']
    );

    const value = (body.entries[0] as { value: ObjectValueNode }).value;
    const elements = (value.fields[0]!.value as ArrayValueNode).elements;
    expect(elements.map(({ loc }) => loc.line)).toEqual([8, 3]);
  });

  it('keeps the places in a list below a written map', () => {
    const base = bodyWithItems(list(['e', 2], [{ q: 'Q' }, 3]));
    const holder = (value: Value): Value => ({ b: value, k: 'K' });
    const outer = (body: BlockBody): BlockBody => {
      const { value } = body.entries[0] as { value: ValueNode };
      const fields: ObjectFieldNode[] = [
        { type: 'ObjectFieldNode', name: 'b', value, loc: at(1) },
        { type: 'ObjectFieldNode', name: 'k', value: createValueNode('K', at(1)), loc: at(1) },
      ];
      const node: ObjectValueNode = { type: 'ObjectValueNode', fields, loc: at(1) };
      return createBlockBody([{ type: 'FieldEntry', name: 'a', value: node, loc: at(1) }], at(1));
    };
    const statement = createBlockBody(
      Object.entries(holder({ items: ['f'] }) as Record<string, Value>).map(([name, value]) => ({
        type: 'FieldEntry' as const,
        name,
        value: createValueNode(value, at(9)),
        loc: at(9),
      })),
      at(8)
    );
    const merged = holder({ items: ['e', 'f', { q: 'Q' }] });

    const body = reconcileBlockBodyAtPath(
      outer(base),
      statement,
      blockBodyToContent(outer(base)),
      blockBodyToContent(statement),
      { type: 'ObjectContent', properties: { a: merged }, loc: at(1) },
      ['a']
    );

    const value = (body.entries[0] as { value: ObjectValueNode }).value;
    const below = value.fields.find(({ name }) => name === 'b')!.value as ObjectValueNode;
    expect(lines(below.fields[0]!.value)).toEqual([2, 9, { q: 3 }]);
  });

  it('keeps the place of a text which stays an element of its own', () => {
    const written = list([text('U', 9), 9]);
    const base = list(['e', 2], [text('T', 3), 3]);
    const value = ['e', text('T', 3), text('U', 9)];

    const node = mergeValueNodeLocations(base, written, value, 'incoming', written);

    expect((node as ArrayValueNode).elements.map(({ loc }) => loc.line)).toEqual([2, 3, 9]);
  });

  it.each([
    ['fields', false, true],
    ['a text with fields', true, true],
    ['a text with fields, from entries alone', true, false],
  ])('keeps the place of a map beside a text written into %s', (_name, isMixed, hasText) => {
    const entries = (...elements: [Value, number][]): ObjectFieldNode => ({
      type: 'ObjectFieldNode',
      name: 'items',
      value: list(...elements),
      loc: at(1),
    });
    const holder = (items: ObjectFieldNode, isText: boolean, line: number): ValueNode => {
      const fields: ObjectValueNode = { type: 'ObjectValueNode', fields: [items], loc: at(line) };
      const shell = createValueNode(mixed('T', {}, line), at(line)) as ObjectValueNode;
      return isText
        ? {
            ...shell,
            fields: shell.fields.map((f) =>
              f.name === 'properties' ? { ...f, value: fields } : f
            ),
          }
        : fields;
    };
    const field = (value: ValueNode, line: number): BlockBody =>
      createBlockBody([{ type: 'FieldEntry', name: 'a', value, loc: at(line) }], at(line));
    const base = field(holder(entries(['e', 2], [{ q: 'Q' }, 3]), isMixed, 1), 1);
    const own = createBlockBody(
      [
        ...(hasText
          ? [{ type: 'TextEntry' as const, text: text('U', 9) as never, loc: at(9) }]
          : []),
        { type: 'ListEntry', value: createValueNode('f', at(8)), loc: at(8) },
      ],
      at(8)
    );
    const value = mixed('U', { items: ['e', 'f', { q: 'Q' }] }, 9);

    const body = reconcileBlockBodyAtPath(
      base,
      own,
      blockBodyToContent(base),
      blockBodyToContent(own),
      { type: 'ObjectContent', properties: { a: value }, loc: at(1) },
      ['a']
    );

    const node = (body.entries[0] as { value: ObjectValueNode }).value;
    const inner = node.fields.find(({ name }) => name === 'properties')!.value as ObjectValueNode;
    const items = inner.fields.find(({ name }) => name === 'items')!.value as ArrayValueNode;
    expect(items.elements.map(({ loc }) => loc.line)).toEqual([2, 8, 3]);
  });

  it('keeps the place of a map which gets a text', () => {
    const items = list(['e', 2], [{ q: 'Q' }, 3]);
    const merged = ['e', mixed('T', { q: 'Q', k: 'D' }, 9)];

    const node = written(items, 'k', merged, ['a', 'items']);

    const part = (node as ArrayValueNode).elements[1]!.value;
    const properties = (part as ObjectValueNode).fields.find((f) => f.name === 'properties')!;
    const fields = (properties.value as ObjectValueNode).fields;
    expect(fields.map((f) => [f.name, f.value.loc.line])).toEqual([
      ['q', 3],
      ['k', 9],
    ]);
  });

  it('writes an empty list over a text as it is', () => {
    const items = createValueNode(text('T', 2), at(2));

    const node = written(items, 'items', [], ['a']);

    expect(valueNodeToValue(node)).toEqual([]);
  });

  it.each<[string, string, Value, string[], number]>([
    ['below a written path', 'items', { j: 'J' }, ['a'], 1],
    ['at a path which ends at the list', 'j', 'J', ['a', 'items'], 9],
  ])('keeps the places of a joined list %s', (_name, field, fields, path, line) => {
    const items = list(['e', 2], [{ q: 'Q' }, 3]);
    const base = bodyWithItems(items);
    // A map is written with the place of line 1, a value of its own with its line
    const value = createValueNode(fields, at(path.length === 1 ? 1 : 9));
    const written = createBlockBody(
      [{ type: 'FieldEntry', name: field, value, loc: at(9) }],
      at(8)
    );

    const body = reconcileBlockBodyAtPath(
      base,
      written,
      blockBodyToContent(base),
      blockBodyToContent(written),
      {
        type: 'ObjectContent',
        properties: { a: { items: ['e', { q: 'Q', j: 'J' }] } },
        loc: at(1),
      },
      path
    );

    const merged = (body.entries[0] as { value: ValueNode }).value;
    const node = merged.type === 'ObjectValueNode' ? merged.fields[0]!.value : merged;
    expect(lines(node)).toEqual([2, { q: 3, j: line }]);
  });

  it.each([
    ['fields', false],
    ['an `items` field', true],
  ])('keeps the places of dash entries written next to %s below the list', (_, hasItems) => {
    const path = ['a', 'items'];
    const base = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 'a',
          value: createValueNode({ items: ['e', { q: 'Q' }] }, at(2)),
          loc: at(2),
        },
      ],
      at(1)
    );
    const name = hasItems ? 'items' : 'j';
    const fieldValue: Value = hasItems ? ['g'] : 'J';
    const written = createBlockBody(
      [
        { type: 'ListEntry', value: createValueNode('f', at(8)), loc: at(8) },
        { type: 'FieldEntry', name, value: createValueNode(fieldValue, at(9)), loc: at(9) },
      ],
      at(7)
    );
    const content = blockBodyToContent(written);

    const beside = contentBesideEntries(written, content, blockBodyToContent(base), path);
    const body = reconcileBlockBodyAtPath(
      base,
      written,
      blockBodyToContent(base),
      content,
      {
        type: 'ObjectContent',
        properties: { a: { items: ['e', 'f', { q: 'Q', [name]: fieldValue }] } },
        loc: at(1),
      },
      path
    );

    expect(beside).toMatchObject({ listItems: ['f'] });
    expect((beside as ObjectContent).properties).toEqual(hasItems ? { items: ['g'] } : { j: 'J' });
    const merged = (body.entries[0] as { value: ValueNode }).value as ObjectValueNode;
    expect(lines(merged.fields[0]!.value)).toEqual([2, 8, { q: 2, [name]: 9 }]);
  });

  it('keeps the content of a statement which needs no entries apart', () => {
    const base: BlockContent = {
      type: 'ObjectContent',
      properties: { a: { items: ['e'] } },
      loc: at(1),
    };
    const content: BlockContent = { type: 'ObjectContent', properties: { j: 'J' }, loc: at(2) };
    const body = blockContentToBody(content);
    const list: BlockContent = { type: 'ArrayContent', elements: ['f'], loc: at(2) };

    expect(contentBesideEntries(body, content, base, ['a', 'items'])).toBe(content);
    expect(contentBesideEntries(undefined, content, base, ['a', 'items'])).toBe(content);
    expect(contentBesideEntries(body, list, base, ['a', 'items'])).toBe(list);
    expect(contentBesideEntries(body, content, base, ['a'])).toBe(content);
    const folded: BlockContent = { ...content, properties: { items: ['f'], j: 'J' } };
    const beside = createBlockBody(
      [{ type: 'ListEntry', value: createValueNode('f', at(2)), loc: at(2) }],
      at(2)
    );
    expect(contentBesideEntries(beside, folded, base, ['a', 'items'])).toBe(folded);
    expect(contentBesideEntries(body, content, base, ['a', 'items'], false)).toBe(content);
  });

  it('reads the list below a list `items` in the element which a write goes into', () => {
    const base: BlockContent = {
      type: 'ObjectContent',
      properties: { a: { items: ['e', { b: ['X'] }] } },
      loc: at(1),
    };
    const empty = createBlockBody([], at(2));
    const path = ['a', 'items', 'b'];

    expect(listContentAtPath(empty, base, path, at(2))).toMatchObject({ type: 'ArrayContent' });
    expect(listContentAtPath(empty, base, path, at(2), false, false)).toBeUndefined();
  });

  it('keeps the place of a field `properties` which a text gets', () => {
    const items = list(['e', 2], [text('T', 3), 3]);
    const merged = ['e', mixed('T', { properties: 'P' }, 9)];

    const result = written(items, 'properties', merged, ['a', 'items']);

    const part = (result as ArrayValueNode).elements[1]!.value as ObjectValueNode;
    const properties = part.fields.find((item) => item.name === 'properties')!;
    expect((properties.value as ObjectValueNode).fields.map((item) => item.name)).toEqual([
      'properties',
    ]);
  });
});

describe('dash entries over an object', () => {
  const at = (line: number): SourceLocation => ({ file: 'p.prs', line, column: 1 });
  const object = (properties: Record<string, Value>): ObjectContent => ({
    type: 'ObjectContent',
    properties,
    loc: at(1),
  });

  it('get their own places in its items', () => {
    const base = object({ git: { commits: ['a'] } });
    const incoming = createBlockBody(
      [2, 3].map((line) => ({
        type: 'ListEntry' as const,
        value: createValueNode(`n${line}`, at(line)),
        loc: at(line),
      })),
      at(1)
    );

    const reconciled = reconcileBlockBodyAtPath(
      blockContentToBody(base),
      incoming,
      base,
      object({ items: ['n2', 'n3'] }),
      object({ git: { commits: ['a'], items: ['n2', 'n3'] } }),
      ['git']
    );

    const git = reconciled.entries[0]!;
    if (git.type !== 'FieldEntry' || git.value.type !== 'ObjectValueNode') {
      throw new Error('Expected git object field');
    }
    const items = git.value.fields.find((field) => field.name === 'items')!.value;
    if (items.type !== 'ArrayValueNode') throw new Error('Expected items list');
    expect(items.elements.map((element) => element.loc)).toEqual([at(2), at(3)]);
  });

  /** The nodes of `n` after dash entries in lines 5 and 6 over a map in line 1. */
  function nodeOverMap(rest: BlockEntry[], merged: Value): ObjectValueNode {
    const base = object({ n: { items: { q: 'Q' } } });
    const incoming = createBlockBody(
      [
        ...[5, 6].map((line) => ({
          type: 'ListEntry' as const,
          value: createValueNode(`e${line}`, at(line)),
          loc: at(line),
        })),
        ...rest,
      ],
      at(4)
    );
    const reconciled = reconcileBlockBodyAtPath(
      blockContentToBody(base),
      incoming,
      base,
      object({ items: ['e5', 'e6'] }),
      object({ n: merged }),
      ['n']
    );
    return (reconciled.entries[0] as { value: ObjectValueNode }).value;
  }

  it('and the map keep their own places', () => {
    const node = nodeOverMap([], { items: ['e5', 'e6', { q: 'Q' }] });

    const items = node.fields.find((field) => field.name === 'items')!.value as ArrayValueNode;
    expect(items.elements.slice(0, 2).map((element) => element.loc)).toEqual([at(5), at(6)]);
    const map = items.elements[2]!.value as ObjectValueNode;
    expect(map.fields.map(({ name, loc }) => [name, loc])).toEqual([['q', at(1)]]);
  });

  it('keep their own places next to a new text', () => {
    const text = { type: 'TextContent' as const, value: 'T', loc: at(7) };
    const node = nodeOverMap([{ type: 'TextEntry', text: 'T', loc: at(7) }], {
      type: 'MixedContent',
      text,
      properties: { items: { q: 'Q' } },
      listItems: ['e5', 'e6'],
      loc: at(4),
    } as unknown as Value);

    const entries = node.fields.find((field) => field.name === 'listItems')!.value;
    expect((entries as ArrayValueNode).elements.map((element) => element.loc)).toEqual([
      at(5),
      at(6),
    ]);
  });
});

describe('the places of dash entries which a path writes', () => {
  const at = (line: number): SourceLocation => ({ file: 'p.prs', line, column: 1, offset: 0 });
  const text = { type: 'TextContent' as const, value: 'T', loc: at(7) };
  const entries: BlockEntry[] = [
    { type: 'ListEntry', value: createValueNode('f', at(5)), loc: at(5) },
    { type: 'ListEntry', value: createValueNode('g', at(6)), loc: at(6) },
  ];

  /** The line of each element of `a.items` after the statement in line 4. */
  function linesAfter(statement: BlockEntry[], merged: Value, items: Value): number[] {
    const base = createBlockBody(
      [{ type: 'FieldEntry', name: 'a', value: createValueNode({}, at(2)), loc: at(2) }],
      at(1)
    );
    const written = createBlockBody(statement, at(4));
    const content = blockBodyToContent(written) as ObjectContent;
    const body = reconcileBlockBodyAtPath(
      base,
      written,
      blockBodyToContent(base),
      { ...content, properties: { ...content.properties, items, k: 'K' } },
      { type: 'ObjectContent', properties: { a: merged }, loc: at(1) },
      ['a']
    );
    const { value } = body.entries[0] as { value: ObjectValueNode };
    const field = (node: ObjectValueNode, name: string): ValueNode | undefined =>
      node.fields.find((candidate) => candidate.name === name)?.value;
    const holder = (field(value, 'properties') as ObjectValueNode | undefined) ?? value;
    return (field(holder, 'items') as ArrayValueNode).elements.map(({ loc }) => loc.line);
  }

  it('are the lines of the entries', () => {
    expect(linesAfter(entries, { items: ['f', 'g'] }, ['f', 'g'])).toEqual([5, 6]);
  });

  it('are the lines of the entries next to a text', () => {
    const properties = { items: ['f', 'g'] };
    const merged = { type: 'MixedContent', text, properties, loc: at(4) } as unknown as Value;

    const lines = linesAfter([...entries, { type: 'TextEntry', text: 'T', loc: at(7) }], merged, [
      'f',
      'g',
    ]);

    expect(lines).toEqual([5, 6]);
  });

  it.each<[string, Value, number]>([
    ['a shorter list', ['f'], 4],
    ['no list', 'f', 2],
  ])('are not used for %s', (_name, items, line) => {
    expect(linesAfter(entries, { items: ['f'] }, items)).toEqual([line]);
  });
});

describe('reconcileValueNode with nested values', () => {
  const loc: SourceLocation = { file: 'p.prs', line: 1, column: 1 };

  /** How often a call reads a text which is in as many lists and maps. */
  function readsAtDepth(depth: number): number {
    let reads = 0;
    let node: ValueNode = Object.defineProperty({ type: 'ScalarValueNode', loc }, 'value', {
      enumerable: true,
      get: () => {
        reads++;
        return 'old';
      },
    }) as ValueNode;
    let value: Value = 'new';
    for (let level = 0; level < depth; level++) {
      if (level % 2 === 0) {
        const field: ObjectFieldNode = { type: 'ObjectFieldNode', name: 'a', value: node, loc };
        node = { type: 'ObjectValueNode', fields: [field], loc };
        value = { a: value };
      } else {
        const elements = [{ type: 'ArrayElementNode' as const, value: node, loc }];
        node = { type: 'ArrayValueNode', elements, loc };
        value = [value];
      }
    }
    reconcileValueNode(node, value);
    return reads;
  }

  it('copies a value once, however deep it is', () => {
    const [flat, deep] = [readsAtDepth(2), readsAtDepth(20)];

    expect(deep).toBe(flat);
    expect(deep).toBeGreaterThan(0);
  });

  it('gives the same nodes as a new value has', () => {
    const before = createValueNode({ a: [{ b: 'old', c: ['x'] }], d: 1 }, loc);
    const value: Value = { a: [{ b: 'new', c: ['x', 'y'] }], d: 2 };

    const result = reconcileValueNode(before, value);

    // As texts, so the order of the keys counts too
    expect(JSON.stringify(result)).toBe(JSON.stringify(createValueNode(value, loc)));
  });
});

describe('withUniqueEntries', () => {
  const ext = (content: BlockContent): ExtendBlock => ({
    type: 'ExtendBlock',
    targetPath: 'standards.a',
    content,
    canonicalBody: blockContentToBody(content),
    loc: LOC,
  });

  it('keeps the first of equal entries, with its place', () => {
    const base = { type: 'ObjectContent' as const, properties: { items: ['c'] }, loc: LOC };
    const unique = withUniqueEntries(
      ext({ ...base, listItems: ['a', 'b', 'a', { k: 1 }, { k: 1 }] })
    );

    expect(unique.content).toEqual({ ...base, listItems: ['a', 'b', { k: 1 }] });
    expect(blockBodyToContent(unique.canonicalBody!)).toEqual(unique.content);
  });

  it('returns an extend without equal entries as it is', () => {
    const list = ext({ type: 'ArrayContent', elements: ['a', 'a'], loc: LOC });
    const object = ext({
      type: 'ObjectContent',
      properties: {},
      listItems: ['a', 1, '1'],
      loc: LOC,
    });

    expect(withUniqueEntries(list)).toBe(list);
    expect(withUniqueEntries(object)).toBe(object);
  });
});
