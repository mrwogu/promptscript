import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Block, Program } from '@promptscript/core';
import { Resolver } from '../resolver.js';
import { resolveNativeSkills } from '../skills.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const META = '@meta { id: "x" syntax: "1.7.0" }\n';
const HOOKS =
  'hooks:\n  PreToolUse:\n    - matcher: Bash\n      hooks:\n        - type: command\n          command: guard.sh\n';

const skillFile = (keys: string): string =>
  `---\nname: review\ndescription: d\n${keys}---\nBody.\n`;

async function errorOf(base: string, local: string, sealed = 'true'): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-sealed-keys-'));
  directories.push(root);
  const files = {
    'registry/@company/ext/review/SKILL.md': skillFile(base),
    'registry/@company/b.prs': `${META}@use ./ext/review/SKILL.md\n${
      sealed && `@skills { review: { sealed: ${sealed} } }\n`
    }`,
    '.promptscript/skills/review/SKILL.md': skillFile(local),
    'p.prs': `${META}@inherit @company/b\n`,
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const resolver = new Resolver({
    registryPath: join(root, 'registry'),
    projectRoot: root,
    localPath: join(root, '.promptscript'),
  });
  try {
    const result = await resolver.resolve(join(root, 'p.prs'));
    return result.errors.map(({ message }) => message).join('\n');
  } catch (error) {
    return (error as Error).message;
  }
}

describe('a SKILL.md in place of a skill with sealed: true', () => {
  it.each([
    ['added hooks', '', HOOKS, 'hooks'],
    ['changed hooks', HOOKS, HOOKS.replace('guard.sh', 'other.sh'), 'hooks'],
    ['removed hooks', HOOKS, '', 'hooks'],
    ['another added key', '', 'owner: me\n', 'owner'],
  ])('refuses %s', async (_case, base, local, key) => {
    const message = await errorOf(base, local);

    expect(message).toContain(`Cannot change '${key}' on sealed skill "review"`);
    expect(message).toContain('sealed: true');
  });

  it('accepts the same value in another order and with quotes', async () => {
    const local = 'owner: { team: "a", name: "b" }\n';

    expect(await errorOf('owner: { name: b, team: a }\n', local)).toBe('');
  });

  it('accepts a new key without a seal', async () => {
    expect(await errorOf('', HOOKS, '')).toBe('');
  });

  it('accepts a new key when the seal names only properties', async () => {
    expect(await errorOf('', HOOKS, '["description"]')).toBe('');
  });

  it('accepts a new reference list', async () => {
    expect(await errorOf('', 'requires: []\n')).toBe('');
  });
});

it('refuses a new key for a skill of which nobody knows who seals it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-sealed-keys-'));
  directories.push(root);
  const file = join(root, '.promptscript/skills/review/SKILL.md');
  mkdirSync(dirname(file), { recursive: true });
  const loc = { file: join(root, 'p.prs'), line: 1, column: 1 };
  const properties = { review: { description: 'd', content: 'Body.', sealed: true } };
  const block: Block = {
    type: 'Block',
    name: 'skills',
    content: { type: 'ObjectContent', properties, loc },
    loc,
  };
  const ast: Program = { type: 'Program', uses: [], extends: [], blocks: [block], loc };
  const run = (keys: string): Promise<Program> => {
    writeFileSync(file, skillFile(keys));
    return resolveNativeSkills(ast, join(root, 'registry'), loc.file, join(root, '.promptscript'));
  };

  await expect(run(HOOKS)).rejects.toThrow(
    `Cannot change 'hooks' on sealed skill "review" (sealed: true)`
  );
  await expect(run('')).resolves.toBeDefined();
});

describe('the statements of a .prs file on a skill with sealed: true', () => {
  async function run(statement: string, sealed: string): Promise<string> {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-sealed-keys-'));
    directories.push(root);
    const files = {
      'registry/@company/b.prs': `${META}@skills {
  review: { description: "d" content: "c" model: "a" argumentHint: "a" compatibility: "a" metadata: { owner: "a" } sealed: ${sealed} }
}
`,
      'p.prs': `${META}@inherit @company/b\n${statement}\n`,
    };
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
    const resolver = new Resolver({ registryPath: join(root, 'registry'), projectRoot: root });
    try {
      const result = await resolver.resolve(join(root, 'p.prs'));
      return result.errors.map(({ message }) => message).join('\n');
    } catch (error) {
      return (error as Error).message;
    }
  }

  const fields: [string, string][] = [
    ['model', '"b"'],
    ['argumentHint', '"b"'],
    ['compatibility', '"b"'],
    ['metadata', '{ owner: "b" }'],
  ];
  const statements = [
    ['@extend', (field: string, value: string) => `@extend skills.review { ${field}: ${value} }`],
    [
      '@override',
      (field: string, value: string, seal: string) =>
        // An override without the seal is refused for that, before the field is looked at
        `@override skills.review { description: "d" content: "c" sealed: ${seal} ${field}: ${value} }`,
    ],
    ['@skills', (field: string, value: string) => `@skills { review: { ${field}: ${value} } }`],
  ] as const;

  describe.each(statements)('%s', (_way, statement) => {
    it.each(fields)('refuses a changed %s', async (field, value) => {
      expect(await run(statement(field, value, 'true'), 'true')).toContain(`'${field}'`);
    });

    it.each(fields)('accepts a changed %s when the seal names properties', async (field, value) => {
      const seal = '["content"]';

      expect(await run(statement(field, value, seal), seal)).toBe('');
    });
  });
});

describe('an @inherit after an @use of a skill with sealed: true', () => {
  async function run(lib: string, base: string, sealed = true): Promise<string> {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-sealed-keys-'));
    directories.push(root);
    const seal = sealed ? '@skills { review: { sealed: true } }\n' : '';
    const files = {
      'registry/@core/review/SKILL.md': skillFile(lib),
      'registry/@core/file.prs': `${META}@use ./review/SKILL.md\n${seal}`,
      'registry/@core/stmt.prs': `${META}@skills {\n  review: { description: "d" content: "Body."${sealed ? ' sealed: true' : ''} }\n}\n`,
      'registry/@team/review/SKILL.md': skillFile(HOOKS),
      'registry/@team/md.prs': `${META}@use ./review/SKILL.md\n`,
      'registry/@team/model.prs': `${META}@skills {\n  review: { model: "a" }\n}\n`,
      'p.prs': `${META}@use @core/${lib ? 'file' : 'stmt'}\n@inherit @team/${base}\n`,
    };
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
    const resolver = new Resolver({ registryPath: join(root, 'registry'), projectRoot: root });
    const result = await resolver.resolve(join(root, 'p.prs'));
    return result.errors.map(({ message }) => message).join('\n');
  }

  it('refuses hooks which the SKILL.md of the parent adds', async () => {
    expect(await run('', 'md')).toContain(`Cannot change 'hooks' on sealed skill "review"`);
  });

  it('accepts them without a seal', async () => {
    expect(await run('', 'md', false)).toBe('');
  });

  it('accepts a field which the parent writes as the SKILL.md has it', async () => {
    expect(await run('model: a\n', 'model')).toBe('');
  });

  // The field of the parent goes into the output instead of the one of the file
  it('refuses a field which the parent writes with another value', async () => {
    expect(await run('model: b\n', 'model')).toContain(`Cannot change 'model' on sealed skill`);
  });
});
