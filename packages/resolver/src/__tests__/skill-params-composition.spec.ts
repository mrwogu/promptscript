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

describe('a .prs skill which replaces the body of an imported SKILL.md', () => {
  const SKILL_FILE = 'ext/review/SKILL.md';
  const REVIEW_SKILL =
    '---\nname: review\ndescription: Reviews {{language}}\nparams:\n  language:\n    type: string\n---\nBODY {{language}} end.\n';
  const project = (language = ' language: "rs"'): string =>
    `${META}@use ./ext/review/SKILL.md\n@skills {\n  review: {\n    content: "Mine"${language}\n  }\n}\n`;

  it('should fill the description from the SKILL.md', async () => {
    const result = await outcome({ [SKILL_FILE]: REVIEW_SKILL, 'p.prs': project() });

    const parsed = JSON.parse(result) as {
      ast: {
        blocks: {
          name: string;
          content: {
            properties: Record<string, { content?: unknown; __rawFrontmatter?: string }>;
          };
        }[];
      };
    };
    const skills = parsed.ast.blocks.find((block) => block.name === 'skills')?.content.properties;
    expect(skills?.['review']?.['__rawFrontmatter']).toBe(
      'name: review\ndescription: "Reviews rs"\nparams:\n  language:\n    type: string'
    );
    expect(JSON.stringify(skills?.['review']?.['content'])).toContain('Mine');
  });

  it('should report a missing required parameter', async () => {
    const result = await outcome({ [SKILL_FILE]: REVIEW_SKILL, 'p.prs': project('') });

    expect(result).toContain(MISSING);
  });
});

describe('a parent with parameters which uses a SKILL.md and sets its own content', () => {
  const SKILL_FILE = '.promptscript/lib/review/SKILL.md';
  const SKILL = '---\nname: review\ndescription: d\nlicense: L {{lang}}\n---\nBODY end.\n';
  const PARENT =
    '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n' +
    '@use ./.promptscript/lib/review\n@skills { review: { content: "Mine" } }\n';

  it('should fill the license of the skill', async () => {
    const result = await outcome({
      [SKILL_FILE]: SKILL,
      'b.prs': PARENT,
      'p.prs': '@meta { id: "p" syntax: "1.6.0" }\n@inherit ./b(lang: "py")\n',
    });

    const parsed = JSON.parse(result) as {
      ast: {
        blocks: {
          name: string;
          content: { properties: Record<string, { license?: string; __rawFrontmatter?: string }> };
        }[];
      };
    };
    const skills = parsed.ast.blocks.find((block) => block.name === 'skills')?.content.properties;
    expect(skills?.['review']?.['license']).toBe('L py');
    expect(skills?.['review']?.['__rawFrontmatter']).toContain('license: "L py"');
  });
});

describe('skills of a phase file which the composition leaves out', () => {
  const PICKED = 'content: """\nGOOD\n"""';

  it.each([
    [
      'an import with a required parameter',
      {
        [LIB]: skill(),
        'ph.prs': `${META}@use ./.promptscript/lib/review\n@skills { ph: { description: "x" ${PICKED} } }\n`,
        'p.prs': ops('./ph'),
      },
    ],
    [
      'another skill with a SKILL.md',
      {
        'registry/@skills/other/SKILL.md': skill(),
        'ph.prs': `${META}@skills { ph: { ${PICKED} } other: { description: "y" } }\n`,
        'p.prs': ops('./ph'),
      },
    ],
    [
      'another skill with an unfilled template',
      {
        'registry/@skills/fix/SKILL.md': skill(),
        'ph.prs': `@meta { id: "h" syntax: "1.6.0" params: { q?: string } }\n@skills { ph: { ${PICKED} } fix: { language: {{q}} } }\n`,
        'p.prs': ops('./ph'),
      },
    ],
  ])('should not stop the build: %s', async (_form, files) => {
    expect(await outcome(files)).toContain('GOOD');
  });
});

describe('templates which go into the body of a composed skill', () => {
  const meta = '@meta { id: "h" syntax: "1.6.0" params: { l?: string m?: string } }\n';

  it('should report each one, not only the first of the skill', async () => {
    const result = await outcome({
      [REGISTRY]: skill(),
      'ph.prs': `${meta}@skills { review: { a: {{m}} language: {{l}} } }\n`,
      'p.prs': ops('./ph'),
    });

    expect(result).toContain('Nothing fills {{l}}');
  });

  it('should leave a text which only looks like an unfilled template', async () => {
    const result = await outcome({
      'registry/@skills/review/SKILL.md':
        '---\nname: review\ndescription: d\nparams:\n  language:\n    type: string\n---\nuse {{o}} at runtime with {{language}}.\n',
      'ph.prs':
        '@meta { id: "h" syntax: "1.6.0" params: { o?: string } }\n@skills { review: { language: "go" note: {{o}} } }\n',
      'p.prs': ops('./ph'),
    });

    expect(result).toContain('use {{o}} at runtime with go.');
  });

  it.each(['@knowledge { a: {{l}} }', '@standards { s: [{{l}}] }'])(
    'should report one in a context block: %s',
    async (block) => {
      const result = await outcome({
        'ph.prs': `${meta}@skills { ph: { description: "x" } }\n${block}\n`,
        'p.prs': ops('./ph'),
      });

      expect(result).toContain('Nothing fills {{l}}');
    }
  );

  it('should name the composed file in the error of a missing value', async () => {
    const result = await outcome({ [LIB]: skill(), 'p.prs': ops('./.promptscript/lib/review') });

    expect(result).toContain(
      '@extend skills.review { language: "..." } in a .prs file which you compose instead'
    );
    expect(result).not.toContain('required: false');
  });

  it('should name the composed .prs file in the error', async () => {
    const result = await outcome({
      [REGISTRY]: skill(),
      'ph.prs': `${META}@skills { review: {} }\n`,
      'p.prs': ops('./ph'),
    });

    expect(result).toContain('@extend skills.review { language: "..." } in the composed file');
  });
});

describe('a field next to the text of a context block', () => {
  it('should report a field of a mixed context block', async () => {
    const result = await outcome({
      'ph.prs': `@meta { id: "h" syntax: "1.6.0" params: { l?: string } }\n@skills { ph: { description: "x" } }\n@knowledge { """TXT""" a: {{l}} }\n`,
      'p.prs': ops('./ph'),
    });

    expect(result).toContain('Nothing fills {{l}} in a composed skill');
  });
});

describe('values of a phase file which the composed text does not print', () => {
  const meta = '@meta { id: "h" syntax: "1.6.0" params: { l?: string m?: string } }\n';

  it('should leave a parameter which is only in the description', async () => {
    const result = await outcome({
      'registry/@skills/review/SKILL.md':
        '---\nname: review\ndescription: For {{a}}\nparams:\n  a:\n    type: string\n---\nBODY\n',
      'ph.prs': `${meta}@skills { review: { a: {{m}} } }\n`,
      'p.prs': ops('./ph'),
    });

    expect(result).toContain('BODY');
  });
});

describe('a type name in a context block of a phase', () => {
  it.each([
    ['@knowledge { a: string }', '- a: string'],
    ['@standards { s: [number] }', '- s: ["number"]'],
    ['@knowledge { a: { b: string } }', '- a: {"b":"string"}'],
  ])('should print as it is written and print no syntax tree: %s', async (block, printed) => {
    const result = await outcome({
      'ph.prs': `${META}@skills { ph: { description: "x" } }\n${block}\n`,
      'p.prs': ops('./ph'),
    });

    expect(result).toContain(JSON.stringify(printed).slice(1, -1));
    expect(result).not.toContain('TypeExpression');
  });
});

describe('a phase file which extends the content of a skill with parameters', () => {
  const files = (extension: string): Record<string, string> => ({
    [LIB]: skill(),
    'ph.prs':
      '@meta { id: "h" syntax: "1.6.0" params: { l?: string } }\n' +
      '@use ./.promptscript/lib/review\n' +
      `@extend skills.review { description: "x" language: {{l}} }\n${extension}\n`,
    'p.prs': ops('./ph'),
  });

  it('should not ask for a value when the content is replaced', async () => {
    const result = await outcome(files('@extend skills.review { content: "OWN" }'));

    expect(result).toContain(String.raw`### Instructions\nOWN`);
    expect(result).not.toContain('BODY');
  });

  it('should ask for the value when a text is appended', async () => {
    const result = await outcome(files('@extend skills.review.content { """MORE""" }'));

    expect(result).toContain('Nothing fills {{l}}');
  });

  it('should put the appended text after the filled body', async () => {
    const result = await outcome({
      ...files('@extend skills.review.content { """MORE""" }'),
      'p.prs': ops('./ph(l: "py")'),
    });

    expect(result).toContain(String.raw`BODY py end.\n\nMORE`);
  });

  it('should put a text appended in an import after the body which the entry fills', async () => {
    const result = await outcome({
      [LIB]: skill(),
      'base.prs': `${META}@use ./.promptscript/lib/review\n@extend skills.review.content { """MORE""" }\n`,
      'p.prs': `${META}@inherit ./base\n@extend skills.review { language: "go" }\n`,
    });

    expect(result).toContain(String.raw`BODY go end.\n\nMORE`);
  });
});
