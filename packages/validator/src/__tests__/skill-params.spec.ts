import { describe, it, expect } from 'vitest';
import { skillParams } from '../rules/skill-params.js';
import {
  describeTextWithFields,
  makeAST,
  makeSkillsBlock,
  ruleRunner,
} from './skill-rule-helper.js';

const runRule = ruleRunner(skillParams);

describe('skill-params rule', () => {
  it('passes for skills without params', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'code-review': { description: 'Review code' },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(0);
  });

  it('passes for valid param definitions', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'code-review': {
          description: 'Review code',
          params: {
            language: { type: 'string', default: 'typescript' },
            strict: { type: 'boolean', default: true },
          },
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(0);
  });

  it('warns on unknown param type', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'code-review': {
          description: 'Review code',
          params: {
            language: { type: 'foobar' },
          },
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.message).toContain('unknown type');
    expect(msgs[0]!.message).toContain('foobar');
  });

  it('warns on enum without options', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'code-review': {
          description: 'Review code',
          params: {
            mode: { type: 'enum' },
          },
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.message).toContain('no options');
  });

  it('passes for enum with options', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'code-review': {
          description: 'Review code',
          params: {
            mode: { type: 'enum', options: ['fast', 'thorough'] },
          },
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(0);
  });

  it('passes when no skills block exists', () => {
    const ast = makeAST([]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(0);
  });

  it('passes for skills with simple string values', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'code-review': 'Review code',
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(0);
  });
});

describeTextWithFields(skillParams, [['params', 'parameter']]);

describe('skill-params rule with options which are not a list', () => {
  it.each([false, 0, '', 'fast'])('reports options: %j as not a list', (options) => {
    const msgs = runRule(
      makeAST([makeSkillsBlock({ y: { params: { mode: { type: 'enum', options } } } })])
    );

    expect(msgs.map((msg) => msg.message)).toEqual([
      'Skill "y": options of parameter "mode" must be a list',
    ]);
  });
});
