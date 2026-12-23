import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ObjectContent } from '@promptscript/core';
import { Resolver, type ResolvedAST } from '../resolver.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const SKILL = '.promptscript/skills/review/SKILL.md';
const PARENT = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';
const CHILD = '@meta { id: "p" syntax: "1.6.0" }\n@inherit ./b(lang: "py")\n';
const skill = (description: string, body: string): string =>
  `---\nname: review\ndescription: ${description}\nparams:\n  language:\n    type: string\n---\n${body}\n`;

async function resolve(files: Record<string, string>): Promise<ResolvedAST> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-placeholders-'));
  directories.push(root);
  for (const [name, content] of Object.entries({ 'p.prs': CHILD, ...files })) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  const resolver = new Resolver({
    registryPath: join(root, 'registry'),
    projectRoot: root,
    localPath: join(root, '.promptscript'),
  });
  return resolver.resolve(join(root, 'p.prs'));
}

describe('a {{name}} in the files of a skill of a parameterized parent', () => {
  const parent = `${PARENT}@skills { review: { params: { language: {{lang}} } } }\n`;

  it.each([
    ['the description', skill('Reviews {{language}}', 'BODY {{language}} end.'), {}],
    ['the body, without a parameter', skill('d', 'BODY {{language}} {{other}} end.'), {}],
    [
      'a resource file',
      skill('d', 'BODY {{language}} end.'),
      { '.promptscript/skills/review/notes.md': 'Use {{other}} here.\n' },
    ],
  ])('should build with one in %s', async (_place, source, extra) => {
    const result = await resolve({ [SKILL]: source, 'b.prs': parent, ...extra });

    expect(result.errors).toEqual([]);
    expect(JSON.stringify(result)).toContain('BODY py ');
  });

  it('should keep a name which no parameter has as it is written', async () => {
    const result = await resolve({
      [SKILL]: skill('d', 'BODY {{language}} {{other}} end.'),
      'b.prs': parent,
    });

    expect(JSON.stringify(result)).toContain('BODY py {{other}} end.');
  });

  it('should still refuse an unknown name written in the .prs file', async () => {
    const result = await resolve({
      [SKILL]: skill('d', 'BODY {{language}} end.'),
      'b.prs': `${PARENT}@skills { review: { description: "{{nope}}" language: "go" } }\n`,
    });

    expect(result.errors.map((error) => error.message).join()).toContain('{{nope}}');
  });
});

describe('a {{name}} in an imported SKILL.md which a parent has a value for', () => {
  const EXT =
    '---\nname: review\ndescription: Reviews {{lang}}\nlicense: L {{lang}}\n---\nBODY {{lang}}\n';
  const META = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';

  /** The values of the `review` skill, with its copies of files. */
  async function review(files: Record<string, string>): Promise<Record<string, unknown>> {
    const result = await resolve(files);
    expect(result.errors).toEqual([]);
    const skills = result.canonicalAst!.blocks.find((block) => block.name === 'skills')!;
    return (skills.content as ObjectContent).properties['review'] as Record<string, unknown>;
  }

  it('should fill the raw frontmatter', async () => {
    const skill = await review({
      'ext/review.md': EXT,
      'b.prs': `${META}@use ./ext/review.md\n`,
    });

    expect(skill['__rawFrontmatter']).toContain('description: Reviews py');
    expect(skill['__rawFrontmatter']).toContain('license: L py');
  });

  it('should fill the frontmatter and the resource files of an extended skill', async () => {
    const skill = await review({
      'ext/review/SKILL.md': EXT,
      'ext/review/notes.md': 'Use {{lang}} and {{other}} here.\n',
      'b.prs': `${META}@use ./ext\n@extend skills.review { content: "E" }\n`,
    });

    expect(JSON.stringify(skill['resources'])).toContain('Use py and {{other}} here.');
    expect(skill['__rawFrontmatter']).toContain('Reviews py');
  });
});
