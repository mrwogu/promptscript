import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Resolver } from '../resolver.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const META = '@meta { id: "t" syntax: "1.6.0" }\n';
const skill = (param = ''): string =>
  `---\nname: review\ndescription: d\nparams:\n  language:\n    type: string\n${param}---\nBODY {{language}} end.\n`;
const ops = (use: string): string =>
  `${META}@skills {\n  @use ${use}\n  ops: { description: "o" content: """\nOPS\n""" }\n}\n`;

async function outcome(files: Record<string, string>): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-composed-params-'));
  directories.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  const resolver = new Resolver({
    registryPath: join(root, 'registry'),
    projectRoot: root,
    localPath: join(root, '.promptscript'),
  });
  try {
    const result = await resolver.resolve(join(root, 'p.prs'));
    return result.errors.length > 0
      ? result.errors.map((error) => error.message).join()
      : JSON.stringify(result);
  } catch (error: unknown) {
    return String(error);
  }
}

const MISSING = "Missing required skill parameter: language of skill 'review'";
const LIB = '.promptscript/lib/review/SKILL.md';
const REGISTRY = 'registry/@skills/review/SKILL.md';

describe('parameters of a composed skill', () => {
  it.each([
    ['a directory', { [LIB]: skill(), 'p.prs': ops('./.promptscript/lib/review') }],
    ['a SKILL.md path', { [LIB]: skill(), 'p.prs': ops('./.promptscript/lib/review/SKILL.md') }],
    [
      'a phase file which only has a description',
      {
        [REGISTRY]: skill(),
        'ph.prs': `${META}@skills { review: { description: "x" } }\n`,
        'p.prs': ops('./ph'),
      },
    ],
    [
      'a phase file with its own content',
      {
        [REGISTRY]: skill(),
        'ph.prs': `${META}@skills { review: { content: """\nOWN\n""" } }\n`,
        'p.prs': ops('./ph'),
      },
    ],
    [
      'a phase file which uses the directory',
      {
        [LIB]: skill(),
        'ph.prs': `${META}@use ./.promptscript/lib/review\n`,
        'p.prs': ops('./ph'),
      },
    ],
    [
      'a composition in a parent',
      {
        [LIB]: skill(),
        'b.prs': ops('./.promptscript/lib/review'),
        'p.prs': `${META}@inherit ./b\n`,
      },
    ],
  ])('should report a missing value through %s', async (_form, files) => {
    expect(await outcome(files)).toContain(MISSING);
  });

  it('should report an optional template which nothing fills', async () => {
    const result = await outcome({
      [REGISTRY]: skill(),
      'ph.prs':
        '@meta { id: "h" syntax: "1.6.0" params: { l?: string } }\n@skills { review: { language: {{l}} } }\n',
      'p.prs': ops('./ph'),
    });

    expect(result).toContain('Nothing fills {{l}}');
  });

  it('should fill a phase from the arguments of the @use', async () => {
    const result = await outcome({
      [REGISTRY]: skill(),
      'ph.prs':
        '@meta { id: "h" syntax: "1.6.0" params: { l: string } }\n@skills { review: { language: {{l}} } }\n',
      'p.prs': ops('./ph(l: "py")'),
    });

    expect(result).toContain('BODY py end.');
  });

  it('should take a value which the phase file gives to what it imports', async () => {
    const result = await outcome({
      [REGISTRY]: skill(),
      'base.prs': `${META}@skills { review: {} }\n`,
      'ph.prs': `${META}@inherit ./base\n@skills { review: { language: "go" } }\n`,
      'p.prs': ops('./ph'),
    });

    expect(result).toContain('BODY go end.');
  });
});
