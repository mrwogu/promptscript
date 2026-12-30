import { describe, expect, it } from 'vitest';
import { LOCKFILE_VERSION, type Block } from '@promptscript/core';
import { evaluatePolicies } from '../policy/index.js';
import { circularGuardRequires } from '../rules/circular-guard-requires.js';
import { requiredGuards } from '../rules/required-guards.js';
import { validGuardRequires } from '../rules/valid-guard-requires.js';
import { referenceIntegrity } from '../rules/reference-integrity.js';
import { safeReferenceContent } from '../rules/safe-reference-content.js';
import { skillWithoutContent } from '../rules/skill-without-content.js';
import { validAgentConfig } from '../rules/valid-agent-config.js';
import { validAppendNegation } from '../rules/valid-append-negation.js';
import { validBlockShape } from '../rules/valid-block-shape.js';
import { validExamples } from '../rules/valid-examples.js';
import { validSealedProperty } from '../rules/valid-sealed-property.js';
import { validSkillComposition } from '../rules/valid-skill-composition.js';
import { validSkillReferences } from '../rules/valid-skill-references.js';
import { validSkillResources } from '../rules/valid-skill-resources.js';
import { walkText } from '../walker.js';
import type { ValidationRule, ValidatorConfig } from '../types.js';
import {
  loc,
  makeAST,
  makeSkillsBlock,
  mixed,
  ruleRunner,
  textSkill,
} from './skill-rule-helper.js';

function block(name: string, entries: Record<string, unknown>, withText = false): Block {
  const content = withText ? mixed(entries) : { type: 'ObjectContent', properties: entries, loc };
  return { type: 'Block', name, content: content as unknown as Block['content'], loc };
}

const config: ValidatorConfig = {
  lockfile: { version: LOCKFILE_VERSION, dependencies: {}, references: {} },
  registryReferences: new Set(['ref.md']),
};

const cases: ReadonlyArray<readonly [ValidationRule, string, Record<string, unknown>]> = [
  [validAppendNegation, 'skills', { a: { requires: ['!b'] } }],
  [validSealedProperty, 'skills', { a: { sealed: ['bogus'] } }],
  [validSkillReferences, 'skills', { a: { references: ['a.exe'] } }],
  [validSkillResources, 'skills', { a: { scripts: ['../x'] } }],
  [
    safeReferenceContent,
    'skills',
    { a: { resources: [{ relativePath: 'references/x.md', content: '@meta {}' }] } },
  ],
  [validExamples, 'skills', { a: { examples: 'x' } }],
  [skillWithoutContent, 'skills', { a: { description: 'D' } }],
  [validSkillComposition, 'skills', { a: { __composedFrom: [{ name: 'a' }] } }],
  [referenceIntegrity, 'skills', { a: { references: ['ref.md'] } }],
  [validAgentConfig, 'agents', { a: { modelReasoningEffort: 'x' } }],
  [validGuardRequires, 'guards', { a: { requires: ['zz'] } }],
  [circularGuardRequires, 'guards', { a: { requires: ['b'] }, b: { requires: ['a'] } }],
];

describe('entries of a block which also has a text', () => {
  it.each(cases.map((row) => [row[0].id, ...row] as const))(
    '%s checks them',
    (_id, rule, name, entries) => {
      const run = ruleRunner(rule, config);
      const expected = run(makeAST([block(name, entries)])).map((msg) => msg.message);

      const found = run(makeAST([block(name, entries, true)])).map((msg) => msg.message);

      expect(expected).not.toHaveLength(0);
      expect(found).toEqual(expected);
    }
  );

  it.each(['shortcuts', 'commands'])('are checked for their names in @%s', (name) => {
    const msgs = ruleRunner(validBlockShape)(makeAST([block(name, { 'a..b': 'x' }, true)]));

    expect(msgs.map((msg) => msg.message)).toEqual([
      `@${name} uses unsupported mixed content; expected object.`,
      `@${name} entry "a..b" cannot be used as a safe command file name.`,
    ]);
  });

  it('are not checked as commands in another block', () => {
    const msgs = ruleRunner(validBlockShape)(makeAST([block('agents', { 'a..b': 'x' }, true)]));

    expect(msgs.map((msg) => msg.message)).toEqual([
      '@agents uses unsupported mixed content; expected object.',
    ]);
  });

  it('count as required guards', () => {
    const run = ruleRunner(requiredGuards, { requiredGuards: ['a'] });

    expect(run(makeAST([block('guards', { a: {} }, true)]))).toHaveLength(0);
  });

  it('are walked without what the resolver wrote on a skill', () => {
    const skill = { description: 'D', __layerTrace: [{ source: '/path/of/a.prs' }] };
    const texts: string[] = [];

    walkText(makeAST([block('skills', { a: skill }, true)]), (text) => texts.push(text));

    expect(texts).toContain('D');
    expect(texts).not.toContain('/path/of/a.prs');
  });

  it('are walked as written in a skills block which is a text', () => {
    const skills = block('skills', {});
    skills.content = { type: 'TextContent', value: 'T', loc };
    const texts: string[] = [];

    walkText(makeAST([skills]), (text) => texts.push(text));

    expect(texts).toContain('T');
  });

  it('are none in a block which is a text', () => {
    const skills = block('skills', {});
    skills.content = { type: 'TextContent', value: 'T', loc };

    const msgs = ruleRunner(referenceIntegrity, config)(makeAST([skills]));

    expect(msgs).toHaveLength(0);
  });

  it('are checked by the policies', () => {
    const overridden = { property: 'content', source: '@project/a.prs', strategy: 'replace' };
    const skill = { __layerTrace: [{ ...overridden, action: 'override' }] };
    const policy = {
      name: 'protect',
      kind: 'property-protection' as const,
      severity: 'error' as const,
      properties: ['content'],
    };

    const violations = evaluatePolicies([policy], makeAST([block('skills', { a: skill }, true)]));

    expect(violations).toHaveLength(1);
  });

  it('keep their report of an inline @use outside @skills', () => {
    const agents = block('agents', {}, true);
    agents.content = {
      ...agents.content,
      inlineUses: [{ type: 'InlineUseDeclaration', loc }],
    } as unknown as Block['content'];

    const msgs = ruleRunner(validSkillComposition)(makeAST([agents]));

    expect(msgs).toHaveLength(1);
  });
});

describe('fields next to a text', () => {
  it('are checked in the examples of a skill', () => {
    const ast = makeAST([makeSkillsBlock({ a: textSkill({ examples: 'x' }) })]);

    const msgs = ruleRunner(validExamples)(ast);

    expect(msgs.map((msg) => msg.message)).toEqual([
      'Skill "a" has text as "examples", but it must be an object with named examples.',
    ]);
  });

  it('are checked in a shortcut', () => {
    const ast = makeAST([block('shortcuts', { '/t': textSkill({ description: ['x'] }) })]);

    const msgs = ruleRunner(validBlockShape)(ast);

    expect(msgs.map((msg) => msg.message)).toEqual([
      expect.stringContaining('uses a multiline scalar'),
      '@shortcuts entry "/t" has unsupported array description field.',
    ]);
  });
});
