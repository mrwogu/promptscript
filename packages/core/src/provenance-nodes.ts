import type { SourceLocation, ValueNode } from './types/index.js';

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
