import type { ValidationRule, RuleContext } from '../types.js';
import {
  isNodeOfType,
  isParserNode,
  isTextContent,
  valueNodeToValue,
  type Block,
  type SourceLocation,
  type Value,
  type ValueNode,
} from '@promptscript/core';
import { walkBlocks, getBlockName } from '../walker.js';
import { blockEntries, skillEntry } from './skill-fields.js';

const REQUIRED_FIELDS = ['input', 'output'] as const;

/**
 * PS023: Valid examples validation.
 *
 * Validates that every example entry has the required `input` and `output`
 * fields, and that both are text that is not empty. Checks both:
 * - (a) Top-level @examples blocks
 * - (b) `examples` properties nested inside @skills entries
 */
export const validExamples: ValidationRule = {
  id: 'PS023',
  name: 'valid-examples',
  description: 'Validate that example entries have required input and output text fields',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    // (a) Top-level @examples blocks
    walkBlocks(ctx.ast, (block) => {
      if (getBlockName(block) !== 'examples') return;

      if (block.type !== 'Block') return;
      const { content } = block;
      if (content.type === 'MixedContent' && content.text) {
        reportLostText('@examples has a text beside its fields', content.text.loc, ctx.report);
      }
      if (content.type === 'ObjectContent' || content.type === 'MixedContent') {
        validateExamplesObject(content.properties, block, [], ctx.report);
      }
    });

    // (b) examples nested inside @skills entries
    const skillsBlock = ctx.ast.blocks.find((b) => b.name === 'skills');
    const skills = blockEntries(skillsBlock);
    if (!skillsBlock) return;

    for (const [skillName, skillValue] of Object.entries(skills)) {
      const examples = skillEntry(skillValue)?.['examples'];
      if (examples === undefined) continue;

      const path = [skillName, 'examples'];
      const fields = fieldsBesideText(
        examples,
        `Skill "${skillName}" has a text beside its fields in "examples"`,
        locationOf(skillsBlock, path),
        ctx.report
      );
      if (isRecord(fields)) {
        validateExamplesObject(fields, skillsBlock, path, ctx.report);
        continue;
      }
      ctx.report({
        message: `Skill "${skillName}" has ${kindOf(examples)} as "examples", but it must be an object with named examples.`,
        location: locationOf(skillsBlock, path),
        suggestion: 'Write it as { name: { input: "..." output: "..." } }.',
      });
    }
  },
};

/** Whether the value is an object written by the user, not an AST node. */
function isRecord(value: Value | undefined): value is Record<string, Value> {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !isParserNode(value)
  );
}

function reportLostText(
  problem: string,
  location: SourceLocation,
  report: RuleContext['report']
): void {
  report({
    message: `${problem}, and the text is not printed.`,
    location,
    suggestion: 'Remove the text, or write it in a field which is printed.',
  });
}

/**
 * The fields of a value which also has a free text, which is reported as not
 * printed. Any other value is returned as it is.
 */
function fieldsBesideText(
  value: Value,
  problem: string,
  location: SourceLocation,
  report: RuleContext['report']
): Value {
  let fields: Value = value;
  if (isNodeOfType(value, 'MixedContent')) {
    fields = value.properties;
    if (value.text) reportLostText(problem, location, report);
  }
  return fields;
}

/** Name of the kind of a value, for messages. */
function kindOf(value: Value): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'a list';
  if (typeof value === 'string') return 'text';
  if (typeof value !== 'object') return `a ${typeof value}`;
  switch (isParserNode(value) ? value.type : undefined) {
    case 'TextContent':
      return 'text';
    case 'TypeExpression':
      return 'a type name';
    case 'TemplateExpression':
      return 'a placeholder';
    default:
      return 'an object';
  }
}

/** Kinds that no target prints as they are written. */
const NOT_TEXT: ReadonlySet<string> = new Set(['null', 'a list', 'an object']);

function isEmptyText(value: Value): boolean {
  const text = isTextContent(value) ? value.value : value;
  return typeof text === 'string' && text.trim() === '';
}

/** What is wrong with a required field, undefined when it is fine. */
function fieldProblem(
  field: string,
  value: Value | undefined
): { problem: string; suggestion: string } | undefined {
  if (value === undefined) {
    return {
      problem: `is missing required "${field}" field.`,
      suggestion: `Add an "${field}" field to the example entry.`,
    };
  }
  const kind = kindOf(value);
  if (NOT_TEXT.has(kind)) {
    return {
      problem: `has ${kind} as "${field}", but it must be text.`,
      suggestion: `Write "${field}" as a string, or as a text block in triple quotes when it has more than one line.`,
    };
  }
  if (!isEmptyText(value)) return undefined;
  return {
    problem: `has an empty "${field}", so it is not printed.`,
    suggestion: `Write the text of "${field}", or remove the example.`,
  };
}

/** The fields below a node. A value with a text has the fields of the author in `properties`. */
function fieldsBelow(node: ValueNode): { name: string; value: ValueNode }[] {
  if (node.type !== 'ObjectValueNode') return [];
  if (!isNodeOfType(valueNodeToValue(node), 'MixedContent')) return [...node.fields];
  const properties = node.fields.find((field) => field.name === 'properties');
  return properties ? fieldsBelow(properties.value) : [];
}

/**
 * Location of a value inside a block. When a name of the path is missing, it is
 * the location of the last object found, or of the block when there is none.
 */
function locationOf(block: Block, path: readonly string[]): SourceLocation {
  let fields = (block.canonicalBody?.entries ?? []).flatMap((item) =>
    item.type === 'FieldEntry' ? [{ name: item.name, value: item.value }] : []
  );
  let node: ValueNode | undefined;
  for (const name of path) {
    // The last field of a name wins, as in the value itself
    const next = new Map(fields.map((field) => [field.name, field.value])).get(name);
    if (!next) break;
    node = next;
    fields = fieldsBelow(next);
  }
  return node?.loc ?? block.loc;
}

/**
 * @param path - Names from the block to the object that holds the examples
 */
function validateExamplesObject(
  examples: Record<string, Value>,
  block: Block,
  path: readonly string[],
  report: RuleContext['report']
): void {
  const [skillName] = path;
  for (const [exampleName, example] of Object.entries(examples)) {
    // The resolver writes this name, all others are from the user
    if (exampleName === '__layerTrace') continue;

    const prefix =
      skillName === undefined
        ? `Example "${exampleName}"`
        : `Skill "${skillName}", example "${exampleName}"`;

    const fields = fieldsBesideText(
      example,
      `${prefix} has a text beside its fields`,
      locationOf(block, [...path, exampleName]),
      report
    );
    if (!isRecord(fields)) {
      report({
        message: `${prefix} is ${kindOf(example)}, but it must be an object with "input" and "output".`,
        location: locationOf(block, [...path, exampleName]),
        suggestion: 'Write it as { input: "..." output: "..." }.',
      });
      continue;
    }

    for (const field of REQUIRED_FIELDS) {
      const found = fieldProblem(field, fields[field]);
      if (!found) continue;
      report({
        message: `${prefix} ${found.problem}`,
        location: locationOf(block, [...path, exampleName, field]),
        suggestion: found.suggestion,
      });
    }
  }
}
