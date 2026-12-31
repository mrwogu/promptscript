import { allRules } from '@promptscript/validator';
import { describe, expect, it } from 'vitest';
import { RULE_READINGS } from './rules.js';

describe('RULE_READINGS', () => {
  it('says for every rule of the validator how the editor runs it', () => {
    const listed = Object.entries(RULE_READINGS).map(([id, { name }]) => `${id} ${name}`);

    const known = allRules.map((rule) => `${rule.id} ${rule.name}`);
    const byText = (left: string, right: string): number => left.localeCompare(right);
    listed.sort(byText);
    known.sort(byText);

    expect(listed).toEqual(known);
  });
});
