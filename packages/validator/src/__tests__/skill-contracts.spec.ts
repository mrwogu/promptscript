import { describe, it, expect } from 'vitest';
import { skillContracts } from '../rules/skill-contracts.js';
import {
  describeTextWithFields,
  makeAST,
  makeSkillsBlock,
  ruleRunner,
  loc,
} from './skill-rule-helper.js';

const runRule = ruleRunner(skillContracts);

describe('skill-contracts rule', () => {
  it('passes for valid contract', () => {
    const ast = makeAST([
      makeSkillsBlock({
        scan: {
          description: 'Scan',
          inputs: {
            files: { description: 'Files', type: 'string' },
          },
          outputs: {
            report: { description: 'Report', type: 'string' },
          },
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(0);
  });

  it('warns on params/inputs name collision', () => {
    const ast = makeAST([
      makeSkillsBlock({
        scan: {
          description: 'Scan',
          params: {
            files: { type: 'string' },
          },
          inputs: {
            files: { description: 'Files', type: 'string' },
          },
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.message).toContain('files');
    expect(msgs[0]!.message).toContain('both params and inputs');
  });

  it.each([
    [
      'input with invalid type',
      'inputs',
      { description: 'Files', type: 'foobar' },
      ['unknown type', 'foobar'],
    ],
    [
      'output with invalid type',
      'outputs',
      { description: 'Result', type: 'badtype' },
      ['unknown type'],
    ],
    [
      'enum input without options',
      'inputs',
      { description: 'Level', type: 'enum' },
      ['no options'],
    ],
  ])('warns on %s', (_case, map, definition, parts) => {
    const ast = makeAST([
      makeSkillsBlock({
        scan: {
          description: 'Scan',
          [map]: { n: definition },
        },
      }),
    ]);
    const msgs = runRule(ast);
    expect(msgs).toHaveLength(1);
    for (const part of parts) expect(msgs[0]!.message).toContain(part);
  });

  it('passes when no contract defined (backward compat)', () => {
    const ast = makeAST([
      makeSkillsBlock({
        simple: { description: 'Simple' },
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
});

describeTextWithFields(skillContracts, [
  ['inputs', 'input'],
  ['outputs', 'output'],
]);

describe('skill-contracts rule with params in a text which also has fields', () => {
  it('should report a name which is also an input', () => {
    const msgs = runRule(
      makeAST([
        makeSkillsBlock({
          y: {
            params: { type: 'MixedContent', properties: { n: { type: 'string' } }, loc },
            inputs: { n: { type: 'string' } },
          },
        }),
      ])
    );

    expect(msgs.map((msg) => msg.message)).toEqual([
      'Skill "y": "n" defined in both params and inputs',
    ]);
  });
});

describe('skill-contracts rule with a skill without fields', () => {
  it('should report nothing', () => {
    expect(runRule(makeAST([makeSkillsBlock({ y: 'text', z: null })]))).toEqual([]);
  });
});

describe('skill-contracts rule with the options of an enum', () => {
  const messages = (
    field: Record<string, string | number | boolean | string[] | undefined>
  ): string[] =>
    runRule(makeAST([makeSkillsBlock({ y: { inputs: { mode: field } } })])).map(
      (msg) => msg.message
    );

  it.each([false, 0, '', 'fast'])('reports options: %j as not a list', (options) => {
    expect(messages({ type: 'enum', options })).toEqual([
      'Skill "y": options of input "mode" must be a list',
    ]);
  });

  it.each([{ type: 'enum' }, { type: 'enum', options: [] }])(
    'reports an enum without options',
    (field) => {
      expect(messages(field)).toEqual(['Skill "y": enum input "mode" has no options defined']);
    }
  );

  it('accepts a list with options', () => {
    expect(messages({ type: 'enum', options: ['a'] })).toEqual([]);
  });
});
