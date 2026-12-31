import { describe, expect, it } from 'vitest';
import { EDITOR_CATALOGUE, ONLY_FOR_FIELD } from '@promptscript/core';
import { HOOK_FIELDS } from '../valid-hooks.js';

describe('editor catalogue hook fields', () => {
  it('offers exactly the keys which PS034 accepts', () => {
    const hooks = EDITOR_CATALOGUE.find((item) => item.name === 'hooks')!;

    // PS034 takes `onlyFor` through the check of target lists, not through the set
    expect(Object.keys(hooks.entryFields!).sort()).toEqual([...HOOK_FIELDS, ONLY_FOR_FIELD].sort());
  });
});
