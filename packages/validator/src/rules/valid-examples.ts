import type { ValidationRule, RuleContext } from '../types.js';
import type { Block, SourceLocation, Value, ValueNode } from '@promptscript/core';
import { walkBlocks, getBlockName } from '../walker.js';
import { isAstNode } from './guard-utils.js';

const REQUIRED_FIELDS = ['input', 'output'] as const;

/**
 * PS023: Valid examples validation.
 *
 * Validates that every example entry has the required `input` and `output`
 * fields, and that both are text. Checks both:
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

      if (block.type === 'Block' && block.content.type === 'ObjectContent') {
        validateExamplesObject(block.content.properties, block, [], ctx.report);
      }
    });

    // (b) examples nested inside @skills entries
    const skillsBlock = ctx.ast.blocks.find((b) => b.name === 'skills');
    if (!skillsBlock || skillsBlock.content.type !== 'ObjectContent') return;

    for (const [skillName, skillValue] of Object.entries(skillsBlock.content.properties)) {
      if (!isRecord(skillValue)) continue;

      const examples = skillValue['examples'];
      if (!isRecord(examples)) continue;

      validateExamplesObject(examples, skillsBlock, [skillName, 'examples'], ctx.report);
    }
  },
};

/** Whether the value is an object written by the user, not an AST node. */
function isRecord(value: Value | undefined): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !isAstNode(value);
}

/** Name of a value that no target can print as text, undefined for all others. */
function nonTextKind(value: Value | undefined): string | undefined {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'a list';
  return isRecord(value) ? 'an object' : undefined;
}

/** Location of a value inside a block, or of the block when it is not known. */
function locationOf(block: Block, path: readonly string[]): SourceLocation {
  const [first, ...rest] = path;
  // The last field of a name wins, as in the value itself
  const entry = block.canonicalBody?.entries
    .filter((item) => item.type === 'FieldEntry' && item.name === first)
    .at(-1);
  let node: ValueNode | undefined = entry?.type === 'FieldEntry' ? entry.value : undefined;
  for (const name of rest) {
    const fields = node?.type === 'ObjectValueNode' ? node.fields : [];
    node = fields.filter((field) => field.name === name).at(-1)?.value;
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
    if (!isRecord(example)) continue;

    const prefix =
      skillName === undefined
        ? `Example "${exampleName}"`
        : `Skill "${skillName}", example "${exampleName}"`;

    for (const field of REQUIRED_FIELDS) {
      if (!(field in example)) {
        report({
          message: `${prefix} is missing required "${field}" field.`,
          location: block.loc,
          suggestion: `Add an "${field}" field to the example entry.`,
        });
        continue;
      }

      const kind = nonTextKind(example[field]);
      if (kind === undefined) continue;
      report({
        message: `${prefix} has ${kind} as "${field}", but it must be text.`,
        location: locationOf(block, [...path, exampleName, field]),
        suggestion: `Write "${field}" as a string, or as a text block in triple quotes when it has more than one line.`,
      });
    }
  }
}
