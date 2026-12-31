import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProvenanceEntry, SourceLocation } from '@promptscript/core';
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
      'base.prs': '@standards { code: ["other", "both"] }\n',
      'project.prs': '@inherit ./base\n@standards { code: ["both"] }\n',
    });

    const both = [...entries.values()].find(
      ({ path, source }) => path.startsWith('standards.code[') && place(source) === 'project.prs:3'
    );
    expect(steps(both)).toEqual([
      'inherit selected project.prs:2',
      'declaration selected base.prs:2',
      'declaration selected project.prs:3',
    ]);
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
      'base.prs': '@standards {\nitems: [{ q: "Q", k: "old" }]\n}\n',
      'project.prs': '@inherit ./base\n@extend standards.items { k: "new" }\n',
    });

    expect(steps(entries.get('standards.items[0]'))).toContain('declaration selected base.prs:3');
    expect(steps(entries.get('standards.items[0].k'))).toContain('declaration selected base.prs:3');
    expect(JSON.stringify([...entries.values()])).not.toContain('"removed"');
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
      'base.prs': '@standards { code: ["a", "a"] }\n',
      'project.prs': '@inherit ./base\n@override standards.code {\n- "a"\n}\n',
    });

    expect(JSON.stringify([...entries.values()])).not.toContain('"removed"');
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
