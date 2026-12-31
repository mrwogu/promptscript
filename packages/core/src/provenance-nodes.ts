import type {
  BlockBody,
  CanonicalBlock,
  ProgramInput,
  ProvenanceAction,
  ProvenanceEntry,
  ProvenanceEvent,
  ProvenanceStep,
  SourceLocation,
  ValueNode,
} from './types/index.js';
import { blockContentToBody, isCanonicalProgram } from './canonical-ast.js';
import { deepClone } from './utils/index.js';

/** Data of the resolver, which a path never names. */
export function isInternalProperty(name: string): boolean {
  return name.startsWith('__') || name === 'composedFrom';
}

/** A place in a file as one text. */
export function sourceKey(source: SourceLocation): string {
  return `${source.file}\0${source.line}\0${source.column}\0${source.offset ?? ''}`;
}

/** The value of a node without the places in it. */
export function valueNodeToValue(node: ValueNode): unknown {
  switch (node.type) {
    case 'ArrayValueNode':
      return node.elements.map((element) => valueNodeToValue(element.value));
    case 'ObjectValueNode':
      return Object.fromEntries(
        node.fields.map((field) => [field.name, valueNodeToValue(field.value)])
      );
    case 'TextValueNode':
    case 'ScalarValueNode':
      return node.value;
    case 'TemplateValueNode':
      return { type: node.type, name: node.name };
    case 'TypeExpressionValueNode':
      return { type: node.type, expression: node.expression };
  }
}

export interface MutableProvenanceEntry {
  path: string;
  kind: ProvenanceEntry['kind'];
  source: SourceLocation;
  history: ProvenanceStep[];
}

export function cloneLocation(location: SourceLocation): SourceLocation {
  return deepClone(location);
}

export function declarationStep(source: SourceLocation, action: ProvenanceAction): ProvenanceStep {
  return {
    operation: 'declaration',
    action,
    source: cloneLocation(source),
    chain: [],
  };
}

function addEntry(
  entries: Map<string, MutableProvenanceEntry>,
  path: string,
  kind: ProvenanceEntry['kind'],
  source: SourceLocation,
  action: ProvenanceAction = 'declared'
): void {
  const existing = entries.get(path);
  if (existing) {
    existing.source = cloneLocation(source);
    existing.kind = kind;
    existing.history.push(declarationStep(source, action));
    return;
  }

  entries.set(path, {
    path,
    kind,
    source: cloneLocation(source),
    history: [declarationStep(source, action)],
  });
}

function collectValueNode(
  entries: Map<string, MutableProvenanceEntry>,
  node: ValueNode,
  path: string
): void {
  switch (node.type) {
    case 'ArrayValueNode':
      node.elements.forEach((element, index) => {
        const elementPath = `${path}[${index}]`;
        addEntry(entries, elementPath, 'list', element.loc);
        collectValueNode(entries, element.value, elementPath);
      });
      return;
    case 'ObjectValueNode':
      node.fields.forEach((field) => {
        if (isInternalProperty(field.name)) return;
        const fieldPath = `${path}.${field.name}`;
        addEntry(entries, fieldPath, 'value', field.loc);
        collectValueNode(entries, field.value, fieldPath);
      });
      return;
    case 'TextValueNode':
    case 'TemplateValueNode':
    case 'TypeExpressionValueNode':
    case 'ScalarValueNode':
      return;
  }
}

function collectBodyEntries(
  entries: Map<string, MutableProvenanceEntry>,
  blockName: string,
  body: BlockBody
): void {
  let textIndex = 0;
  let listIndex = 0;
  let inlineUseIndex = 0;

  for (const entry of body.entries) {
    switch (entry.type) {
      case 'FieldEntry': {
        if (isInternalProperty(entry.name)) break;
        const path = `${blockName}.${entry.name}`;
        addEntry(entries, path, 'field', entry.loc);
        collectValueNode(entries, entry.value, path);
        break;
      }
      case 'ListEntry': {
        const path = `${blockName}[${listIndex}]`;
        listIndex++;
        addEntry(entries, path, 'list', entry.loc);
        collectValueNode(entries, entry.value, path);
        break;
      }
      case 'TextEntry': {
        addEntry(entries, `${blockName}.text[${textIndex}]`, 'text', entry.loc);
        textIndex++;
        break;
      }
      case 'InlineUseEntry':
        addEntry(entries, `${blockName}.@use[${inlineUseIndex}]`, 'inline-use', entry.loc);
        inlineUseIndex++;
        break;
      case 'PresentationEntry':
        addEntry(entries, `${blockName}.$header`, 'value', entry.loc);
        break;
    }
  }
}

function getCanonicalBlocks(input: ProgramInput): readonly CanonicalBlock[] {
  if (isCanonicalProgram(input)) return input.blocks;
  return input.blocks.map((block) => ({
    type: 'CanonicalBlock',
    name: block.name,
    body: block.canonicalBody ?? blockContentToBody(block.content),
    content: block.content,
    loc: block.loc,
  }));
}

/** An entry for each value of a program, with the place which the AST has for it. */
export function collectEntries(input: ProgramInput): Map<string, MutableProvenanceEntry> {
  const entries = new Map<string, MutableProvenanceEntry>();
  for (const block of getCanonicalBlocks(input)) {
    addEntry(entries, block.name, 'block', block.loc);
    collectBodyEntries(entries, block.name, block.body);
  }
  return entries;
}

export function eventStep(event: ProvenanceEvent): ProvenanceStep {
  const { operation, action, source, strategy, target, reference, alias, removed, trace, chain } =
    event;
  return {
    operation,
    action,
    source: cloneLocation(source),
    ...(strategy ? { strategy } : {}),
    ...(target ? { target } : {}),
    ...(reference ? { reference } : {}),
    ...(alias ? { alias } : {}),
    ...(removed ? { removed: deepClone(removed) } : {}),
    ...(trace ? { trace: deepClone(trace) } : {}),
    chain: deepClone(chain ?? []),
  };
}

/**
 * What makes two steps or events the same. The chain of a `@use` path is left out: a file
 * which is imported along many paths would get one for each path, and their number grows
 * exponentially. An `@inherit` chain stays, as readers of the trace follow it.
 */
function identityKey(item: ProvenanceStep | ProvenanceEvent): string {
  const inherited = item.chain?.every((link) => link.operation === 'inherit');
  return JSON.stringify({ ...item, chain: inherited ? item.chain : undefined });
}

/** The first of each item, in order. */
export function uniqueByIdentity<T extends ProvenanceStep | ProvenanceEvent>(
  items: readonly T[]
): T[] {
  const byKey = new Map<string, T>();
  for (const item of items) {
    const key = identityKey(item);
    if (!byKey.has(key)) byKey.set(key, item);
  }
  return [...byKey.values()];
}

export function pathSort(left: ProvenanceEntry, right: ProvenanceEntry): number {
  return Number(left.path > right.path) - Number(left.path < right.path);
}
