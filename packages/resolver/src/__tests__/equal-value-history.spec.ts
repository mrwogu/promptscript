/**
 * Two files can set a field to the same value. The history names the one whose value is used: a
 * change there changes the result, and a change in the other file does not.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Resolver, type ResolvedAST } from '../resolver.js';

type Files = Record<string, string>;

let root: string;
let projects = 0;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'promptscript-equal-value-'));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

async function resolveProject(files: Files): Promise<ResolvedAST> {
  const directory = join(root, `p${projects++}`);
  mkdirSync(directory);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(directory, name), text);
  const resolver = new Resolver({ registryPath: join(directory, 'r'), localPath: directory });
  const resolved = await resolver.resolve(join(directory, 'main.prs'));
  expect(resolved.errors).toEqual([]);
  return resolved;
}

/** The values of a project, without their places and the data of the resolver. */
const valuesOf = ({ canonicalAst }: ResolvedAST): string =>
  JSON.stringify(
    canonicalAst!.blocks.map(({ name, content }) => [name, content]),
    (key, value: unknown) => (key === 'loc' || key.startsWith('__') ? undefined : value)
  );

/** The file which the history names for a value, and the files which change the result. */
async function namedAndUsed(
  files: Files,
  path: string,
  [value, other]: readonly [string, string]
): Promise<{ named: string; used: string[]; last: string }> {
  const write = (changed?: string): Files =>
    Object.fromEntries(
      Object.entries(files).map(([name, text]) => [
        name,
        text.replaceAll('$', () => (name === changed ? other : value)),
      ])
    );
  const resolved = await resolveProject(write());
  const before = valuesOf(resolved);
  const used: string[] = [];
  for (const name of Object.keys(files).filter((file) => files[file]!.includes('$'))) {
    if (valuesOf(await resolveProject(write(name))) !== before) used.push(name);
  }
  const { source, history } = resolved.provenance.entries.find((entry) => entry.path === path)!;
  return {
    named: basename(source.file),
    used,
    last: basename(history.at(-1)!.source.file),
  };
}

/** The block with the value at `$`, the path of the value, and two values. */
const KINDS: Record<string, [string, string, [string, string]]> = {
  'a text': ['@standards { n: $ }', 'standards.n', ['"a"', '"b"']],
  'a text block': ['@standards { n: $ }', 'standards.n', ['"""a"""', '"""b"""']],
  'a number': ['@standards { n: $ }', 'standards.n', ['1', '2']],
  zero: ['@standards { n: $ }', 'standards.n', ['0', '1']],
  false: ['@standards { n: $ }', 'standards.n', ['false', 'true']],
  'a map': ['@standards { m: $ }', 'standards.m', ['{ n: 1 }', '{ n: 2 }']],
  'a field of a map': ['@standards { m: { d: { n: $ } } }', 'standards.m.d.n', ['1', '2']],
  'a field next to entries': ['@standards {\n- "x"\nn: $\n}', 'standards.n', ['1', '2']],
  'a field next to a text': ['@standards {\n"""t"""\nn: $\n}', 'standards.n', ['1', '2']],
  'a shortcut': ['@shortcuts { "/s": $ }', 'shortcuts./s', ['"a"', '"b"']],
};

/** Fields of skills. Two equal skills of `@use` are one skill, and a change of one is an error. */
const SKILL_KINDS: typeof KINDS = {
  'a field of a skill': [
    '@skills { s: { description: "d" content: "c" model: $ } }',
    'skills.s.model',
    ['"a"', '"b"'],
  ],
  'the content of a skill': [
    '@skills { s: { description: "d" content: $ } }',
    'skills.s.content',
    ['"""a"""', '"""b"""'],
  ],
};

const LISTS: typeof KINDS = {
  'a list': ['@standards { l: $ }', 'standards.l', ['["a"]', '["b"]']],
  'an item of a list': ['@standards { l: [$] }', 'standards.l[0]', ['"a"', '"b"']],
  'an entry of a block': ['@standards {\n- $\n}', 'standards[0]', ['"a"', '"b"']],
  'a field of an item': ['@standards { l: [{ n: $ }] }', 'standards.l[0].n', ['1', '2']],
};

const SYNTAXES = ['1.0.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0'];

/** The files of a project, with the block in place of `X`. */
function filesOf(shape: Files, block: string, syntaxOf: (name: string) => string): Files {
  return Object.fromEntries(
    Object.entries(shape).map(([name, text]) => [
      name,
      `@meta { id: "t" syntax: "${syntaxOf(name)}" }\n${text.replace('X', () => block)}\n`,
    ])
  );
}

const SHAPES: Record<string, Files> = {
  'a block after @use': { 'main.prs': '@use ./base\nX', 'base.prs': 'X' },
  'a block before @use': { 'main.prs': 'X\n@use ./base', 'base.prs': 'X' },
  'a block and @use with an alias': { 'main.prs': '@use ./base as b\nX', 'base.prs': 'X' },
  'two imports': {
    'main.prs': '@use ./base\n@use ./more\nX',
    'base.prs': 'X',
    'more.prs': 'X',
  },
  'an import of an import': {
    'main.prs': '@use ./base\n@use ./more',
    'base.prs': 'X',
    'more.prs': '@use ./deep\nX',
    'deep.prs': 'X',
  },
};
const INHERITED: Record<string, Files> = {
  'a block after @inherit': { 'main.prs': '@inherit ./base\nX', 'base.prs': 'X' },
  'a block before @inherit': { 'main.prs': 'X\n@inherit ./base', 'base.prs': 'X' },
};

const casesOf = (shapes: Record<string, Files>, kinds: typeof KINDS): [string, string, Files][] =>
  Object.keys(kinds).flatMap((kind) =>
    Object.entries(shapes).map(([name, files]): [string, string, Files] => [kind, name, files])
  );

describe('the history of a value which two files have', () => {
  it.each([...casesOf({ ...SHAPES, ...INHERITED }, KINDS), ...casesOf(INHERITED, SKILL_KINDS)])(
    'should name the file whose value is used: %s, %s',
    async (kind, _shape, files) => {
      const [block, path, values] = { ...KINDS, ...SKILL_KINDS }[kind]!;

      for (const syntax of SYNTAXES) {
        const { named, used, last } = await namedAndUsed(
          filesOf(files, block, () => syntax),
          path,
          values
        );

        expect({ syntax, used, last }).toEqual({ syntax, used: [named], last: named });
      }
    }
  );

  it.each([
    ['1.6.0', '1.4.0', 'deep.prs'],
    ['1.6.0', '1.5.0', 'base.prs'],
    ['1.4.0', '1.6.0', 'base.prs'],
  ])(
    'should name the file whose value is used: main file with %s, its parent with %s',
    async (syntax, parentSyntax, expected) => {
      const files = filesOf(
        { 'main.prs': '@inherit ./base', 'base.prs': '@use ./deep\nX', 'deep.prs': 'X' },
        '@standards { n: $ }',
        (name) => (name === 'main.prs' ? syntax : parentSyntax)
      );

      const { named, used, last } = await namedAndUsed(files, 'standards.n', ['1', '2']);

      expect({ named, used, last }).toEqual({ named: expected, used: [expected], last: expected });
    }
  );

  it.each(casesOf({ 'a block after @use': SHAPES['a block after @use']! }, LISTS))(
    'should name a file whose value is used when both are: %s, %s',
    async (kind, _shape, files) => {
      const [block, path, values] = LISTS[kind]!;

      for (const syntax of SYNTAXES) {
        const { named, used } = await namedAndUsed(
          filesOf(files, block, () => syntax),
          path,
          values
        );

        expect({ syntax, used }).toEqual({ syntax, used: ['main.prs', 'base.prs'] });
        expect(used).toContain(named);
      }
    }
  );

  it.each(SYNTAXES)('should be the one of other values too, syntax %s', async (syntax) => {
    const steps = async (own: string): Promise<string[]> => {
      const { provenance } = await resolveProject({
        'main.prs': `@meta { id: "t" syntax: "${syntax}" }\n@standards { n: ${own} }\n@use ./base\n`,
        'base.prs': `@meta { id: "t" syntax: "${syntax}" }\n@standards { n: 1 }\n`,
      });
      return provenance.entries
        .find(({ path }) => path === 'standards.n')!
        .history.map(({ operation, source }) => `${operation} ${basename(source.file)}`);
    };

    expect(await steps('1')).toEqual(await steps('2'));
  });

  it('should keep the place in the AST and the contributions in the local file', async () => {
    const { canonicalAst, contributions } = await resolveProject(
      filesOf(SHAPES['a block after @use']!, '@standards { n: 1 }', () => '1.4.0')
    );

    const [field] = canonicalAst!.blocks[0]!.body.entries;
    const entry = contributions!.entries.find(({ path }) => path === 'standards.n')!;
    expect([field!.loc, entry.source].map(({ file }) => basename(file))).toEqual([
      'main.prs',
      'main.prs',
    ]);
  });

  it('should keep the first one of two equal skills', async () => {
    const skill = '@skills { s: { description: "d" content: "c" } }';
    const { provenance } = await resolveProject(
      filesOf(SHAPES['a block before @use']!, skill, () => '1.6.0')
    );

    const entry = provenance.entries.find(({ path }) => path === 'skills.s.description')!;
    expect(basename(entry.source.file)).toBe('main.prs');
  });
});

describe('the history of agents from an import with an alias', () => {
  const agent = (description: string): string =>
    `@agents { reviewer: { description: "${description}" content: "c" tools: ["Read"] } }`;

  /** The file of each value, and the steps which lead to it. */
  async function historyOf(syntax: string, shape: Files): Promise<Record<string, string[]>> {
    const { provenance } = await resolveProject(filesOf(shape, '', () => syntax));
    return Object.fromEntries(
      provenance.entries.map(({ path, source, history }) => [
        path,
        [source, ...history.map((step) => step.source)].map(({ file }) => basename(file)),
      ])
    );
  }

  const cases = SYNTAXES.flatMap((syntax) =>
    ['same', 'other'].flatMap((description) =>
      [true, false].map((isFirst) => ({ syntax, description, isFirst }))
    )
  );

  it.each(cases)(
    'should not mix them with the local ones: $syntax, $description value, declared first: $isFirst',
    async ({ syntax, description, isFirst }) => {
      const [own, use] = [agent('same'), '@use ./base as team'];

      const history = await historyOf(syntax, {
        'main.prs': (isFirst ? [own, use] : [use, own]).join('\n'),
        'base.prs': agent(description),
      });

      for (const path of ['reviewer', 'reviewer.description', 'reviewer.tools[0]']) {
        expect(history[`agents.${path}`]).toEqual(['main.prs', 'main.prs']);
        expect(history[`agents.team.${path}`]).toEqual(['base.prs', 'main.prs', 'base.prs']);
      }
    }
  );

  const override = '@override agents.reviewer { description: "o" content: "c" }';

  it.each(
    SYNTAXES.flatMap((syntax) =>
      [
        ['@use ./mid as team', 'agents.team.reviewer', '@use ./base'],
        ['@use ./mid', 'agents.reviewer', '@use ./base'],
        ['@use ./mid as team', 'agents.team.core.reviewer', '@use ./base as core'],
      ].map(([use, path, inner]) => ({ syntax, use: use!, path: path!, inner: inner! }))
    )
  )(
    'should name a value taken away like its entry: $syntax, $path',
    async ({ syntax, use, path, inner }) => {
      const target = inner.endsWith('core')
        ? override.replace('agents.reviewer', 'agents.core.reviewer')
        : override;
      const { provenance } = await resolveProject(
        filesOf(
          { 'main.prs': use, 'mid.prs': `${inner}\n${target}`, 'base.prs': agent('base') },
          '',
          () => syntax
        )
      );

      const entry = provenance.entries.find((candidate) => candidate.path === path)!;
      expect(entry.history.flatMap(({ removed }) => (removed ? [removed.path] : []))).toEqual([
        `${path}.tools`,
      ]);
    }
  );

  it.each(SYNTAXES)('should follow each alias on the way, syntax %s', async (syntax) => {
    const history = await historyOf(syntax, {
      'main.prs': `${agent('same')}\n@use ./mid as team`,
      'mid.prs': `${agent('same')}\n@use ./base as core`,
      'base.prs': agent('same'),
    });

    expect(history['agents.reviewer.description']?.[0]).toBe('main.prs');
    expect(history['agents.team.reviewer.description']?.[0]).toBe('mid.prs');
    expect(history['agents.team.core.reviewer.description']?.[0]).toBe('base.prs');
  });
});
