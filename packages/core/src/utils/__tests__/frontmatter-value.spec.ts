import { describe, expect, it } from 'vitest';
import type { Value } from '../../types/index.js';
import { frontmatterField } from '../frontmatter-value.js';

const loc = { file: 'a.prs', line: 1, column: 1 };
const text = (value: string): Value => ({ type: 'TextContent', value, loc });

describe('frontmatterField', () => {
  it('turns parser nodes at any depth into plain data', () => {
    const field = frontmatterField({
      description: { type: 'TemplateExpression', name: 'text', loc },
      type: { type: 'TypeExpression', kind: 'range', constraints: { min: 1, max: 5 }, loc },
      default: { list: [text('a')], literal: { type: 'TextContent', value: 'x' } },
    });

    expect(field).toEqual({
      description: '{{text}}',
      type: 'number',
      default: { list: ['a'], literal: { type: 'TextContent', value: 'x' } },
    });
  });

  it('takes the options of an enum type when the field sets none', () => {
    const type: Value = {
      type: 'TypeExpression',
      kind: 'enum',
      constraints: { options: ['a', 'b'] },
      loc,
    };

    expect(frontmatterField({ type })).toEqual({ type: 'enum', options: ['a', 'b'] });
    expect(frontmatterField({ type, options: ['c'] })).toEqual({ type: 'enum', options: ['c'] });
  });
});
