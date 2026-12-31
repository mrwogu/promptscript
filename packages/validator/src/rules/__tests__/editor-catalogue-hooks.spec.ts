import { describe, expect, it } from 'vitest';
import { EDITOR_CATALOGUE } from '@promptscript/core';
import { HOOK_FIELDS } from '../valid-hooks.js';

describe('editor catalogue hook fields', () => {
  it('offers exactly the keys which PS034 accepts', () => {
    const hooks = EDITOR_CATALOGUE.find((item) => item.name === 'hooks')!;

    expect(Object.keys(hooks.entryFields!).sort()).toEqual([...HOOK_FIELDS].sort());
  });
});
