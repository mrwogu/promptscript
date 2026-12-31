import { createOutputPlan, type Program, type SharedFileRank } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import { formatProgram } from '../formatter-adapter.js';
import { getOnlyForFileWarnings, type FormattedTarget } from '../only-for-warnings.js';
import type { Formatter } from '../types.js';

const loc = { file: 'project.prs', line: 1, column: 1 };

function program(onlyFor: string[]): Program {
  return {
    type: 'Program',
    uses: [],
    extends: [],
    blocks: [
      {
        type: 'Block',
        name: 'guards',
        content: {
          type: 'ObjectContent',
          properties: { g: { content: 'Guard text', onlyFor }, other: { content: 'Other' } },
          loc,
        },
        loc,
      },
    ],
    loc,
  };
}

/** A target which writes all guards into one file, or into a file per guard in a folder. */
function target(
  name: string,
  path: string,
  fails = false,
  sharedFileRank?: SharedFileRank
): FormattedTarget {
  const create = (): Formatter => ({
    name,
    outputPath: path,
    description: name,
    ...(sharedFileRank ? { sharedFileRank } : {}),
    defaultConvention: 'markdown',
    format: (ast) => {
      const content = ast.blocks[0]?.content;
      const guards = content && 'properties' in content ? content.properties : {};
      if (fails && 'g' in guards) throw new Error('can not write g');
      if (!path.endsWith('/')) return { path, content: JSON.stringify(guards) };
      const files = Object.entries(guards).map(([guard, value]) => ({
        path: `${path}${guard}.md`,
        content: JSON.stringify(value),
      }));
      return { path: `${name}.md`, content: '', additionalFiles: files };
    },
    getSkillBasePath: () => null,
    getSkillFileName: () => null,
    referencesMode: () => 'none',
  });
  return { formatter: create(), create };
}

function messages(
  onlyFor: string[],
  targets: FormattedTarget[],
  others: FormattedTarget[] = []
): string[] {
  const input = program(onlyFor);
  const compiled = targets.map((item) => ({
    ...item,
    output: formatProgram(item.formatter, input, item.options),
  }));
  const plan = createOutputPlan(
    compiled.map(({ formatter, output }) => ({
      owner: formatter.name,
      role: 'primary' as const,
      rank: formatter.sharedFileRank,
      output,
    }))
  );
  return getOnlyForFileWarnings(input, [...compiled, ...others], plan).map(
    ({ message }) => message
  );
}

describe('getOnlyForFileWarnings', () => {
  const [a, b] = [target('a', 'SHARED.md'), target('b', 'SHARED.md')];

  it('names a target which loses the entry, and one which reads it', () => {
    // The last target writes the file
    expect(messages(['a'], [a, b])).toEqual([
      `@guards "g" is for 'a', but 'b' writes 'SHARED.md' and its onlyFor leaves 'b' out. ` +
        `So 'a' does not get it.`,
    ]);
    expect(messages(['b'], [a, b])).toEqual([
      `@guards "g" is not for 'a', but 'a' reads 'SHARED.md' too, which 'b' writes with the entry.`,
    ]);
  });

  it('names the target whose file is used when a cut file comes last', () => {
    const cut = target('cut', 'SHARED.md', false, 4);

    expect(messages(['cut'], [a, cut])).toEqual([expect.stringContaining(`but 'a' writes`)]);
    expect(messages(['a'], [a, cut])).toEqual([expect.stringContaining(`which 'a' writes with`)]);
  });

  it('warns about a file which only the named target writes in a shared folder', () => {
    const targets = [target('a', 'rules/'), target('b', 'rules/')];

    expect(messages(['a'], targets)).toEqual([
      `@guards "g" is not for 'b', but 'b' reads 'rules/g.md' too, which 'a' writes with the entry.`,
    ]);
  });

  it('knows the files of every config of a target', () => {
    const targets = [target('a', 'one.md'), target('a', 'two.md'), target('b', 'one.md')];

    expect(messages(['a'], targets)).toEqual([
      expect.stringContaining(`is for 'a', but 'b' writes 'one.md'`),
    ]);
  });

  it.each([
    ['cursor', 'AGENTS.md', true],
    ['cursor', 'OTHER.md', false],
    ['claude', '.claude/agents/g.md', true],
    ['claude', '.claude/agents/more/g.md', false],
  ])('knows from the catalog if %s reads %s', (name, path, isRead) => {
    const folder = path.endsWith('/g.md') ? path.slice(0, -'g.md'.length) : path;

    expect(messages(['a'], [target('a', folder), target(name, 'own.md')])).toEqual(
      isRead ? [expect.stringContaining(`'${name}' reads '${path}' too`)] : []
    );
  });

  it('is quiet when each target has what its list says', () => {
    expect(messages(['a', 'b'], [a, b])).toEqual([]);
    expect(messages(['c'], [a, b])).toEqual([]);
    expect(messages(['a'], [a])).toEqual([]);
    expect(messages(['a'], [a, target('b', 'OTHER.md')])).toEqual([]);
  });

  it('is quiet about a left-out target which can not write the entry', () => {
    expect(messages(['a'], [a, target('b', 'OTHER.md', true)])).toEqual([]);
  });

  const readBy = (name: string, path = 'SHARED.md'): string =>
    `@guards "g" is not for '${name}', but '${name}' reads '${path}' too, which 'a' writes with the entry.`;

  it('names a target which this compile leaves out', () => {
    expect(messages(['a'], [a], [b])).toEqual([readBy('b')]);
    // Nothing is known about what it would lose, as another target can write the file then
    expect(messages(['b'], [a], [b])).toEqual([]);
  });

  it('names a target which reads the file only with its default options', () => {
    const own = target('b', 'SHARED.md');
    const moved = (formatter: Formatter): Formatter => ({
      ...formatter,
      format: (ast, options) => {
        if (options?.version === 'full') return formatter.format(ast);
        return { path: options?.outputPath ?? 'NONE.md', content: '' };
      },
    });
    const other: FormattedTarget = {
      formatter: moved(own.formatter),
      create: () => moved(own.create!()),
      options: { outputPath: 'OWN.md' },
    };

    expect(messages(['a'], [a, other])).toEqual([readBy('b')]);
  });

  it('formats an entry which is not for a target only with another formatter', () => {
    const seen: string[] = [];
    const spied = target('b', 'SHARED.md');
    const formatter: Formatter = {
      ...spied.formatter,
      format: (ast) => {
        seen.push(JSON.stringify(ast.blocks));
        return spied.formatter.format(ast);
      },
    };

    // The other target writes the file, so the check asks what this one would write
    expect(messages(['a'], [{ ...spied, formatter }, a])).toEqual([readBy('b')]);
    expect(seen).toHaveLength(1);
    expect(seen.join()).not.toContain('Guard text');
  });

  it.each([
    ['no way to make another formatter', (): undefined => undefined],
    ['a way which gives the same formatter', (formatter: Formatter) => () => formatter],
  ])('warns for each shared file with %s', (_name, createOf) => {
    const [first, second] = [target('a', 'SHARED.md'), target('b', 'SHARED.md')].map(
      ({ formatter }) => ({ formatter, create: createOf(formatter) })
    ) as [FormattedTarget, FormattedTarget];

    // The last target writes the file
    expect(messages(['a'], [first, second])).toEqual([expect.stringContaining(`but 'b' writes`)]);
    expect(messages(['b'], [first, second])).toEqual([
      expect.stringContaining(`'a' reads 'SHARED.md' too`),
    ]);
  });
});
