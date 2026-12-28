import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConfigYaml } from '../config/env-yaml.js';
import { LIST_KEYS, MAP_KEYS } from '../config/structured-keys.js';
import { importCommand } from '../commands/import.js';
import { registryListCommand } from '../commands/registry/list.js';
import { validateCommand } from '../commands/validate.js';

function parse(text: string, value?: string): unknown {
  return parseConfigYaml(text, (name) => (name === 'V' ? value : undefined));
}

describe('a variable where the config needs a list or a map', () => {
  it.each([
    ['targets', 'targets: ${V}', '[claude, github]', 'needs a list'],
    ['targets', 'targets: ${V}', 'claude', 'needs a list'],
    ['targets', 'targets: "${V}"', '[claude]', 'needs a list'],
    ['targets', 'targets: ["${V}"]', 'github: { version: full }', 'needs the name of one target'],
    ['targets', 'targets: ["${V}"]', 'claude, github', 'needs the name of one target'],
    ['targets.claude', 'targets:\n  - claude: ${V}', '{ version: simple }', 'needs a map'],
    ['builds.docs.targets', 'builds: { docs: { targets: "${V}" } }', '[claude]', 'needs a list'],
    ['registries', 'registries: ${V}', '{ "@a": "https://example.com/a" }', 'needs a map'],
    ['validation', 'validation: ${V}', '{ requiredGuards: [a] }', 'needs a map'],
    ['validation.requiredGuards', 'validation: { requiredGuards: "${V}" }', '[a]', 'needs a list'],
    ['policies', 'policies: ${V}', '[]', 'needs a list'],
  ])('names the variable and the key %s of "%s"', (key, text, value, needed) => {
    expect(() => parse(text, value)).toThrow(
      `"${key}" ${needed} here, but its value comes from the variable \${V}`
    );
  });

  it('gives the place and not the value', () => {
    let message = '';
    try {
      parse('id: x\ntargets: ${V}\n', '[hidden-value]');
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('line 2');
    expect(message).not.toContain('hidden-value');
  });

  it.each([
    ['one variable for each item', 'targets: [claude, "${V}"]', 'github', ['claude', 'github']],
    ['an unknown name, which the compiler reports', 'targets: ["${V}"]', 'my-tool', ['my-tool']],
    ['a default list', 'targets: ${V:-[claude, github]}', undefined, ['claude', 'github']],
    ['a list written in the file', 'targets: [claude]', undefined, ['claude']],
    ['a variable which is not set', 'targets: ${V}', undefined, null],
  ])('accepts %s', (_name, text, value, targets) => {
    expect(parse(text, value)).toEqual({ targets });
  });

  it('names no key which comes from a variable', () => {
    expect(() => parse('builds: { "${V}": { targets: "${V}" } }', 'hidden-value')).toThrow(
      '"builds.*.targets" needs a list'
    );
  });

  it('finds a variable behind an alias', () => {
    expect(() => parse('id: &a "${V}"\ntargets: *a\n', '[claude]')).toThrow(
      '"targets" needs a list here, but its value comes from the variable ${V} at line 2'
    );
  });

  it.each(['claude', 'company.tool', 'my_tool', 'tool+2', '@acme-tool'])(
    'accepts the target name "%s" from a variable as it does written in the file',
    (name) => {
      const written = parse(`targets: ["${name}"]`);

      expect(parse('targets: ["${V}"]', name)).toEqual(written);
      expect(written).toEqual({ targets: [name] });
    }
  );

  it.each([
    'https://example.com/tool',
    'git@example.com:org/tool',
    './tools/mine',
    '../mine',
    'tools\\mine',
    '.hidden',
    'claude\ngithub',
    '[claude]',
  ])('refuses "%s" as the name of a target without printing it', (value) => {
    let message = '';
    try {
      parse('targets: ["${V}"]', value);
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('needs the name of one target');
    expect(message).not.toContain(value);
  });

  it.each([
    ['a list', 'x: &t ["${V}"]\ntargets: *t\n', 'targets'],
    [
      'a list in a list',
      'x: &t ["${V}"]\ny: &u [*t]\nbuilds: { a: { targets: *t } }\n',
      'builds.a.targets',
    ],
    ['a map', 'x: &m { docs: { targets: "${V}" } }\nbuilds: *m\n', 'builds.docs.targets'],
  ])('checks %s behind an alias where it is used', (_what, text, key) => {
    expect(() => parse(text, 'a b')).toThrow(`"${key}"`);
  });

  it('accepts a right value behind an alias, also used many times', () => {
    const uses = Array.from({ length: 20 }, (_, index) => `  b${index}: { targets: *t }`);

    expect(parse(`x: &t ["\${V}"]\nbuilds:\n${uses.join('\n')}\n`, 'claude')).toMatchObject({
      builds: { b19: { targets: ['claude'] } },
    });
  });

  it('accepts a variable for one option of a target', () => {
    expect(parse('targets: [{ claude: { version: "${V}" } }]', 'simple')).toEqual({
      targets: [{ claude: { version: 'simple' } }],
    });
  });
});

interface SchemaNode {
  $ref?: string;
  type?: string | string[];
  anyOf?: SchemaNode[];
  items?: SchemaNode;
  properties?: Record<string, SchemaNode>;
  additionalProperties?: SchemaNode | boolean;
  definitions?: Record<string, SchemaNode>;
}

/** The kinds of value which the schema allows for each key of the config. */
function collectKinds(schema: SchemaNode): Map<string, Set<string>> {
  const kinds = new Map<string, Set<string>>();
  const variants = (node: SchemaNode): SchemaNode[] => {
    if (node.$ref) {
      const name = decodeURIComponent(node.$ref.replace('#/definitions/', ''));
      return variants(schema.definitions?.[name] ?? {});
    }
    if (node.anyOf) return node.anyOf.flatMap(variants);
    return [node.type].flat().map((type) => ({ ...node, type }));
  };
  const visit = (node: SchemaNode, path: string[]): void => {
    for (const variant of variants(node)) {
      const kind = { array: 'list', object: 'map' }[String(variant.type)] ?? 'value';
      const key = path.join('.');
      kinds.set(key, (kinds.get(key) ?? new Set()).add(kind));
      // The keys of a target item are the names of the targets
      const isTarget = path.at(-2) === 'targets' && path.at(-1) === '*';
      if (variant.items) visit(variant.items, [...path, '*']);
      for (const [name, child] of Object.entries(variant.properties ?? {})) {
        visit(child, [...path, isTarget ? '*' : name]);
      }
      const others = variant.additionalProperties;
      if (typeof others === 'object') visit(others, [...path, '*']);
    }
  };
  visit(schema, []);
  kinds.delete('');
  return kinds;
}

describe('the keys which need a list or a map', () => {
  it.each([
    ['list', LIST_KEYS],
    ['map', MAP_KEYS],
  ])('are the ones of the config schema: %s', async (kind, keys) => {
    const schema = JSON.parse(
      await readFile(new URL('../../../../schema/config.json', import.meta.url), 'utf8')
    ) as SchemaNode;

    const expected = [...collectKinds(schema)]
      .filter(([, kinds]) => kinds.size === 1 && kinds.has(kind))
      .map(([key]) => key);

    expect([...keys].sort()).toEqual(expected.sort());
  });
});

describe('a command which reads the config', () => {
  const originalCwd = process.cwd();
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'promptscript-variable-'));
    process.chdir(directory);
    vi.stubEnv('PRS_TEST_TARGETS', '[claude, github]');
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation(() => undefined);
    }
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    process.exitCode = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  it('prs validate --strict fails for targets which come from one variable', async () => {
    await writeFile('promptscript.yaml', 'id: t\nsyntax: "1.6.0"\ntargets: ${PRS_TEST_TARGETS}\n');
    await mkdir('.promptscript');
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "t" syntax: "1.6.0" }\n@identity { """Tester.""" }\n'
    );

    await validateCommand({ strict: true });

    expect(process.exitCode).toBe(1);
    expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain('${PRS_TEST_TARGETS}');
  });

  it('prs registry list shows the error and not an empty list', async () => {
    await writeFile(
      'promptscript.yaml',
      'id: t\nsyntax: "1.6.0"\nwatch: { include: "${PRS_TEST_TARGETS}" }\n'
    );

    await registryListCommand();

    expect(process.exitCode).toBe(1);
    expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain('"watch.include"');
  });

  it('prs import stops before it writes when it needs the config', async () => {
    await writeFile('promptscript.yaml', 'id: t\nsyntax: "1.6.0"\ntargets: ${PRS_TEST_TARGETS}\n');
    await writeFile('CLAUDE.md', '## Notes\n\nUse """ docstrings.\n');

    await importCommand('CLAUDE.md', {});

    expect(process.exitCode).toBe(1);
    expect(existsSync('.promptscript/imported.prs')).toBe(false);
  });
});
