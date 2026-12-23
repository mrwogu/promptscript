import { describe, expect, it } from 'vitest';
import { INHERITANCE_MERGE_POLICY, mergeBlockContent } from '../block-merge.js';
import type { BlockContent, SourceLocation, Value } from '../types/index.js';

const at = (file: string, line = 1): SourceLocation => ({ file, line, column: 1 });

const object = (file: string, a: Value): BlockContent => ({
  type: 'ObjectContent',
  properties: { a },
  loc: at(file),
});

const textNode: Value = {
  type: 'TextContent',
  value: 't',
  loc: at('base.prs'),
  k: 'x',
} as unknown as Value;

describe('block merge into a text which also has fields', () => {
  it('should not merge a field named loc or type into the node', () => {
    const merged = mergeBlockContent(
      object('base.prs', textNode),
      object('project.prs', { loc: { city: 'c' }, type: 'other' }),
      INHERITANCE_MERGE_POLICY
    );

    expect(merged).toMatchObject({
      properties: { a: { type: 'TextContent', loc: at('base.prs') } },
    });
    expect(JSON.stringify(merged)).not.toContain('city');
  });

  it('should move the node to the block which writes a new value', () => {
    const merged = mergeBlockContent(
      object('base.prs', textNode),
      object('project.prs', { value: 'new' }),
      INHERITANCE_MERGE_POLICY
    );

    expect(merged).toMatchObject({
      properties: { a: { value: 'new', loc: at('project.prs'), k: 'x' } },
    });
  });
});
