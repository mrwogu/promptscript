import { describe, expect, it } from 'vitest';
import { blockBodyToContent, type Value } from '@promptscript/core';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const TEXT = '"""body"""';
const FIELDS = '{ description: "MID" requires: ["b"] }';

async function resolveSkill(
  syntax: string,
  statement: string,
  imported: string,
  own: string
): Promise<Value | undefined> {
  const file = (id: string, body: string): string =>
    `@meta { id: "${id}" syntax: "${syntax}" }\n${body}\n`;
  const fs = new VirtualFileSystem({
    'a.prs': file('a', `@skills { a: ${imported} }`),
    'project.prs': file('p', `${statement}\n@skills { a: ${own} }`),
  });
  const { canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');
  if (errors.length > 0) throw errors[0];
  const body = canonicalAst?.blocks.find((block) => block.name === 'skills')?.body;
  const content = body && blockBodyToContent(body);
  return content?.type === 'ObjectContent' ? content.properties['a'] : undefined;
}

describe.each(['1.5.0', '1.6.0'])('BrowserResolver: an imported text skill (%s)', (syntax) => {
  it.each(['@inherit ./a', '@use ./a', '@use ./a as x'])(
    'should replace a text with an object and an object with a text, like the CLI, with %s',
    async (statement) => {
      const fields = await resolveSkill(syntax, statement, TEXT, FIELDS);
      const text = await resolveSkill(syntax, statement, FIELDS, TEXT);

      expect(fields).toEqual({
        description: 'MID',
        requires: ['b'],
        // The record of the file which defines the skill, as in the CLI
        __baseSource: 'project.prs',
      });
      expect(text).toMatchObject({ type: 'TextContent', value: 'body' });
      expect(text).not.toHaveProperty('description');
    }
  );
});
