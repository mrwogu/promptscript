import { describe, expect, it } from 'vitest';
import type { Value } from '@promptscript/core';
import { circularGuardRequires } from '../rules/circular-guard-requires.js';
import { skillContracts } from '../rules/skill-contracts.js';
import { skillDependencies } from '../rules/skill-dependencies.js';
import { skillParams } from '../rules/skill-params.js';
import { validAppendNegation } from '../rules/valid-append-negation.js';
import { validGuardRequires } from '../rules/valid-guard-requires.js';
import { validModelReference } from '../rules/valid-model-reference.js';
import { validSealedProperty } from '../rules/valid-sealed-property.js';
import { validSkillReferences } from '../rules/valid-skill-references.js';
import { validSkillResources } from '../rules/valid-skill-resources.js';
import type { ValidationRule } from '../types.js';
import { createObjectBlock } from './object-block-helper.js';
import { loc, makeAST, ruleRunner } from './skill-rule-helper.js';

type Write = (text: string) => Value;
type Case = [string, ValidationRule, string, (write: Write) => Record<string, unknown>];

const string: Write = (text) => text;
const textBlock: Write = (text) => ({ type: 'TextContent', value: ` ${text}\n`, loc });

const CASES: Case[] = [
  [
    'Skill "s" requires "gone" which does not exist in @skills',
    skillDependencies,
    'skills',
    (w) => ({ s: { requires: [w('gone')] } }),
  ],
  [
    'Skill "s": parameter "p" has unknown type "odd"',
    skillParams,
    'skills',
    (w) => ({ s: { params: { p: { type: w('odd') } } } }),
  ],
  [
    'Skill "s": enum input "i" has no options defined',
    skillContracts,
    'skills',
    (w) => ({ s: { inputs: { i: { type: w('enum') } } } }),
  ],
  [
    'Reference "a.exe" in skill "s" has unsupported extension ".exe"',
    validSkillReferences,
    'skills',
    (w) => ({ s: { references: [w('a.exe')] } }),
  ],
  [
    'Duplicate script basename "run.sh" in skill "s"',
    validSkillResources,
    'skills',
    (w) => ({ s: { scripts: [w('a/run.sh'), w('b/run.sh')] } }),
  ],
  [
    'Duplicate reference "a.md" in skill "s"',
    validSkillResources,
    'skills',
    (w) => ({ s: { references: [w('a.md'), w('a.md')] } }),
  ],
  [
    'Guard "g" requires "gone" which does not exist in @guards.',
    validGuardRequires,
    'guards',
    (w) => ({ g: { requires: [w('gone')] } }),
  ],
  [
    "Negation prefix '!' is only effective in @extend blocks",
    validAppendNegation,
    'skills',
    (w) => ({ s: { references: [w('!a.md')] } }),
  ],
  [
    "Sealed property 'references' in skill 's' is not a replace-strategy property",
    validSealedProperty,
    'skills',
    (w) => ({ s: { sealed: [w('references')] } }),
  ],
  [
    "Sealed property 'references' in skill 's' is not a replace-strategy property",
    validSealedProperty,
    'skills',
    (w) => ({ s: { sealed: w('references') } }),
  ],
  [
    'Agent "a": model "claude-3-5-sonnet"',
    validModelReference,
    'agents',
    (w) => ({ a: { model: w('claude-3-5-sonnet') } }),
  ],
  [
    'Circular dependency detected in guard requires chain involving "a".',
    circularGuardRequires,
    'guards',
    (w) => ({ a: { requires: [w('b')] }, b: { requires: [w('a')] } }),
  ],
];

describe('a text block which a rule reads as a string', () => {
  it.each(CASES)('should give the finding of the string: %s', (text, rule, block, source) => {
    const run = (write: Write): string[] =>
      ruleRunner(rule)(makeAST([createObjectBlock(block, source(write))])).map(
        ({ message }) => message
      );
    const expected = run(string);
    expect(expected.join('\n')).toContain(text);

    expect(run(textBlock)).toEqual(expected);
  });
});
