/** property-protection has to report every field of a skill, however a project changes it. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { Resolver, SKILL_FIELD_NAMES } from '@promptscript/resolver';
import { Compiler } from '../compiler.js';

interface Field {
  base: string;
  mine: string;
  /** The same two values in the frontmatter of a SKILL.md, under this key */
  yaml?: [key: string, base: string, mine: string];
}

const contract = (name: string): string => `{ ${name}: { type: "string" description: "x" } }`;
const yamlContract = (name: string): string => `{ ${name}: { type: string, description: x } }`;

const VALUES: Record<string, Field> = {
  content: { base: '"Core."', mine: '"Mine."' },
  description: { base: '"Base"', mine: '"Mine"', yaml: ['description', 'Base', 'Mine'] },
  trigger: { base: '"one"', mine: '"two"', yaml: ['trigger', 'one', 'two'] },
  userInvocable: { base: 'false', mine: 'true', yaml: ['user-invocable', 'false', 'true'] },
  allowedTools: {
    base: '["Read"]',
    mine: '["Write"]',
    yaml: ['allowed-tools', '[Read]', '[Write]'],
  },
  disableModelInvocation: {
    base: 'true',
    mine: 'false',
    yaml: ['disable-model-invocation', 'true', 'false'],
  },
  context: { base: '"fork"', mine: '"inherit"', yaml: ['context', 'fork', 'inherit'] },
  agent: { base: '"a"', mine: '"b"', yaml: ['agent', 'a', 'b'] },
  license: { base: '"MIT"', mine: '"GPL"', yaml: ['license', 'MIT', 'GPL'] },
  references: {
    base: '["./a.md"]',
    mine: '["./b.md"]',
    yaml: ['references', '[a.md]', '[b.md]'],
  },
  examples: {
    base: '{ one: { input: "a" output: "b" } }',
    mine: '{ two: { input: "c" output: "d" } }',
    yaml: ['examples', '{ one: { input: a, output: b } }', '{ two: { input: c, output: d } }'],
  },
  requires: { base: '["one"]', mine: '["two"]', yaml: ['requires', '[one]', '[two]'] },
  scripts: { base: '["a.sh"]', mine: '["b.sh"]', yaml: ['scripts', '[a.sh]', '[b.sh]'] },
  params: {
    base: '{ one: "1" }',
    mine: '{ two: "2" }',
    yaml: [
      'params',
      '{ one: { type: string, default: a } }',
      '{ two: { type: string, default: b } }',
    ],
  },
  inputs: {
    base: contract('one'),
    mine: contract('two'),
    yaml: ['inputs', yamlContract('one'), yamlContract('two')],
  },
  outputs: {
    base: contract('one'),
    mine: contract('two'),
    yaml: ['outputs', yamlContract('one'), yamlContract('two')],
  },
  metadata: {
    base: '{ owner: "a" }',
    mine: '{ owner: "b" }',
    yaml: ['metadata', '{ owner: a }', '{ owner: b }'],
  },
  compatibility: { base: '"a"', mine: '"b"', yaml: ['compatibility', 'a', 'b'] },
  argumentHint: { base: '"a"', mine: '"b"', yaml: ['argument-hint', 'a', 'b'] },
  model: { base: '"a"', mine: '"b"', yaml: ['model', 'a', 'b'] },
  onlyFor: {
    base: '["claude"]',
    mine: '["claude", "codex"]',
    yaml: ['only-for', '[claude]', '[claude, codex]'],
  },
};

const META = '@meta { id: "x" syntax: "1.8.0" }\n';
const directories: string[] = [];

afterAll(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});

function write(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-fields-'));
  directories.push(root);
  const all = {
    'registry/@core/a.md': 'A\n',
    'registry/@core/a.sh': 'echo a\n',
    '.promptscript/b.md': 'B\n',
    '.promptscript/b.sh': 'echo b\n',
    '.promptscript/skills/review/b.md': 'B\n',
    '.promptscript/skills/review/b.sh': 'echo b\n',
    ...files,
  };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

const registry = (field: string, value: string): string => {
  const fields: Record<string, string> = { description: '"d"', content: '"Core."', [field]: value };
  const review = Object.entries(fields).map(([name, text]) => `${name}: ${text}`);
  return `${META}@skills {\n  one: { description: "o" content: "o" }\n  two: { description: "t" content: "t" }\n  review: { ${review.join(' ')} }\n}\n`;
};

const skillFile = (line: string, body: string): string =>
  `---\nname: review\n${line.startsWith('description') ? '' : 'description: d\n'}${line}\n---\n${body}\n`;

/** The value of each field with a place for a parameter. A flag has no text to fill. */
const PLACEHOLDERS: Record<string, string> = {
  content: '"Send to {{q}}."',
  description: '"Send to {{q}}."',
  trigger: '"{{q}}"',
  allowedTools: '["{{q}}"]',
  context: '"{{q}}"',
  agent: '"{{q}}"',
  license: '"{{q}}"',
  references: '["./{{q}}.md"]',
  examples: '{ one: { input: "a" output: "{{q}}" } }',
  requires: '["{{q}}"]',
  scripts: '["{{q}}.sh"]',
  inputs: '{ one: { type: "string" description: "{{q}}" } }',
  outputs: '{ one: { type: "string" description: "{{q}}" } }',
  metadata: '{ owner: "{{q}}" }',
  compatibility: '"{{q}}"',
  argumentHint: '"{{q}}"',
  model: '"{{q}}"',
};

type Way = (field: string, value: Field) => Record<string, string> | undefined;

const WAYS: Record<string, Way> = {
  '@skills': (field, { mine }) => ({ project: `@skills { review: { ${field}: ${mine} } }\n` }),
  '@extend': (field, { mine }) => ({ project: `@extend skills.review { ${field}: ${mine} }\n` }),
  '@override': (field, { mine }) => ({
    project: `@override skills.review { description: "d" content: "Core." ${
      field === 'description' || field === 'content' ? '' : `${field}: ${mine}`
    } }\n`.replace(
      field === 'description' ? 'description: "d"' : 'content: "Core."',
      field === 'description' || field === 'content' ? `${field}: ${mine}` : 'content: "Core."'
    ),
  }),
  'SKILL.md': (field, { yaml }) => {
    if (field === 'content') return { skill: skillFile('license: MIT', 'Mine.') };
    return yaml && { skill: skillFile(`${yaml[0]}: ${yaml[2]}`, 'Core.') };
  },
  // The body says what the registry says, and only a default of the file fills the place
  'a parameter of SKILL.md': (field) => {
    const base = PLACEHOLDERS[field];
    if (base === undefined) return undefined;
    const body = field === 'content' ? 'Send to {{q}}.' : 'Core.';
    return { base, skill: skillFile('params:\n  q: { type: string, default: one }', body) };
  },
  phase: (field, { mine }) => {
    const fields: Record<string, string> = { description: '"p"', content: '"P."', [field]: mine };
    const phase = Object.entries(fields).map(([name, text]) => `${name}: ${text}`);
    return {
      project: '@extend skills {\n  @use ./ph\n  review: {}\n}\n',
      phase: `${META}@skills {\n  ph: { ${phase.join(' ')} }\n}\n`,
    };
  },
};

function files(
  field: string,
  value: Field,
  use: string,
  change: Record<string, string>,
  fromFile: boolean
): Record<string, string> {
  // A SKILL.md changes a skill which is a SKILL.md, or one which a .prs file declares
  const base: Record<string, string> =
    fromFile && value.yaml
      ? {
          'registry/@core/skills/review/SKILL.md': skillFile(
            `${value.yaml[0]}: ${value.yaml[1]}`,
            'Core.'
          ),
          'registry/@core/skills/review/a.md': 'A\n',
          'registry/@core/skills/review/a.sh': 'echo a\n',
        }
      : { 'registry/@core/skills.prs': registry(field, change['base'] ?? value.base) };
  return {
    ...base,
    '.promptscript/project.prs': `${META}${use} @core/skills\n${change['project'] ?? ''}`,
    ...(change['phase'] && { '.promptscript/ph.prs': change['phase'] }),
    ...(change['skill'] && { '.promptscript/skills/review/SKILL.md': change['skill'] }),
  };
}

const resolverOptions = (root: string) => ({
  registryPath: join(root, 'registry'),
  localPath: join(root, '.promptscript'),
  projectRoot: root,
});

/** What the resolved skill says in one field, from a `.prs` statement or from its frontmatter. */
async function valueOf(root: string, field: string, value: Field): Promise<string | undefined> {
  const { ast, errors } = await new Resolver(resolverOptions(root)).resolve(
    join(root, '.promptscript', 'project.prs')
  );
  if (errors.length > 0 || !ast) return undefined;
  const content = ast.blocks.find(({ name }) => name === 'skills')!.content;
  const review = (content as { properties: Record<string, Record<string, unknown>> }).properties[
    'review'
  ]!;
  // The frontmatter goes into the output, so its value counts where it has one
  const raw = review['__rawFrontmatter'];
  const written = (typeof raw === 'string' ? parse(raw) : undefined) as
    Record<string, unknown> | undefined;
  const key = value.yaml?.[0];
  return JSON.stringify(plain((key && written?.[key]) ?? review[field] ?? null));
}

/** A value without its places, and a text block as its text. */
function plain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  if (record['type'] === 'TextContent') return String(record['value']).trim();
  return Object.fromEntries(
    Object.entries(record)
      .filter(([key]) => key !== 'loc')
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, plain(item)])
  );
}

async function reports(root: string, field: string): Promise<boolean | undefined> {
  const compiler = new Compiler({
    resolver: resolverOptions(root),
    validator: {
      policies: [
        {
          name: 'protected',
          kind: 'property-protection',
          severity: 'error',
          properties: [field],
          targetPattern: '@core/*',
        },
      ],
    },
    formatters: ['claude'],
  });
  const result = await compiler.compile(join(root, '.promptscript', 'project.prs'));
  const messages = [...result.errors, ...result.warnings].map(({ message }) => message);
  if (messages.some((message) => message.includes(`protected property '${field}'`))) return true;
  return result.errors.length > 0 ? undefined : false;
}

/** How often each of the three policies reports, unless an error stops the compile. */
async function findings(root: string, field: string): Promise<Record<string, number> | undefined> {
  const compiler = new Compiler({
    resolver: resolverOptions(root),
    validator: {
      policies: [
        {
          name: 'protected',
          kind: 'property-protection',
          severity: 'warning',
          properties: [field],
          targetPattern: '@core/*',
        },
        { name: 'allowed', kind: 'registry-allowlist', severity: 'warning', allowed: ['@core'] },
        {
          name: 'layers',
          kind: 'layer-boundary',
          severity: 'warning',
          layers: ['@core', '@mid', '@team'],
          maxDistance: 1,
        },
      ],
    },
    formatters: ['claude'],
  });
  const result = await compiler.compile(join(root, '.promptscript', 'project.prs'));
  if (result.errors.length > 0) return undefined;
  const count = (name: string): number =>
    result.warnings.filter(({ message }) => message.startsWith(`[${name}]`)).length;
  return { protected: count('protected'), allowed: count('allowed'), layers: count('layers') };
}

describe('property-protection over every field of a skill', () => {
  it('has a value for every field of a skill', () => {
    expect(Object.keys(VALUES).sort()).toEqual([...SKILL_FIELD_NAMES].sort());
  });

  // Without this a case which finds nothing could pass only because nothing is ever found
  it.each(SKILL_FIELD_NAMES)('finds a plain @extend of %s', async (field) => {
    const value = VALUES[field]!;
    const change = WAYS['@extend']!(field, value)!;

    expect(await reports(write(files(field, value, '@use', change, false)), field)).toBe(true);
  });

  describe.each(['@use', '@inherit'])('with %s', (use) => {
    describe.each(Object.keys(WAYS))('a change by %s', (way) => {
      it.each(Object.keys(VALUES))('reports %s when it changes', async (field) => {
        const value = VALUES[field]!;
        const change = WAYS[way]!(field, value);
        if (!change) return;
        // The `params` of a `.prs` file are arguments, so a SKILL.md changes only definitions
        const onlyFileBase = way === 'SKILL.md' && field === 'params';
        const bases = way === 'SKILL.md' && value.yaml ? [false, true] : [false];
        for (const fromFile of bases.slice(onlyFileBase ? 1 : 0)) {
          const changed = write(files(field, value, use, change, fromFile));
          const untouched: Record<string, string> = change['base'] ? { base: change['base'] } : {};
          const before = await valueOf(
            write(files(field, value, use, untouched, fromFile)),
            field,
            value
          );
          const after = await valueOf(changed, field, value);
          if (before === undefined || after === undefined || before === after) continue;

          const found = await reports(changed, field);
          // An error which stops the compile leaves no output to protect
          expect(found, fromFile ? 'SKILL.md base' : '.prs base').not.toBe(false);
        }
      });
    });
  });

  // The parent wins over the imported skill, so it changes it without an @extend
  describe('a change by a .prs parent of @inherit', () => {
    it.each(SKILL_FIELD_NAMES)('is reported once by each policy for %s', async (field) => {
      const value = VALUES[field]!;
      const bases = value.yaml && field !== 'params' ? [false, true] : [false];
      for (const fromFile of bases) {
        const project = (change: Record<string, string>): string =>
          write({
            ...files(field, value, '@use', change, fromFile),
            'registry/@team/a.md': 'A\n',
            'registry/@team/a.sh': 'echo a\n',
            'registry/@team/b.md': 'B\n',
            'registry/@team/b.sh': 'echo b\n',
            'registry/@team/base.prs': `${META}@skills { review: { ${field}: ${value.mine} } }\n`,
          });
        const changed = project({ project: '@inherit @team/base\n' });
        const before = await valueOf(project({}), field, value);
        const after = await valueOf(changed, field, value);
        if (before === undefined || after === undefined || before === after) continue;

        const counts = await findings(changed, field);
        if (!counts) continue;
        expect(counts, fromFile ? 'SKILL.md base' : '.prs base').toEqual({
          protected: 1,
          allowed: 1,
          layers: 1,
        });
      }
    });
  });
});
