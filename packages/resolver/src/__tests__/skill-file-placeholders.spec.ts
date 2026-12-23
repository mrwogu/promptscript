import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
