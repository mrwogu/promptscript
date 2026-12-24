import { describe, expect, it } from 'vitest';
import type { Block, Program, SourceLocation, Value } from '@promptscript/core';
import type { RuleContext, ValidationMessage, ValidationRule, ValidatorConfig } from '../types.js';

export const loc: SourceLocation = { file: 'test.prs', line: 1, column: 1, offset: 0 };

export function makeSkillsBlock(properties: Record<string, unknown>): Block {
  return {
    type: 'Block',
    name: 'skills',
    content: {
      type: 'ObjectContent',
      properties: properties as Record<string, Value>,
      loc,
    },
    loc,
  };
}

export function makeAST(blocks: Block[]): Program {
  return {
    type: 'Program',
    uses: [],
    blocks,
    extends: [],
    loc,
  };
}

/** Runs one rule over a program and returns what it reported. */
export function ruleRunner(rule: ValidationRule): (ast: Program) => ValidationMessage[] {
  return (ast) => {
    const messages: ValidationMessage[] = [];
    const config: ValidatorConfig = {};
    const ctx: RuleContext = {
      ast,
      config,
      report: (msg) => {
        messages.push({
          ...msg,
          ruleId: rule.id,
          ruleName: rule.name,
          severity: rule.defaultSeverity,
        });
      },
    };
    rule.validate(ctx);
    return messages;
  };
}

export function mixed(properties: Record<string, unknown>): Record<string, unknown> {
  return {
    type: 'MixedContent',
    text: { type: 'TextContent', value: 'T', loc },
    properties,
    loc,
  };
}

/** A skill which is a text and has fields next to its text, as a merge of the two leaves it. */
export function textSkill(fields: Record<string, unknown>): Record<string, unknown> {
  return { type: 'TextContent', value: 'T', loc, ...fields };
}

/**
 * The tests of a rule for the types of definitions, for values which are a text with fields.
 *
 * @param maps - Each map of definitions with the word for one of its entries
 */
export function describeTextWithFields(
  rule: ValidationRule,
  maps: ReadonlyArray<readonly [string, string]>
): void {
  const runRule = ruleRunner(rule);
  const bogus = { type: 'bogus' };
  const first = maps[0]![0];

  describe(`${rule.name} rule with a text which also has fields`, () => {
    it.each(maps)('should check the fields of %s', (map, kind) => {
      const msgs = runRule(
        makeAST([
          makeSkillsBlock({
            definition: { [map]: { n: mixed(bogus) } },
            map: { [map]: mixed({ n: bogus }) },
            skill: mixed({ [map]: { n: bogus } }),
          }),
        ])
      );

      expect(msgs.map((msg) => msg.message)).toEqual(
        ['definition', 'map', 'skill'].map(
          (skill) => `Skill "${skill}": ${kind} "n" has unknown type "bogus"`
        )
      );
    });

    it('should check the fields of a skill which is a text with fields next to it', () => {
      const msgs = runRule(makeAST([makeSkillsBlock({ y: textSkill({ [first]: { n: bogus } }) })]));

      expect(msgs.map((msg) => msg.message)).toEqual([
        `Skill "y": ${maps[0]![1]} "n" has unknown type "bogus"`,
      ]);
    });

    it('should check a block which is such a value', () => {
      const block = makeSkillsBlock({});
      block.content = mixed({
        y: { [first]: { n: mixed(bogus) } },
      }) as unknown as Block['content'];

      expect(runRule(makeAST([block]))).toHaveLength(1);
    });

    it('should pass for a known type and for a text without fields of its own', () => {
      const msgs = runRule(
        makeAST([
          makeSkillsBlock({
            y: {
              [first]: {
                known: mixed({ type: 'string' }),
                none: mixed({}),
                text: { type: 'TextContent', value: 'T', loc },
              },
            },
          }),
        ])
      );

      expect(msgs).toHaveLength(0);
    });
  });
}
