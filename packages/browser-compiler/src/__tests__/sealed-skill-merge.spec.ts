import { describe, expect, it } from 'vitest';
import { blockBodyToContent } from '@promptscript/core';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const BASE = '@skills { s: { description: "d" content: "c" sealed: ["content"] } }\n';
const NEW = '@skills { s: { content: "n" } }\n';
const CONTENT = 'Cannot change sealed property \'content\' on skill "s"';
const TOOLS = "Cannot change sealed property 'allowedTools'";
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

    const { canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors.map(({ message }) => message)).toEqual(expected);
    if (expected.length > 0) return;
    const block = canonicalAst!.blocks.find(({ name }) => name === 'skills')!;
    expect(blockBodyToContent(block.body)).toMatchObject({
      properties: { s: { content: 'c', sealed: ['content'] } },
    });
  });

  const INHERIT = '@inherit ./other\n';
  const SKILL = '@skills { s: { sealed: "description" } }\n';
  it.each<[string, string, string[]]>([
    ['@co/base', INHERIT, [CONTENT]],
    [
      '@co/base',
      `@override skills.s { { description: "d" content: "c" sealed: "content" } }\n${INHERIT}`,
      [CONTENT],
    ],
    ['./base', INHERIT, []],
    ['./base', SKILL, []],
  ])('should check %s with one sealed name and %s', async (path, change, expected) => {
    const meta = '@meta { id: "t" syntax: "1.7.0" }\n';
    const base = meta + BASE.replace('sealed: ["content"]', 'sealed: "content"');
    const fs = new VirtualFileSystem({
      'base.prs': base,
      '@co/base.prs': base,
      'other.prs': meta + '@skills { s: { description: "d" content: "n" } }\n',
      'project.prs': `${meta}@use ${path}\n${change}`,
    });

    const { errors } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors.map(({ message }) => message)).toEqual(expected);
  });

  const PHASE = '@skills { phase: { description: "p" content: "p" } }\n';
  const COMPOSED = '@skills {\n  t: { description: "t" content: "t" }\n  @use ./phase\n}\n';
  const SAME = '@skills {\n  s: { description: "d" }\n  @use ./phase\n}\n';
  const OWN = '@skills {\n  s: { description: "d" content: "c" sealed: true }\n  @use ./phase\n}\n';
  it.each<[string, string, string, string[]]>([
    ['1.2.0', BASE, `@inherit ./base\n${SAME}`, [CONTENT]],
    ['1.7.0', BASE, `@inherit ./base\n${SAME}`, [CONTENT]],
    ['1.2.0', BASE, `@inherit ./base\n${COMPOSED}`, []],
    ['1.2.0', BASE, `@use ./base\n${COMPOSED}`, []],
    ['1.7.0', BASE, `@inherit ./base\n${COMPOSED}`, []],
    ['1.2.0', BASE, '@use ./base\n@extend skills {\n  @use ./phase\n}\n', [CONTENT]],
    ['1.7.0', BASE, '@use ./base\n@extend skills {\n  @use ./phase\n}\n', [CONTENT]],
    ['1.2.0', BASE, '@use ./base\n@extend skills.s {\n  @use ./phase\n}\n', [CONTENT]],
    ['1.7.0', BASE, '@use ./base\n@extend skills.s {\n  @use ./phase\n}\n', [CONTENT]],
    [
      '1.7.0',
      BASE,
      `@use ./base\n@override skills {\n${BASE.slice(9, -2)}\n  @use ./phase\n}\n`,
      [CONTENT],
    ],
    ['1.7.0', BASE, `${COMPOSED}@inherit ./base\n`, []],
    ['1.7.0', BASE, `${SAME}@inherit ./base\n`, []],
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

  it.each<[string, string[]]>([
    ['@skills { s: { content: """c""" allowedTools: ["A", "A"] } }\n', []],
    ['@skills { s: { content: "c" allowedTools: ["B"] } }\n', [`${TOOLS} on skill "s"`]],
  ])('should compare values without their notation: %s', async (local, expected) => {
    const meta = '@meta { id: "t" syntax: "1.7.0" }\n';
    const base =
      '@skills { s: { description: "d" content: "c" allowedTools: ["A", "A"] sealed: true } }\n';
    const fs = new VirtualFileSystem({
      'base.prs': meta + base,
      'project.prs': `${meta}@use ./base\n${local}`,
    });

    const { errors } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors.map(({ message }) => message)).toEqual(expected);
  });

  it.each([
    ['1.2.0', NEW],
    ['1.7.0', NEW],
    ['1.2.0', '@extend skills.s { content: "n" }\n'],
    ['1.7.0', '@extend skills.s.content { """n""" }\n'],
    ['1.7.0', '@override skills.s.content { "n" }\n'],
  ])('should report a change while sealed has no value: %s %s', async (syntax, change) => {
    const params = (name: string): string =>
      `@meta { id: "t" syntax: "${syntax}" params: { ${name}: string } }\n`;
    const fs = new VirtualFileSystem({
      'base.prs': params('p') + BASE.replace('sealed: ["content"]', 'sealed: ["{{p}}"]'),
      'mid.prs': `${params('q')}@inherit ./base(p: "{{q}}")\n${change}`,
      'project.prs': `@meta { id: "t" syntax: "${syntax}" }\n@inherit ./mid(q: "content")\n`,
    });

    const { errors } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors.map(({ message }) => message)).toEqual([
      expect.stringContaining("the name '{{q}}' in 'sealed' has no value yet"),
    ]);
  });

  const PHASES = '@skills {\n  s: { description: "d" }\n  @use ./phase\n}\n';
  it.each<[string, string, string, string[]]>([
    ['./base', PHASES.replace('"d"', '"d" content: "n" sealed: ["content"]'), '', []],
    ['./base', PHASES, 'sealed: ["content"]', []],
    ['@co/base', PHASES, 'sealed: ["content"]', [CONTENT]],
    ['./node_modules/base/base', PHASES, 'sealed: ["content"]', [CONTENT]],
  ])('should check phases above %s: %j, %s', async (parent, block, sealed, expected) => {
    const meta = '@meta { id: "t" syntax: "1.7.0" }\n';
    const fs = new VirtualFileSystem({
      'phase.prs': `${meta}@skills { p: { description: "p" content: "PHASE" } }\n`,
      [`${parent.replace('./', '')}.prs`]: `${meta}@skills { s: { content: "c" ${sealed} } }\n`,
      'project.prs': `${meta}${block}@inherit ${parent}\n`,
    });

    const { errors } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors.map(({ message }) => message)).toEqual(expected);
  });

  it.each(['1.4.0', '1.7.0'])(
    'should refuse a tool of a phase above the @inherit which an own parent seals: %s',
    async (syntax) => {
      const meta = `@meta { id: "t" syntax: "${syntax}" }\n`;
      const fs = new VirtualFileSystem({
        'phase.prs': `${meta}@skills { p: { description: "p" content: "PHASE" allowedTools: ["B"] } }\n`,
        'base.prs': `${meta}@skills { s: { content: "c" allowedTools: ["A"] sealed: ["allowedTools"] } }\n`,
        'project.prs': `${meta}@skills {\n  s: { description: "d" }\n  @use ./phase\n}\n@inherit ./base\n`,
      });

      const { errors } = await new BrowserResolver({ fs }).resolve('project.prs');

      expect(errors.map(({ message }) => message)).toEqual([`${TOOLS} on skill "s"`]);
    }
  );

  it('should keep who seals a skill only for an importing file', async () => {
    const meta = '@meta { id: "t" syntax: "1.7.0" }\n';
    const fs = new VirtualFileSystem({
      '@co/base.prs': meta + BASE,
      '@co/mid.prs': `${meta}@inherit ./base\n@skills { s: { description: "m" } }\n`,
      'other.prs': meta + NEW,
      'project.prs': `${meta}@use @co/mid\n@inherit ./other\n`,
    });
    const messages: string[] = [];
    const log = (message: string): void => void messages.push(message);
    const logger = { debug: log, verbose: log, info: log, warn: log, error: log };
    // With a project root the cache stays for the next entry
    const resolver = new BrowserResolver({ fs, projectRoot: '', logger });

    // Both results of the same resolver, the second one from the cache
    const results = [await resolver.resolve('@co/mid.prs'), await resolver.resolve('@co/mid.prs')];
    messages.length = 0;
    const { errors } = await resolver.resolve('project.prs');

    expect(messages).toContain('Cache hit: @co/mid.prs');
    for (const result of results) {
      expect(result.canonicalAst?.blocks).toHaveLength(1);
      expect(JSON.stringify(result)).not.toContain('__sealedBy');
    }
    expect(errors.map(({ message }) => message)).toEqual([CONTENT]);
  });
});
