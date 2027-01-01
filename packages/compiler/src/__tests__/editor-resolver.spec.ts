import { describe, expect, it } from 'vitest';
import { createEditorResolver } from '@promptscript/resolver';
import { Compiler } from '../compiler.js';

describe('a compiler with the options of an editor resolver', () => {
  it('should not start', () => {
    // The mark is not exported, so take it from the options which the factory makes
    const editor = createEditorResolver({ registryPath: 'registry' });
    const resolver = (editor as unknown as { options: { registryPath: string } }).options;

    expect(() => new Compiler({ resolver, formatters: [] })).toThrow('nothing may be compiled');
  });

  it('should start with the same options without the mark', () => {
    const resolver = { registryPath: 'registry', readOnly: true };

    expect(() => new Compiler({ resolver, formatters: [] })).not.toThrow();
  });
});
