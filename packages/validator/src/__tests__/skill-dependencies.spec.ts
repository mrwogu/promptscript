import { describe, it, expect } from 'vitest';
import { skillDependencies } from '../rules/skill-dependencies.js';
import { makeAST, makeSkillsBlock, mixed, ruleRunner, textSkill } from './skill-rule-helper.js';

const runRule = ruleRunner(skillDependencies);

describe('skill-dependencies rule', () => {
  it('passes for valid requires', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'lint-check': { description: 'Lint code' },
        'full-review': {
          description: 'Full review',
          requires: ['lint-check'],
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(0);
  });

  it('errors on requires nonexistent skill', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'full-review': {
          description: 'Full review',
          requires: ['missing-skill'],
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.message).toContain('missing-skill');
    expect(msgs[0]!.message).toContain('does not exist');
  });

  it('errors on self-referencing requires', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'self-ref': {
          description: 'Self-referencing',
          requires: ['self-ref'],
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.message).toContain('self-ref');
    expect(msgs[0]!.message).toContain('itself');
  });

  it('errors on circular dependency', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'skill-a': {
          description: 'A',
          requires: ['skill-b'],
        },
        'skill-b': {
          description: 'B',
          requires: ['skill-a'],
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs.length).toBeGreaterThanOrEqual(1);
    const hasCircular = msgs.some((m) => m.message.toLowerCase().includes('circular'));
    expect(hasCircular).toBe(true);
  });

  it('passes when no requires defined (backward compat)', () => {
    const ast = makeAST([
      makeSkillsBlock({
        'simple-skill': { description: 'Simple' },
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

  it.each([
    ['a text with fields next to it', textSkill],
    ['a text with properties', mixed],
  ])('checks the requires of a skill which is %s', (_form, skill) => {
    const ast = makeAST([makeSkillsBlock({ a: skill({ requires: ['missing'] }) })]);

    const msgs = runRule(ast);

    expect(msgs.map((msg) => msg.message)).toEqual([
      'Skill "a" requires "missing" which does not exist in @skills',
    ]);
  });

  it('checks a skills block which also has a text', () => {
    const block = makeSkillsBlock({});
    block.content = mixed({ a: { requires: ['b'] }, b: { requires: ['a'] } }) as never;

    const msgs = runRule(makeAST([block]));

    expect(msgs.map((msg) => msg.message)).toEqual([
      'Circular dependency detected involving skill "a"',
      'Circular dependency detected involving skill "b"',
    ]);
  });

  it('passes for a skill which is a text without fields', () => {
    const ast = makeAST([makeSkillsBlock({ a: textSkill({}), b: 'body', c: ['x'] })]);

    expect(runRule(ast)).toHaveLength(0);
  });

  it('leaves a `!name` entry of a skill which is a text to PS028', () => {
    const ast = makeAST([
      makeSkillsBlock({ a: textSkill({ requires: ['b', '!b', '!c'] }), b: {} }),
    ]);

    expect(runRule(ast)).toHaveLength(0);
  });
});
