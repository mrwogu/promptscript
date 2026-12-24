import { describe, expect, it } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const BASE = '@skills { s: { description: "d" content: "c" sealed: ["content"] } }\n';
const NEW = '@skills { s: { content: "n" } }\n';
const CONTENT = 'Cannot change sealed property \'content\' on skill "s"';
const SEALED = 'Cannot change protected property \'sealed\' on skill "s"';

describe('sealed when a skill is merged by name in the browser', () => {
  it.each<[string, string, string[]]>([
    ['1.2.0', `@inherit ./base\n${NEW}`, [CONTENT]],
    ['1.7.0', `@inherit ./base\n${NEW}`, [CONTENT]],
    ['1.7.0', `@use ./base\n${NEW}`, [CONTENT]],
    ['1.7.0', '@use ./base\n@skills { s: { sealed: false } }\n', [SEALED]],
    ['1.7.0', '@use ./base\n@skills { s: { content: "c" description: "n" } }\n', []],
    ['1.7.0', `${NEW}@inherit ./base\n`, []],
  ])('should check syntax %s with %s', async (syntax, body, expected) => {
    const meta = `@meta { id: "t" syntax: "${syntax}" }\n`;
    const fs = new VirtualFileSystem({ 'base.prs': meta + BASE, 'project.prs': meta + body });

    const { ast, errors } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors.map(({ message }) => message)).toEqual(expected);
    if (expected.length > 0) return;
    expect(ast?.blocks.find(({ name }) => name === 'skills')?.content).toMatchObject({
      properties: { s: { content: 'c', sealed: ['content'] } },
    });
  });
});
