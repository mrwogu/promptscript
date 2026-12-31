import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { BrowserCompiler, VirtualFileSystem } from '@promptscript/browser-compiler';
import { Compiler } from '@promptscript/compiler';
import {
  BaseFormatter,
  getFormatter,
  type Formatter,
  type FormatterOutput,
} from '@promptscript/formatters';
import type { Program } from '@promptscript/core';
import type { ValidatorTarget } from '@promptscript/validator';
import { afterEach, describe, expect, it } from 'vitest';

type TargetEntry = string | Formatter | { name: string; config: Record<string, unknown> };

interface Result {
  success: boolean;
  files: Map<string, string>;
  errors: string[];
  warnings: string[];
}

interface Options {
  targets?: TargetEntry[];
  requiredGuards?: string[];
  /** The targets of the project, when the compile is only for some of them */
  projectTargets?: ValidatorTarget[];
}

const full = (name: string, config: Record<string, unknown> = {}): TargetEntry => ({
  name,
  config: { version: 'full', ...config },
});

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

/** Compile with both compilers, which have to agree about files and messages. */
async function compile(sources: Record<string, string>, options: Options = {}): Promise<Result> {
  const { targets = [full('claude'), full('cursor')], requiredGuards, projectTargets } = options;
  const validator = { requiredGuards, ...(projectTargets && { targets: projectTargets }) };
  const files = Object.fromEntries(
    Object.entries(sources).map(([name, body]) => [
      name,
      body.startsWith('@meta') ? body : `@meta { id: "t" syntax: "1.8.0" }\n${body}`,
    ])
  );
  const root = await realpath(await mkdtemp(join(tmpdir(), 'prs-only-for-')));
  roots.push(root);
  for (const [name, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), content);
  }
  const node = await new Compiler({
    resolver: { registryPath: join(root, 'registry'), localPath: root, projectRoot: root },
    formatters: targets as never,
    validator,
  }).compile(join(root, 'project.prs'));
  const browser = await new BrowserCompiler({
    fs: new VirtualFileSystem(files),
    formatters: targets as never,
    validator,
  }).compile('project.prs');

  const [first, second] = [node, browser].map((result): Result => ({
    success: result.success,
    files: new Map(
      [...result.outputs].map(([path, output]) => [
        path,
        // Only the Node compiler writes a marker, with an empty line next to it
        output.content
          .replace(/^# promptscript-generated: .*\n/m, '')
          .replace(/^<!-- PromptScript .* -->\n\n/, '')
          .replace(/\n<!-- PromptScript .* -->\n/, ''),
      ])
    ),
    errors: result.errors.map((error) => `${error.code}: ${error.message}`),
    warnings: result.warnings.map((warning) => `${warning.ruleId}: ${warning.message}`),
  })) as [Result, Result];
  expect(second).toEqual(first);
  return first;
}

const allText = ({ files }: Result, prefix: string): string =>
  [...files]
    .filter(([path]) => path.startsWith(prefix))
    .map(([path, content]) => `${path}\n${content}`)
    .join('\n');

const guard = (fields: string, text = 'Guard text.'): string =>
  `{ applyTo: ["a/**"] description: "D" ${fields} content: """${text}""" }`;

describe('onlyFor on an entry', () => {
  it('writes the entry only for the named targets, in every block', async () => {
    const result = await compile({
      'project.prs': `@identity { """You.""" }
@guards { g: ${guard('onlyFor: ["claude"]')} }
@skills { s: { description: "Skill" content: "Skill text." onlyFor: ["claude"] } }
@agents { a: { description: "Agent" content: "Agent text." onlyFor: "claude" } }
@shortcuts { "/c": { description: "Command" prompt: true content: "Command text." onlyFor: ["claude"] } }
@mcpServers { m: { transport: "stdio" command: ["mcp-tool"] onlyFor: ["claude"] } }
@hooks { h: { event: "stop" command: ["hook-tool"] onlyFor: ["claude"] } }`,
    });

    expect(result.errors).toEqual([]);
    const claude = [...result.files].filter(([path]) => /^(?:\.claude|\.mcp|CLAUDE)/.test(path));
    const claudeText = claude.map(([, content]) => content).join('\n');
    const cursorText = `${allText(result, '.cursor')}${allText(result, '.agents')}`;
    for (const text of [
      'Guard text',
      'Skill text',
      'Agent text',
      'Command text',
      'mcp-tool',
      'hook-tool',
    ]) {
      expect(claudeText).toContain(text);
      expect(cursorText).not.toContain(text);
    }
    expect(claudeText).not.toContain('onlyFor');
    expect(result.warnings.filter((warning) => /onlyFor|omit/.test(warning))).toEqual([]);
  });

  it('leaves out the text of a required guard which the target does not get', async () => {
    const result = await compile({
      'project.prs': `@guards {
  main: { applyTo: ["a/**"] requires: ["extra"] content: """Main text.""" }
  extra: { applyTo: ["b/**"] onlyFor: ["claude"] content: """Extra text.""" }
}`,
    });

    expect(allText(result, '.claude')).toContain('Extra text');
    expect(allText(result, '.cursor')).toContain('Main text');
    expect(allText(result, '.cursor')).not.toContain('Extra text');
    expect(result.warnings).toContain(
      'PS051: @guards "main": "extra" in requires is left out for cursor by its onlyFor'
    );
  });
});

describe('onlyFor of several layers', () => {
  const targets = [full('claude'), full('cursor'), full('github')];
  const holders = (result: Result, text = 'Guard text'): string[] =>
    [...result.files]
      .filter(([, content]) => content.includes(text))
      .map(([path]) => path.split('/')[0]!)
      .sort();

  const base = `@guards { g: ${guard('onlyFor: ["claude", "cursor"]')} }`;

  it.each([
    ['@inherit', '@inherit ./base\n@guards { g: { onlyFor: ["github"] } }'],
    ['@extend with a path', '@inherit ./base\n@extend guards.g { onlyFor: ["github"] }'],
    ['@extend of the block', '@inherit ./base\n@extend guards { g: { onlyFor: ["github"] } }'],
    ['@extend with !', '@inherit ./base\n@extend guards.g { onlyFor!: ["github"] }'],
    ['@extend of an import', '@use ./base\n@extend guards.g { onlyFor: ["github"] }'],
    ['@extend of an alias', '@use ./base as b\n@extend b.guards.g { onlyFor: ["github"] }'],
  ])('replaces the list with %s', async (_name, project) => {
    const result = await compile({ 'base.prs': base, 'project.prs': project }, { targets });

    expect(result.errors).toEqual([]);
    expect(holders(result)).toEqual(['.github']);
  });

  it.each([
    ['@inherit', '@inherit ./base\n@guards { g: { description: "Other" } }'],
    ['@extend', '@inherit ./base\n@extend guards.g { description: "Other" }'],
    ['@use', '@use ./base\n@guards { g: { applyTo: ["b/**"] } }'],
  ])('keeps the list of a layer below with %s', async (_name, project) => {
    const result = await compile({ 'base.prs': base, 'project.prs': project }, { targets });

    expect(holders(result)).toEqual(['.claude', '.cursor']);
  });

  it('takes the strongest layer which writes a list, not the one with the description', async () => {
    const result = await compile(
      {
        'base.prs': `@guards { g: ${guard('onlyFor: ["claude"]')} }`,
        'middle.prs': '@inherit ./base\n@guards { g: { onlyFor: ["cursor"] } }',
        'project.prs': '@inherit ./middle\n@guards { g: { description: "Strongest" } }',
      },
      { targets }
    );

    expect(holders(result)).toEqual(['.cursor']);
  });

  it('takes one list of two imports, the one of the import whose values win', async () => {
    const one = `@guards { g: ${guard('onlyFor: ["claude"]').replace('"D"', '"From one"')} }`;
    const two = `@guards { g: ${guard('onlyFor: ["cursor"]').replace('"D"', '"From two"')} }`;
    const result = await compile(
      { 'one.prs': one, 'two.prs': two, 'project.prs': '@use ./one\n@use ./two' },
      { targets }
    );

    const [folder, ...others] = holders(result);
    expect(others).toEqual([]);
    const winner = allText(result, folder!).includes('From one') ? '.claude' : '.cursor';
    expect(folder).toBe(winner);
  });
});

describe('an entry which is a text in one layer', () => {
  const text = (result: Result, prefix: string): string => allText(result, prefix);

  const limited = '@shortcuts { run: { description: "Build" onlyFor: "claude" } }';
  const plain = '@shortcuts { run: "Build all" }';

  it.each([
    ['a text with @inherit', limited, '@inherit ./base\n@shortcuts { run: "Build here" }'],
    ['a text with @extend', limited, '@inherit ./base\n@extend shortcuts { run: "Build here" }'],
    ['a text with !', limited, '@inherit ./base\n@extend shortcuts { run!: "Build here" }'],
    ['a list with @inherit', plain, '@inherit ./base\n@shortcuts { run: { onlyFor: "claude" } }'],
    ['a list with @use', plain, '@use ./base\n@shortcuts { run: { onlyFor: "claude" } }'],
    [
      'a list with @extend',
      plain,
      '@inherit ./base\n@extend shortcuts.run { onlyFor: ["claude"] }',
    ],
    [
      'a list with @extend of the block',
      plain,
      '@use ./base\n@extend shortcuts { run: { onlyFor: ["claude"] } }',
    ],
    [
      'a list with @extend of the list',
      plain,
      '@inherit ./base\n@extend shortcuts.run.onlyFor { - "claude" }',
    ],
  ])('keeps the text and the list when a layer adds %s', async (_name, base, project) => {
    const result = await compile({ 'base.prs': base, 'project.prs': project });

    expect(result.errors).toEqual([]);
    expect(text(result, 'CLAUDE.md')).toContain(base === limited ? 'Build here' : 'Build all');
    expect(text(result, '.cursor')).not.toContain('Build');
  });

  it('keeps the list over three layers', async () => {
    const result = await compile({
      'base.prs': '@shortcuts { run: "Base" }',
      'middle.prs': '@inherit ./base\n@shortcuts { run: { onlyFor: "claude" } }',
      'project.prs': '@inherit ./middle\n@shortcuts { run: "Top" }',
    });

    expect(text(result, 'CLAUDE.md')).toContain('Top');
    expect(text(result, 'CLAUDE.md')).not.toContain('Base');
    expect(text(result, '.cursor')).not.toContain('Top');
  });

  it('names the import whose list limits a text', async () => {
    const result = await compile({
      'shared.prs': '@shortcuts { run: { description: "Build" onlyFor: "claude" } }',
      'project.prs': '@use ./shared\n@shortcuts { run: "Build locally" }',
    });

    expect(text(result, '.cursor')).not.toContain('Build locally');
    expect(result.warnings.join()).toContain('the onlyFor list comes from the import "./shared"');
  });
});

describe('an @extend which writes the list by its path', () => {
  it.each([
    ['a list', 'onlyFor: ["claude"]'],
    ['one name', 'onlyFor: "claude"'],
    ['no list', ''],
  ])('replaces %s', async (_name, fields) => {
    for (const [block, entry] of [
      ['guards', guard(fields, 'Entry text.')],
      ['skills', `{ description: "S" content: "Entry text." ${fields} }`],
    ]) {
      const result = await compile({
        'project.prs': `@${block} { g: ${entry} }\n@extend ${block}.g.onlyFor {\n  - "cursor"\n}`,
      });

      expect(result.errors).toEqual([]);
      expect(allText(result, '.claude')).not.toContain('Entry text');
      expect([...result.files.values()].join()).toContain('Entry text');
    }
  });
});

describe('an entry with a list in other checks', () => {
  it('imports an agent over two ways', async () => {
    const result = await compile({
      'shared.prs':
        '@agents { a: { description: "Agent" content: "Agent text." onlyFor: ["claude"] } }',
      'one.prs': '@use ./shared',
      'two.prs': '@use ./shared',
      'project.prs': '@use ./one\n@use ./two',
    });

    expect(result.errors).toEqual([]);
    expect(allText(result, '.claude')).toContain('Agent text');
    expect(allText(result, '.cursor')).not.toContain('Agent text');
  });

  it('stops a required guard which gets a text and a list in an @extend', async () => {
    const result = await compile(
      {
        'project.prs': `@guards { g: ${guard('')} }\n@extend guards.g { """Extra""" onlyFor: ["claude"] }`,
      },
      { requiredGuards: ['g'] }
    );

    expect(result.errors.join()).toContain('Required guard "g" is not written for: cursor');
  });
});

describe('a composed skill', () => {
  const phase = (fields: string): string =>
    `@skills { phase: { description: "Phase" content: "Phase text." ${fields} } }`;
  const project = (fields: string): string =>
    `@skills {\n  ops: { description: "Ops" content: "Start." ${fields} }\n  @use ./phase\n}`;

  it.each([
    ['is for every target', '', 'every target'],
    ['has another list', 'onlyFor: ["claude", "cursor"]', '"claude", "cursor"'],
  ])('is refused when it %s than its phase', async (_name, fields, named) => {
    const result = await compile({
      'phase.prs': phase('onlyFor: "claude"'),
      'project.prs': project(fields),
    });

    expect(result.success).toBe(false);
    expect(result.files.size).toBe(0);
    expect(result.errors.join()).toContain(
      `The phase "phase" is only for "claude", but the skill "ops" which uses it is for ${named}.`
    );
  });

  it.each([
    ['the same list in another order', '["cursor", "claude"]', 'onlyFor: ["claude", "cursor"]'],
    ['a list which its phase does not have', '["claude"]', ''],
  ])('is written with %s', async (_name, own, ofPhase) => {
    const result = await compile({
      'phase.prs': phase(ofPhase),
      'project.prs': project(`onlyFor: ${own}`),
    });

    expect(result.errors).toEqual([]);
    expect(allText(result, '.claude')).toContain('Phase text');
    expect(allText(result, '.agents').includes('Phase text')).toBe(own.includes('cursor'));
  });

  it('is refused for a phase of a phase too', async () => {
    const result = await compile({
      'inner.prs': '@skills { inner: { description: "I" content: "I." onlyFor: "claude" } }',
      'phase.prs': `@skills {\n  phase: { description: "P" content: "P." }\n  @use ./inner\n}`,
      'project.prs': project(''),
    });

    expect(result.errors.join()).toContain('The phase "inner" is only for "claude"');
  });

  const limited = {
    'phase.prs': phase('onlyFor: "claude"'),
    'base.prs': project('onlyFor: "claude"'),
  };
  const refused =
    'The phase "phase" is only for "claude", but the skill "ops" which uses it is for "cursor".';

  it.each([
    ['the same file', `${project('onlyFor: "claude"')}\n@extend skills.ops { onlyFor: "cursor" }`],
    ['a child', '@inherit ./base\n@extend skills.ops { onlyFor: "cursor" }'],
    ['the list of a child', '@inherit ./base\n@extend skills.ops.onlyFor {\n  - "cursor"\n}'],
    ['a new layer', '@inherit ./base\n@skills { ops: { onlyFor: "cursor" } }'],
    ['an import', '@use ./base\n@extend skills { ops: { onlyFor: ["cursor"] } }'],
  ])('is refused when %s changes its list later', async (_name, source) => {
    const result = await compile({ ...limited, 'project.prs': source });

    expect(result.files.size).toBe(0);
    expect(result.errors).toEqual([expect.stringContaining(refused)]);
  });

  describe.each([
    ['1.7.0', '1.7.0', '1.8.0'],
    ['1.8.0', '1.8.0', '1.8.0'],
    ['1.7.0', '1.7.0', '1.7.0'],
  ])(
    'with a phase of %s and a base of %s in a project of %s',
    (phaseSyntax, baseSyntax, syntax) => {
      const at = (version: string, body: string): string =>
        `@meta { id: "t" syntax: "${version}" }\n${body}`;
      const files = (
        ofPhase: string,
        ofBase: string,
        extension: string
      ): Record<string, string> => ({
        'phase.prs': at(phaseSyntax, phase(ofPhase)),
        'base.prs': at(baseSyntax, project(ofBase)),
        'project.prs': at(syntax, `@inherit ./base\n${extension}`),
      });
      const hasLists = syntax === '1.8.0';

      it.each([
        ['no list', '', '', 'every target'],
        [
          'another list from an @extend',
          '',
          '@extend skills.ops { onlyFor: "cursor" }',
          '"cursor"',
        ],
        ['another list in the base', 'onlyFor: "cursor"', '', '"cursor"'],
      ])('checks a skill with %s', async (_name, ofBase, extension, named) => {
        const result = await compile(files('onlyFor: "claude"', ofBase, extension));

        if (hasLists) {
          expect(result.files.size).toBe(0);
          expect(result.errors).toEqual([
            expect.stringContaining(
              `The phase "phase" is only for "claude", but the skill "ops" which uses it is for ${named}.`
            ),
          ]);
          return;
        }
        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual(
          expect.arrayContaining([expect.stringContaining('PS018: Syntax feature "only-for"')])
        );
        expect(allText(result, '.claude')).toContain('Phase text');
        expect(allText(result, '.agents')).toContain('Phase text');
      });

      it('keeps equal lists', async () => {
        const result = await compile(files('onlyFor: "claude"', 'onlyFor: ["claude"]', ''));

        expect(result.errors).toEqual([]);
        expect(allText(result, '.claude')).toContain('Phase text');
        expect(allText(result, '.agents').includes('Phase text')).toBe(!hasLists);
      });

      it('checks the phase of a phase', async () => {
        const result = await compile({
          ...files('', '', ''),
          'inner.prs': at(
            phaseSyntax,
            '@skills { inner: { description: "I" content: "Inner text." onlyFor: "claude" } }'
          ),
          'phase.prs': at(
            phaseSyntax,
            '@skills {\n  phase: { description: "P" content: "P." }\n  @use ./inner\n}'
          ),
        });

        expect(result.errors).toEqual(
          hasLists
            ? [
                expect.stringContaining(
                  'The phase "inner" is only for "claude", but the skill "phase"'
                ),
              ]
            : []
        );
        expect(allText(result, '.agents').includes('Inner text')).toBe(!hasLists);
      });
    }
  );

  it('is refused as a phase when its own phase has another list', async () => {
    const result = await compile({
      'inner.prs': '@skills { inner: { description: "I" content: "I." onlyFor: "claude" } }',
      'phase.prs':
        '@skills {\n  phase: { description: "P" content: "P." onlyFor: "claude" }\n  @use ./inner\n}' +
        '\n@extend skills.phase { onlyFor: "cursor" }',
      'project.prs': project('onlyFor: "cursor"'),
    });

    expect(result.errors.join()).toContain('The phase "inner" is only for "claude"');
  });

  it('is written when an @extend gives it the list of its phase', async () => {
    const result = await compile({
      ...limited,
      'project.prs': `${project('')}\n@extend skills.ops { onlyFor: "claude" }`,
    });

    expect(result.errors).toEqual([]);
    expect(allText(result, '.claude')).toContain('Phase text');
    expect(allText(result, '.agents')).toBe('');
  });

  it('is written when an @override replaces it without the phase', async () => {
    const result = await compile({
      ...limited,
      'project.prs':
        '@inherit ./base\n@override skills.ops { description: "O" content: "New." onlyFor: "cursor" }',
    });

    expect(result.errors).toEqual([]);
    expect(allText(result, '.agents')).toContain('New.');
    expect([...result.files.values()].join()).not.toContain('Phase text');
  });
});

describe('an @override', () => {
  const base = {
    'base.prs': `@guards { g: ${guard('onlyFor: ["claude"]', 'Old text.')} }
@shortcuts { run: { description: "Old" onlyFor: ["claude", "codex"] } }`,
  };
  const note = (label: string, list: string): string =>
    `PS051: ${label}: an @override drops its onlyFor list ${list}, so every target gets the entry`;

  it.each([
    ['an entry', `@override guards.g ${guard('', 'New text.')}`],
    ['a block', `@override guards { g: ${guard('', 'New text.')} }`],
    [
      'an entry twice',
      `@override guards.g ${guard('')}\n@override guards.g ${guard('', 'New text.')}`,
    ],
  ])('warns when it replaces %s and drops the list', async (_name, source) => {
    const result = await compile({ ...base, 'project.prs': `@inherit ./base\n${source}` });

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([note('@guards "g"', '"claude"')]);
    expect(allText(result, '.cursor')).toContain('New text');
    expect([...result.files.values()].join()).not.toContain('onlyFor');
  });

  it('warns about a text too, also when it is in the middle layer', async () => {
    const middle = '@inherit ./base\n@override shortcuts.run { "New text" }';
    for (const files of [
      { 'project.prs': middle },
      { 'middle.prs': middle, 'project.prs': '@inherit ./middle\n@shortcuts { other: "Other" }' },
      { 'middle.prs': middle, 'project.prs': '@use ./middle' },
    ]) {
      const result = await compile({ ...base, ...files } as Record<string, string>);

      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([note('@shortcuts "run"', '"claude", "codex"')]);
      expect(allText(result, '.cursor')).toContain('New text');
      expect([...result.files.values()].join()).not.toContain('onlyFor');
    }
  });

  it.each([
    ['has a list', `@override guards.g ${guard('onlyFor: ["cursor"]')}`],
    [
      'gets a list later',
      `@override guards.g ${guard('')}\n@extend guards.g { onlyFor: ["cursor"] }`,
    ],
    ['removes the entry', `@override guards { other: ${guard('')} }`],
    ['changes another field', '@override guards.g.content { "New." }'],
  ])('does not warn when it %s', async (_name, source) => {
    const result = await compile({ ...base, 'project.prs': `@inherit ./base\n${source}` });

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('does not warn with an older syntax version', async () => {
    const old = '@meta { id: "t" syntax: "1.7.0" }\n';
    const result = await compile({
      'base.prs': old + base['base.prs'],
      'project.prs': `${old}@inherit ./base\n@override guards.g ${guard('')}`,
    });

    expect(result.errors).toEqual([]);
    expect(result.warnings.join()).not.toContain('@override');
    expect([...result.files.values()].join()).not.toContain('onlyFor');
  });
});

describe('an older syntax version', () => {
  const old = (body: string): string => `@meta { id: "t" syntax: "1.7.0" }\n${body}`;
  const written = (result: Result): string => [...result.files.values()].join('\n');

  it('writes the entry for every target and says which version it needs', async () => {
    const result = await compile({
      'project.prs': old(`@guards { g: ${guard('onlyFor: ["claude"]')} }`),
    });

    expect(allText(result, '.claude')).toContain('Guard text');
    expect(allText(result, '.cursor')).toContain('Guard text');
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([
      expect.stringContaining('PS018: Syntax feature "only-for" requires syntax >= 1.8.0'),
    ]);
  });

  it('composes a skill as before', async () => {
    const result = await compile({
      'phase.prs': old('@skills { phase: { description: "P" content: "P text." onlyFor: "x" } }'),
      'project.prs': old('@skills {\n  ops: { description: "O" content: "O." }\n  @use ./phase\n}'),
    });

    expect(result.errors).toEqual([]);
    expect(allText(result, '.agents')).toContain('P text');
  });

  it('refuses a phase of a file which has the feature', async () => {
    const result = await compile({
      'phase.prs': '@skills { phase: { description: "P" content: "P." onlyFor: "claude" } }',
      'project.prs': old('@skills {\n  ops: { description: "O" content: "O." }\n  @use ./phase\n}'),
    });

    expect(result.errors.join()).toContain('The phase "phase" is only for "claude"');
  });

  it('keeps a shortcut with the name onlyFor', async () => {
    for (const command of ['Build the project', 'claude']) {
      const source = `@shortcuts { onlyFor: "${command}" }`;
      for (const project of [old(source), source]) {
        const result = await compile({ 'project.prs': project });

        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual([]);
        expect(allText(result, 'CLAUDE.md')).toContain(command);
        expect(allText(result, '.cursor')).toContain(command);
      }
    }
  });

  it('writes a hook for every target and says which version it needs', async () => {
    const result = await compile({
      'project.prs': old(
        '@hooks { h: { event: "stop" command: ["hook-tool"] onlyFor: ["claude"] } }'
      ),
    });

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([
      expect.stringContaining('PS018: Syntax feature "only-for" requires syntax >= 1.8.0'),
    ]);
    expect(allText(result, '.claude')).toContain('hook-tool');
    expect(allText(result, '.cursor')).toContain('hook-tool');
    expect(written(result)).not.toContain('onlyFor');
  });

  it('has no data of the resolver in an output', async () => {
    const result = await compile({
      'base.prs': old(`@mcpServers { m: { transport: "stdio" command: ["x"] onlyFor: ["claude"] } }
@shortcuts { run: { description: "Build" onlyFor: "claude" } }`),
      'project.prs': old('@use ./base\n@shortcuts { run: "Build locally" }'),
    });

    expect(result.errors).toEqual([]);
    expect(written(result)).not.toContain('__onlyFor');
    expect(allText(result, '.cursor')).toContain('Build locally');
  });
});

describe('a list which comes from an import', () => {
  const imported = `@guards { g: { onlyFor: ["claude"] } }`;

  it('is named with the import and the targets which lose the guard', async () => {
    const result = await compile({
      'shared.prs': imported,
      'project.prs': `@use ./shared\n@guards { g: ${guard('')} }`,
    });

    expect(allText(result, '.cursor')).not.toContain('Guard text');
    expect(result.warnings).toContain(
      'PS051: @guards "g": the onlyFor list comes from the import "./shared", ' +
        'so these targets do not get the entry: cursor'
    );
  });

  it.each([
    ['the guard is only in the import', `@use ./full`],
    [
      'an @extend writes the list again',
      `@use ./shared\n@guards { g: ${guard('')} }\n@extend guards.g { onlyFor: ["claude"] }`,
    ],
    ['the project inherits the list', `@inherit ./shared\n@guards { g: ${guard('')} }`],
  ])('gives no warning when %s', async (_name, project) => {
    const result = await compile({
      'shared.prs': imported,
      'full.prs': `@guards { g: ${guard('onlyFor: ["claude"]')} }`,
      'project.prs': project,
    });

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});

describe('a sealed onlyFor of a skill', () => {
  const base = (fields: string): string =>
    `@skills { s: { description: "S" content: "Do." ${fields} } }`;

  it.each([
    ['widens it', 'onlyFor: ["claude"] sealed: ["onlyFor"]', '["claude", "cursor"]'],
    ['narrows it', 'onlyFor: ["claude", "cursor"] sealed: true', '["claude"]'],
    ['adds a list to a skill for all', 'sealed: true', '["claude"]'],
  ])('stops a child which %s', async (_name, fields, list) => {
    for (const project of [
      `@inherit ./base\n@extend skills.s { onlyFor: ${list} }`,
      `@inherit ./base\n@skills { s: { onlyFor: ${list} } }`,
    ]) {
      const result = await compile({ 'base.prs': base(fields), 'project.prs': project });

      expect(result.success).toBe(false);
      expect(result.errors.join()).toMatch(/sealed property 'onlyFor'/);
    }
  });
});

describe('a required guard', () => {
  const required = { requiredGuards: ['g'] };

  it('is reported for each target which its list leaves out', async () => {
    const result = await compile(
      { 'project.prs': `@guards { g: ${guard('onlyFor: ["claude"]')} }` },
      { ...required, targets: ['claude', 'cursor', 'windsurf'] }
    );

    expect(result.success).toBe(false);
    expect(result.errors).toEqual([
      'PS004: Required guard "g" is not written for: cursor, windsurf',
    ]);
  });

  it('is reported when a guard which it needs is left out', async () => {
    const result = await compile(
      {
        'project.prs': `@guards {
  g: { applyTo: ["a/**"] requires: ["extra"] content: """Main.""" }
  extra: { applyTo: ["b/**"] onlyFor: ["claude"] content: """Extra.""" }
}`,
      },
      required
    );

    expect(result.errors).toEqual(['PS004: Required guard "extra" is not written for: cursor']);
  });

  it('is reported when the target which writes a shared file is left out', async () => {
    const result = await compile(
      { 'project.prs': `@guards { g: ${guard('onlyFor: ["codex"]')} }` },
      { ...required, targets: ['codex', 'amp'] }
    );

    expect(result.errors).toEqual(['PS004: Required guard "g" is not written for: amp']);
  });

  it('stays when includeAgents leaves out every agent', async () => {
    const result = await compile(
      {
        'project.prs': `@guards { g: ${guard('')} }\n@agents { a: { description: "A" content: "Act." } }`,
      },
      { ...required, targets: [full('claude', { includeAgents: false }), full('cursor')] }
    );

    expect(result.errors).toEqual([]);
    expect(allText(result, '.claude')).toContain('Guard text');
    expect(allText(result, '.claude')).not.toContain('Act.');
  });
});

describe('a file which several targets use', () => {
  const skill = (list: string): string =>
    `@identity { """You.""" }\n@skills { s: { description: "S" content: "Do." onlyFor: ${list} } }`;
  const shared = (result: Result): string[] =>
    result.warnings.filter((warning) => warning.startsWith('PS4001: @'));

  it('names the entry which a target reads although it is left out', async () => {
    const result = await compile(
      { 'project.prs': skill('["codex"]') },
      { targets: ['codex', 'amp'] }
    );

    expect(result.files.has('.agents/skills/s/SKILL.md')).toBe(true);
    expect(shared(result)).toEqual([
      `PS4001: @skills "s" is not for 'amp', but 'amp' reads '.agents/skills/s/SKILL.md' too, ` +
        `which 'codex' writes with the entry.`,
    ]);
  });

  it.each([
    ['has includeSkills: false', full('cursor', { includeSkills: false })],
    ['leaves the skill out', full('cursor', { includeSkills: ['other'] })],
    ['has a version without skills', { name: 'cursor', config: { version: 'standard' } }],
    ['has another folder for its skills', full('cursor', { skillBaseDir: 'own/skills' })],
  ])('names a target which reads the skill although it %s', async (_name, cursor) => {
    const result = await compile(
      { 'project.prs': skill('["codex"]') },
      { targets: ['codex', cursor] }
    );

    expect(shared(result)).toEqual([
      `PS4001: @skills "s" is not for 'cursor', but 'cursor' reads '.agents/skills/s/SKILL.md' too, ` +
        `which 'codex' writes with the entry.`,
    ]);
  });

  it('names Cursor for an AGENTS.md which its version does not write', async () => {
    const source = {
      'project.prs': '@shortcuts { run: { description: "Build" onlyFor: "codex" } }',
    };
    const projectTargets = [{ name: 'codex' }, { name: 'cursor' }];
    for (const options of [
      { targets: [full('codex'), full('cursor')] },
      { targets: [full('codex')], projectTargets },
    ]) {
      const result = await compile(source, options);

      expect(shared(result)).toEqual([
        `PS4001: @shortcuts "run" is not for 'cursor', but 'cursor' reads 'AGENTS.md' too, ` +
          `which 'codex' writes with the entry.`,
      ]);
    }
  });

  it('names a target which is given as a formatter', async () => {
    const source = {
      'project.prs': '@agents { a: { description: "A" content: "Act" onlyFor: "claude" } }',
    };
    for (const grok of [getFormatter('grok'), 'grok']) {
      const result = await compile(source, { targets: [full('claude'), grok] });

      expect(shared(result)).toEqual([
        expect.stringContaining(`'grok' reads '.claude/agents/a.md' too`),
      ]);
    }
  });

  it('stops a required guard which a compiled target outside the project does not get', async () => {
    const source = { 'project.prs': `@guards { g: ${guard('onlyFor: "claude"')} }` };
    const options = { targets: [full('cursor')], projectTargets: [{ name: 'claude' }] };
    const result = await compile(source, { ...options, requiredGuards: ['g'] });

    expect(result.errors).toEqual(['PS004: Required guard "g" is not written for: cursor']);
    const open = { 'project.prs': `@guards { g: ${guard('')} }` };
    const allowed = await compile(open, { ...options, requiredGuards: ['g'] });
    expect([allowed.errors, allowed.warnings]).toEqual([[], []]);
  });

  it('names a target of the project which is not compiled now', async () => {
    const projectTargets = [{ name: 'codex' }, { name: 'cursor' }, { name: 'claude' }];
    const result = await compile(
      { 'project.prs': skill('["codex", "claude"]') },
      { targets: ['codex'], projectTargets }
    );

    expect(shared(result)).toEqual([expect.stringContaining(`but 'cursor' reads '.agents/`)]);
  });

  it('never gives the entry to the formatter of a target which it is not for', async () => {
    class Remembering extends BaseFormatter {
      readonly name = 'own';
      readonly outputPath = 'OWN.md';
      readonly description = 'Own';
      readonly defaultConvention = 'markdown';
      private seen = '';
      format(ast: Program): FormatterOutput {
        this.seen += JSON.stringify(ast.blocks);
        return {
          path: this.outputPath,
          content: this.seen,
          additionalFiles: [{ path: 'AGENTS.md', content: 'Own' }],
        };
      }
    }
    const files = {
      'project.prs': `@meta { id: "t" syntax: "1.8.0" }\n@shortcuts { "/c": { description: "Secret" onlyFor: ["codex"] } }`,
    };
    const root = await realpath(await mkdtemp(join(tmpdir(), 'prs-only-for-')));
    roots.push(root);
    await writeFile(join(root, 'project.prs'), files['project.prs']);
    for (const formatter of [Remembering, new Remembering()]) {
      const formatters = [formatter, 'codex'] as never;
      const node = new Compiler({
        resolver: { registryPath: join(root, 'registry'), localPath: root, projectRoot: root },
        formatters,
      });
      const browser = new BrowserCompiler({ fs: new VirtualFileSystem(files), formatters });
      for (const run of [
        () => node.compile(join(root, 'project.prs')),
        () => browser.compile('project.prs'),
      ]) {
        const [first, second] = [await run(), await run()];

        for (const { outputs, warnings } of [first, second]) {
          expect(outputs.get('AGENTS.md')?.content).toContain('Secret');
          expect(outputs.get('OWN.md')?.content).not.toContain('Secret');
          expect(warnings.map(({ message }) => message).join()).toContain(
            `is not for 'own', but 'own' reads 'AGENTS.md' too`
          );
        }
      }
    }
  });

  it('names the entry which a target loses because another one writes the file', async () => {
    const project = `@identity { """You.""" }\n@shortcuts { "/c": { description: "Command text" content: "Do." onlyFor: ["codex"] } }`;
    const result = await compile({ 'project.prs': project }, { targets: ['codex', 'factory'] });

    expect(result.files.get('AGENTS.md')).not.toContain('Command text');
    expect(shared(result)).toEqual([
      `PS4001: @shortcuts "/c" is for 'codex', but 'factory' writes 'AGENTS.md' ` +
        `and its onlyFor leaves 'factory' out. So 'codex' does not get it.`,
    ]);
  });

  it('names the owner of the file by its rank, not the last target', async () => {
    const project = `@identity { """You.""" }\n@shortcuts { "/c": { description: "Command text" content: "Do." onlyFor: ["codex"] } }`;
    const result = await compile({ 'project.prs': project }, { targets: ['factory', 'codex'] });

    expect(result.files.get('AGENTS.md')).not.toContain('Command text');
    expect(shared(result)).toEqual([expect.stringContaining(`but 'factory' writes 'AGENTS.md'`)]);
  });

  it.each([
    ['all targets of the file are named', '["codex", "amp"]', ['codex', 'amp']],
    ['the targets use other files', '["codex"]', ['codex', 'claude']],
  ])('gives no warning when %s', async (_name, list, targets) => {
    const result = await compile({ 'project.prs': skill(list) }, { targets });

    expect(shared(result)).toEqual([]);
  });
});

describe('a wrong onlyFor', () => {
  const messages = async (fields: string, targets?: TargetEntry[]): Promise<string[]> => {
    const result = await compile(
      { 'project.prs': `@agents { a: { description: "A" content: "Act." ${fields} } }` },
      { targets }
    );
    return [...result.errors, ...result.warnings];
  };

  it.each([
    ['an unknown name', 'onlyFor: ["cluade"]', 'unknown target "cluade" in onlyFor'],
    ['an empty list', 'onlyFor: []', 'onlyFor must name at least one target'],
    ['a value which is no name', 'onlyFor: [1, "claude"]', 'onlyFor must name at least one target'],
    [
      'a list inside an override',
      'targets: { claude: { onlyFor: ["claude"] } }',
      'targets.claude can not contain onlyFor',
    ],
  ])('is an error for %s', async (_name, fields, message) => {
    expect(await messages(fields)).toContain(`PS051: @agents "a": ${message}`);
  });

  it('is an error next to the entries of a block', async () => {
    const result = await compile({ 'project.prs': '@guards { onlyFor: ["claude"] }' });

    expect(result.errors).toContain(
      'PS051: @guards: onlyFor belongs into an entry, not into the block'
    );
  });

  it('warns about an entry which no configured target gets', async () => {
    expect(await messages('onlyFor: ["codex"]')).toEqual([
      'PS051: @agents "a": no configured target gets this entry, onlyFor names "codex"',
    ]);
  });

  it('warns about an override and a filter for a target which is left out', async () => {
    const targets = ['claude', { name: 'cursor', config: { includeAgents: ['a'] } }];

    expect(
      await messages('onlyFor: ["claude"] targets: { cursor: { model: "x" } }', targets)
    ).toEqual([
      'PS051: @agents "a": targets.cursor has no effect, onlyFor leaves cursor out',
      'PS051: @agents "a": includeAgents of cursor names it, but onlyFor leaves cursor out',
    ]);
  });

  it('needs syntax 1.8.0', async () => {
    const result = await compile({
      'project.prs': `@meta { id: "t" syntax: "1.7.0" }\n@guards { g: ${guard('onlyFor: ["claude"]')} }`,
    });

    expect(result.warnings.join()).toContain(
      'PS018: Syntax feature "only-for" requires syntax >= 1.8.0'
    );
  });
});
