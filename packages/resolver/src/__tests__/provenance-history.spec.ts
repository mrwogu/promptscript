import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ObjectContent, ProvenanceEntry, SourceLocation } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const BASE = `@standards {
  testing: ["Use Jest", "Cover 80%"]
  code: ["Strict mode"]
  style: "tabs"
}
`;
const MID = '@standards { code: ["From mid"] }\n';

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'prs-provenance-'));
});
afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

const place = ({ file, line }: SourceLocation): string => `${basename(file)}:${line}`;

/** The file, the line and the column of an entry. */
const exact = (entry: ProvenanceEntry | undefined): string | undefined =>
  entry && `${place(entry.source)}:${entry.source.column}`;

/** The steps of an entry as short texts. */
function steps(entry: ProvenanceEntry | undefined): string[] | undefined {
  return entry?.history.map(({ operation, action, source, removed }) =>
    [
      `${operation} ${action} ${place(source)}`,
      ...(removed ? [`${removed.path} ${place(removed.source)}`] : []),
    ].join(' - ')
  );
}

/** Resolve `project.prs`. The entries are by path, the block of a file begins at line 2. */
async function resolveEntries(
  files: Record<string, string>,
  syntax = '1.6.0'
): Promise<Map<string, ProvenanceEntry>> {
  for (const [name, content] of Object.entries(files)) {
    const text = name.endsWith('.prs')
      ? `@meta { id: "t" syntax: "${syntax}" }\n${content}`
      : content;
    writeFileSync(join(directory, name), text);
  }
  const resolver = new Resolver({ registryPath: join(directory, 'r'), localPath: directory });
  const { errors, provenance } = await resolver.resolve(join(directory, 'project.prs'));
  expect(errors).toEqual([]);
  return new Map(provenance.entries.map((entry) => [entry.path, entry]));
}

describe('an @extend which replaces one of its fields', () => {
  it.each(['1.4.0', '1.6.0'])('marks only this field, syntax %s', async (syntax) => {
    const entries = await resolveEntries(
      {
        'base.prs': BASE,
        'project.prs':
          '@inherit ./base\n@extend standards {\ntesting!: ["Use Vitest"]\ncode: ["No any"]\n}\n',
      },
      syntax
    );

    expect(steps(entries.get('standards'))).toContain('extend merged project.prs:3');
    expect(steps(entries.get('standards.testing'))).toContain('extend replaced project.prs:4');
    expect(steps(entries.get('standards.testing[0]'))).toContain('extend replaced project.prs:4');
    expect(steps(entries.get('standards.code'))).toContain('extend appended project.prs:5');
    expect(steps(entries.get('standards.code[1]'))).toContain('extend appended project.prs:5');
    expect(entries.get('standards.code')?.history.at(-1)?.strategy).toBe('merge');
  });
});

describe('the history of a list item', () => {
  it.each(['1.4.0', '1.6.0'])('follows it to its new index, syntax %s', async (syntax) => {
    const entries = await resolveEntries(
      { 'base.prs': BASE, 'mid.prs': MID, 'project.prs': '@inherit ./base\n@use ./mid\n' },
      syntax
    );

    const code = [0, 1].map((index) => entries.get(`standards.code[${index}]`)!);
    for (const entry of code) {
      const file = basename(entry.source.file);
      const isBase = file === 'base.prs';
      expect(steps(entry)).toEqual([
        `${isBase ? 'inherit' : 'use'} selected project.prs:${isBase ? 2 : 3}`,
        `declaration selected ${file}:${isBase ? 4 : 2}`,
      ]);
    }
    expect(code.map(({ source }) => basename(source.file)).sort()).toEqual(['base.prs', 'mid.prs']);
  });

  it('keeps the step of an @extend when a later import moves the item', async () => {
    const entries = await resolveEntries({
      'mid.prs': MID,
      'project.prs':
        '@standards { code: ["own"] }\n@extend standards { code: ["added"] }\n@use ./mid\n',
    });

    const added = [...entries.values()].filter(
      ({ path, source }) => path.startsWith('standards.code[') && place(source) === 'project.prs:3'
    );
    expect(added).toHaveLength(1);
    expect(steps(added[0])).toContain('extend appended project.prs:3');
    const extended = [...entries.values()].filter(
      (entry) =>
        entry.path.startsWith('standards.code[') &&
        steps(entry)!.some((step) => step.startsWith('extend'))
    );
    expect(extended).toEqual(added);
  });

  it('names both files for a text which both have', async () => {
    const entries = await resolveEntries({
      'base.prs': '@standards { code: ["both", "other"] }\n',
      'mid.prs': '@standards { code: ["mid", "both"] }\n',
      'project.prs': '@inherit ./base\n@use ./mid\n',
    });

    const items = [0, 1, 2].map((index) => entries.get(`standards.code[${index}]`));
    expect(items.map(exact)).toEqual(['mid.prs:2:21', 'mid.prs:2:28', 'base.prs:2:29']);
    const [base, mid] = [
      ['inherit selected project.prs:2', 'declaration selected base.prs:2'],
      ['use selected project.prs:3', 'declaration selected mid.prs:2'],
    ];
    expect(items.map(steps)).toEqual([mid, [...base!, ...mid!], base]);
  });

  it('is new when the text was changed', async () => {
    const entries = await resolveEntries({
      'base.prs': BASE,
      'project.prs': '@inherit ./base\n@override standards.code {\n- "Strictest mode"\n}\n',
    });

    expect(steps(entries.get('standards.code[0]'))).toEqual([
      'declaration selected project.prs:4',
      'override replaced project.prs:4',
    ]);
    expect(steps(entries.get('standards.code'))).toContain(
      'override removed project.prs:3 - standards.code[0] base.prs:4'
    );
  });

  it('stays with a map of which a field was changed', async () => {
    const entries = await resolveEntries({
      'base.prs': '@standards {\nitems: [{ q: "Q", k: "old" }, { q: "gone", k: "g" }]\n}\n',
      'project.prs':
        '@inherit ./base\n@override standards {\nitems: [{ q: "New", k: "n" }, { q: "Q", k: "old" }]\n}\n',
    });

    expect(steps(entries.get('standards.items[1]'))).toEqual([
      'inherit selected project.prs:2',
      'declaration selected base.prs:3',
      'declaration selected project.prs:4',
      'override replaced project.prs:4',
    ]);
    expect(steps(entries.get('standards.items[0]'))).toEqual([
      'declaration selected project.prs:4',
      'override replaced project.prs:4',
    ]);
    expect(steps(entries.get('standards.items'))?.at(-1)).toBe(
      'override removed project.prs:4 - standards.items[1] base.prs:3'
    );
  });

  it('belongs to the import which brought it', async () => {
    const entries = await resolveEntries({
      'base.prs': '@identity { """i""" }\n@standards { code: ["c"] }\n',
      'project.prs':
        '@use ./base(only: ["identity"]) as a\n@use ./base(only: ["standards"]) as b\n',
    });

    const aliases = (path: string): unknown =>
      entries
        .get(path)
        ?.history.filter(({ operation }) => operation === 'use')
        .map(({ alias }) => alias);
    expect(aliases('identity')).toEqual(['a']);
    expect(aliases('standards')).toEqual(['b']);
    expect(aliases('standards.code[0]')).toEqual(['b']);
  });
});

describe('a removed step', () => {
  it.each(['1.4.0', '1.6.0'])('names what `!` took away, syntax %s', async (syntax) => {
    const entries = await resolveEntries(
      {
        'base.prs': BASE,
        'project.prs':
          '@inherit ./base\n@extend standards {\ntesting!: ["Cover 80%", "Use Vitest"]\n}\n',
      },
      syntax
    );

    expect(steps(entries.get('standards.testing'))?.slice(-2)).toEqual([
      'extend replaced project.prs:4',
      'extend removed project.prs:4 - standards.testing[0] base.prs:3',
    ]);
  });

  it('names the fields which an @override does not write again', async () => {
    const entries = await resolveEntries({
      'base.prs': BASE,
      'project.prs': '@inherit ./base\n@override standards {\nstyle: "spaces"\n}\n',
    });

    expect(steps(entries.get('standards'))?.slice(-2)).toEqual([
      'override removed project.prs:3 - standards.testing base.prs:3',
      'override removed project.prs:3 - standards.code base.prs:4',
    ]);
  });

  it('names a reference which a skill takes out with `!`', async () => {
    const entries = await resolveEntries({
      'a.md': 'a',
      'b.md': 'b',
      'base.prs': '@skills {\ns: { description: "d" references: ["./a.md", "./b.md"] }\n}\n',
      'project.prs': '@inherit ./base\n@extend skills.s {\nreferences: ["!./a.md"]\n}\n',
    });

    expect(steps(entries.get('skills.s.references'))?.at(-1)).toBe(
      'extend removed project.prs:4 - skills.s.references[0] base.prs:3'
    );
    const kept = entries.get('skills.s.references[0]')!;
    expect(steps(kept)).toEqual([
      'inherit selected project.prs:2',
      'declaration selected base.prs:3',
    ]);
    expect(kept.source.column).toBe(46);
  });

  it.each(['1.4.0', '1.6.0'])('names what a block replaces, syntax %s', async (syntax) => {
    const entries = await resolveEntries(
      {
        'base.prs': BASE,
        'project.prs': '@inherit ./base\n@standards {\ncode: "none"\n}\n',
      },
      syntax
    );

    expect(steps(entries.get('standards.code'))?.at(-1)).toBe(
      'declaration removed project.prs:4 - standards.code[0] base.prs:4'
    );
  });

  it('is not there for an equal text which the list has once after a merge', async () => {
    const entries = await resolveEntries({
      'base.prs': '@standards { code: ["x", "a", "a"] }\n',
      'project.prs': '@inherit ./base\n@override standards.code {\n- "a"\n}\n',
    });

    expect(steps(entries.get('standards.code'))).toEqual([
      'inherit selected project.prs:2',
      'declaration selected base.prs:2',
      'override replaced project.prs:3',
      'override removed project.prs:3 - standards.code[0] base.prs:2',
    ]);
    expect(exact(entries.get('standards.code[0]'))).toBe('project.prs:4:1');
  });

  it('is there for a reference which another one replaces', async () => {
    const entries = await resolveEntries({
      'a.md': 'a',
      'b.md': 'b',
      'c.md': 'c',
      'base.prs': '@skills {\ns: { description: "d" references: ["./a.md", "./b.md"] }\n}\n',
      'project.prs': '@inherit ./base\n@extend skills.s {\nreferences: ["!./a.md", "./c.md"]\n}\n',
    });

    expect(exact(entries.get('skills.s.references[0]'))).toBe('base.prs:3:46');
    expect(steps(entries.get('skills.s.references[0]'))).toEqual([
      'inherit selected project.prs:2',
      'declaration selected base.prs:3',
    ]);
    expect(exact(entries.get('skills.s.references[1]'))).toBe('project.prs:4:25');
  });
});

describe('the source after an @override', () => {
  it('is the statement', async () => {
    const files = {
      'base.prs': BASE,
      'mid.prs': '@inherit ./base\n@override standards.style { "spaces" }\n',
      'project.prs': '@inherit ./mid\n',
    };
    const entries = await resolveEntries(files);

    expect(place(entries.get('standards.style')!.source)).toBe('mid.prs:3');
    expect(steps(entries.get('standards.style'))?.at(-1)).toBe('override replaced mid.prs:3');
  });
});

describe('the declaration of a value', () => {
  it('stays after an @override in the same file', async () => {
    const entries = await resolveEntries({
      'project.prs': '@standards { style: "old" }\n@override standards.style { "new" }\n',
    });

    const { source, history } = entries.get('standards.style')!;
    expect(steps(entries.get('standards.style'))).toEqual([
      'declaration selected project.prs:2',
      'override replaced project.prs:3',
    ]);
    expect([source.column, ...history.map((step) => step.source.column)]).toEqual([29, 14, 29]);
  });

  it('stays after a SKILL.md gave another value', async () => {
    mkdirSync(join(directory, 'skills/s'), { recursive: true });
    const entries = await resolveEntries({
      'skills/s/SKILL.md': '---\nname: s\ndescription: d\n---\n\nBODY\n',
      'project.prs': '@skills { s: { description: "d" content: "own" } }\n',
    });

    expect(place(entries.get('skills.s.content')!.source)).toBe('SKILL.md:6');
    expect(steps(entries.get('skills.s.content'))).toEqual([
      'declaration selected project.prs:2',
      'declaration replaced SKILL.md:6',
    ]);
  });

  it('is the only step of a text above an extended one', async () => {
    const entries = await resolveEntries({
      'project.prs': '@identity { """one""" }\n@extend identity { """two""" }\n',
    });

    expect(steps(entries.get('identity.text[0]'))).toEqual(['declaration selected project.prs:2']);
    expect(steps(entries.get('identity.text[1]'))).toEqual([
      'declaration selected project.prs:3',
      'extend merged project.prs:3',
    ]);
  });
});

describe('the steps of a history', () => {
  it.each(['1.4.0', '1.6.0'])(
    'have the place of the block below a later @extend, syntax %s',
    async (syntax) => {
      const entries = await resolveEntries(
        {
          'project.prs': '@standards {\ncode: ["own"]\n}\n@extend standards { code: ["more"] }\n',
        },
        syntax
      );

      expect(steps(entries.get('standards.code'))).toEqual([
        'declaration selected project.prs:3',
        'extend appended project.prs:5',
      ]);
      expect(place(entries.get('standards.code')!.source)).toBe('project.prs:5');
    }
  );

  it('are in the order of the statements', async () => {
    const entries = await resolveEntries({
      'base.prs': BASE,
      'mid.prs': MID,
      'project.prs': `@inherit ./base
@extend standards { code: ["first"] }
@use ./mid
@standards { code: ["own"] }
@extend standards { code: ["last"] }
`,
    });

    const lines = entries
      .get('standards.code')!
      .history.map((step) => (step.chain[0]?.source ?? step.source).line);
    expect(new Set(lines)).toEqual(new Set([2, 3, 4, 5, 6]));
    expect(lines).toEqual([...lines].sort((left, right) => left - right));
  });
});

describe('the targets of an entry', () => {
  it('belong to the file whose list is left after a merge', async () => {
    const files = {
      'base.prs': '@guards { g: { applyTo: ["a"] content: "x" onlyFor: ["claude"] } }\n',
      'project.prs': '@inherit ./base\n@guards { g: { onlyFor: ["cursor"] } }\n',
    };
    const entries = await resolveEntries(files, '1.8.0');

    expect(place(entries.get('guards.g.onlyFor[0]')!.source)).toBe('project.prs:3');
    expect(steps(entries.get('guards.g.onlyFor'))?.at(-1)).toBe(
      'declaration removed project.prs:3 - guards.g.onlyFor[0] base.prs:2'
    );
    expect([...entries.keys()].filter((path) => path.includes('__'))).toEqual([]);
  });

  it.each([
    ['@extend guards.g { onlyFor: ["cursor"] }'],
    ['@extend guards { g: { onlyFor: ["cursor"] } }'],
    ['@extend guards.g.onlyFor {\n- "cursor"\n}'],
  ])('are replaced by an @extend: %s', async (statement) => {
    const files = {
      'base.prs': '@guards { g: { applyTo: ["a"] content: "x" onlyFor: ["claude"] } }\n',
      'project.prs': `@inherit ./base\n${statement}\n`,
    };
    const entries = await resolveEntries(files, '1.8.0');

    const step = entries.get('guards.g.onlyFor')!.history.find(({ operation, action }) => {
      return operation === 'extend' && action !== 'removed';
    });
    expect(step).toMatchObject({ action: 'replaced', strategy: 'replace' });
    expect(entries.has('guards.g.onlyFor[1]')).toBe(false);
  });

  it('are told as removed by an @override without a list', async () => {
    const files = {
      'base.prs': '@skills { s: { description: "d" content: "x" onlyFor: ["claude"] } }\n',
      'project.prs': '@inherit ./base\n@override skills.s { description: "o" content: "y" }\n',
    };
    const entries = await resolveEntries(files, '1.8.0');

    expect(steps(entries.get('skills.s'))).toContain(
      'override removed project.prs:3 - skills.s.onlyFor base.prs:2'
    );
  });
});

/** The file, the line and the column of what a statement took away. */
const removedPlaces = (entry: ProvenanceEntry | undefined): string[] =>
  entry?.history.flatMap(({ removed }) =>
    removed ? [`${removed.path} ${place(removed.source)}:${removed.source.column}`] : []
  ) ?? [];

describe('the place of a value which an import brings', () => {
  const OLD = '@standards { style: "old" }\n';
  const files = {
    'base.prs': OLD,
    'mid.prs': '@inherit ./base\n@override standards.style { "new" }\n',
  };

  it.each([
    ['@inherit ./base\n@use ./mid\n'],
    ['@inherit ./mid\n@use ./base\n'],
    ['@use ./base\n@use ./mid\n'],
    ['@use ./mid\n@use ./base\n'],
    ['@use ./base\n@inherit ./mid\n'],
  ])('is the one of the value which is left: %j', async (project) => {
    const root = join(directory, 'project.prs');
    const entries = await resolveEntries({ ...files, 'project.prs': project });

    const { ast } = await new Resolver({
      registryPath: join(directory, 'r'),
      localPath: directory,
    }).resolve(root);
    const content = ast!.blocks.find(({ name }) => name === 'standards')!.content;
    const { style } = (content as ObjectContent).properties;
    expect(exact(entries.get('standards.style'))).toBe(
      style === 'new' ? 'mid.prs:3:29' : 'base.prs:2:14'
    );
  });

  it.each(['inherit', 'use'])('is named when it is taken away, after @%s', async (keyword) => {
    const entries = await resolveEntries({
      ...files,
      'project.prs': `@${keyword} ./mid\n@override standards { code: ["c"] }\n`,
    });

    expect(removedPlaces(entries.get('standards'))).toEqual(['standards.style mid.prs:3:29']);
  });

  it('is kept through one more file', async () => {
    const entries = await resolveEntries({
      ...files,
      'top.prs': '@inherit ./mid\n',
      'project.prs': '@inherit ./top\n@override standards { code: ["c"] }\n',
    });

    expect(removedPlaces(entries.get('standards'))).toEqual(['standards.style mid.prs:3:29']);
  });

  it('has the declaration of a block next to its later @override', async () => {
    const entries = await resolveEntries({
      'project.prs': `${OLD}@override standards { style: "new" }\n`,
    });

    expect(steps(entries.get('standards'))?.slice(0, 2)).toEqual([
      'declaration selected project.prs:2',
      'override replaced project.prs:3',
    ]);
  });
});
