import { describe, expect, it } from 'vitest';
import { blockContentToBody } from '../canonical-ast.js';
import { interpolateAST, REPLACED_TEXT_KEY, type TemplateContext } from '../template.js';
import { SEALED_BY_KEY } from '../skill-seals.js';
import type { ObjectContent, Program, Value } from '../types/index.js';

const loc = { file: 'test.prs', line: 1, column: 1 };
const ctx: TemplateContext = { params: new Map([['name', 'World']]), sourceFile: 'test.prs' };

/** The properties of one block after its params are filled, from the content and from the body. */
function filled(block: string, properties: Record<string, Value>): Record<string, unknown>[] {
  const content: ObjectContent = { type: 'ObjectContent', properties, loc };
  const ast: Program = {
    type: 'Program',
    uses: [],
    blocks: [
      { type: 'Block', name: block, content, canonicalBody: blockContentToBody(content), loc },
    ],
    extends: [],
    loc,
  };
  const [result] = interpolateAST(ast, ctx).blocks;
  return [(result!.content as ObjectContent).properties, result!.canonicalBody!] as never;
}

describe('the metadata of a skill in a template', () => {
  it('should keep the path of a file which seals and fill what it seals', () => {
    const seals = [{ file: '/p/{{other}}/base.prs', sealed: ['{{name}}'] }];

    const [properties, body] = filled('skills', {
      s: { content: '{{name}}', [SEALED_BY_KEY]: seals as unknown as Value },
    });

    expect(properties).toMatchObject({
      s: { [SEALED_BY_KEY]: [{ file: '/p/{{other}}/base.prs', sealed: ['World'] }] },
    });
    expect(JSON.stringify(body)).toContain('/p/{{other}}/base.prs');
  });

  it.each([
    ['context', { settings: { [REPLACED_TEXT_KEY]: { count: 1, text: '{{name}}' } } }],
    ['skills', { s: { metadata: { [REPLACED_TEXT_KEY]: { count: 1, text: '{{name}}' } } } }],
  ])('should fill the same keys of the author as any value in @%s', (block, properties) => {
    const [result] = filled(block, properties);

    expect(JSON.stringify(result)).toContain('{"count":1,"text":"World"}');
  });

  it('should leave what is no text in the replaced texts', () => {
    const [properties] = filled('skills', {
      s: { [REPLACED_TEXT_KEY]: { before: ['{{name}}', 1], after: 2 } },
    });

    expect(properties).toMatchObject({
      s: { [REPLACED_TEXT_KEY]: { before: ['World', 1], after: 2 } },
    });
  });

  it('should keep a skill which is only a text', () => {
    const [properties] = filled('skills', { s: '{{name}}' });

    expect(properties).toEqual({ s: 'World' });
  });
});
