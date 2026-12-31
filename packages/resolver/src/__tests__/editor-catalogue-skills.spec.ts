import { describe, expect, it } from 'vitest';
import { EDITOR_CATALOGUE } from '@promptscript/core';
import { SKILL_FIELD_NAMES } from '../skill-prs-fields.js';

describe('editor catalogue skill fields', () => {
  it('offers every field of a skill which a .prs file can change', () => {
    const skills = EDITOR_CATALOGUE.find((item) => item.name === 'skills')!;

    expect(Object.keys(skills.entryFields!)).toEqual(
      expect.arrayContaining([...SKILL_FIELD_NAMES])
    );
  });
});
