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

  const PHASE = '@skills { phase: { description: "p" content: "p" } }\n';
  const COMPOSED = '@skills {\n  t: { description: "t" content: "t" }\n  @use ./phase\n}\n';
  const OWN = '@skills {\n  s: { description: "d" content: "c" sealed: true }\n  @use ./phase\n}\n';
  it.each<[string, string, string, string[]]>([
    ['1.2.0', BASE, `@inherit ./base\n${COMPOSED}`, [CONTENT]],
    ['1.2.0', BASE, `@use ./base\n${COMPOSED}`, [CONTENT]],
    ['1.7.0', BASE, `@inherit ./base\n${COMPOSED}`, [CONTENT]],
    ['1.7.0', BASE, '@use ./base\n@extend skills {\n  @use ./phase\n}\n', [CONTENT]],
    [
      '1.7.0',
      BASE,
      `@use ./base\n@override skills {\n${BASE.slice(9, -2)}\n  @use ./phase\n}\n`,
      [CONTENT],
    ],
    ['1.7.0', BASE, `${COMPOSED}@inherit ./base\n`, []],
    ['1.2.0', OWN, '@inherit ./base\n', []],
    ['1.7.0', OWN, '@inherit ./base\n', []],
  ])('should check an inline @use: %s, base %s, %s', async (syntax, base, body, expected) => {
    const meta = `@meta { id: "t" syntax: "${syntax}" }\n`;
    const files = { 'phase.prs': PHASE, 'base.prs': base, 'project.prs': body };
    const fs = new VirtualFileSystem(
      Object.fromEntries(Object.entries(files).map(([name, text]) => [name, meta + text]))
    );

    const { errors } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors.map(({ message }) => message)).toEqual(expected);
  });
});
