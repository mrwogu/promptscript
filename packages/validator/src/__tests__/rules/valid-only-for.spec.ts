import type { Program, Value } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import type { ValidatorConfig, ValidatorTarget } from '../../types.js';
import { createValidator } from '../../validator.js';

const loc = { file: 'project.prs', line: 1, column: 1 };

type Blocks = Record<string, Record<string, Value>>;

function messages(blocks: Blocks, config: ValidatorConfig = {}): string[] {
  const ast: Program = {
    type: 'Program',
    uses: [],
    extends: [],
    blocks: Object.entries(blocks).map(([name, properties]) => ({
      type: 'Block',
      name,
      content: { type: 'ObjectContent', properties, loc },
      loc,
    })),
    loc,
  };
  const { errors, warnings } = createValidator(config).validate(ast);
  return [...errors, ...warnings]
    .filter(({ ruleId }) => ruleId === 'PS051' || ruleId === 'PS004')
    .map(({ ruleId, severity, message }) => `${ruleId} ${severity}: ${message}`);
}

const targets: ValidatorTarget[] = [{ name: 'claude' }, { name: 'cursor' }];

describe('PS051: valid-only-for', () => {
  it.each<[string, Value, string[]]>([
    ['one name', 'claude', []],
    ['a list', ['claude', 'cursor'], []],
    ['a typo', ['cluade'], ['error: @skills "s": unknown target "cluade" in onlyFor']],
    ['no name', [], ['error: @skills "s": onlyFor must name at least one target']],
    ['a number', 1, ['error: @skills "s": onlyFor must name at least one target']],
  ])('checks %s', (_name, onlyFor, expected) => {
    expect(messages({ skills: { s: { content: 'x', onlyFor } } })).toEqual(
      expected.map((message) => `PS051 ${message}`)
    );
  });

  it('knows the name of a configured target which is not built in', () => {
    const blocks = { skills: { s: { content: 'x', onlyFor: ['my-formatter'] } } };

    expect(messages(blocks)).toHaveLength(1);
    expect(messages(blocks, { targets: [{ name: 'my-formatter' }] })).toEqual([]);
  });

  it.each([
    ['guards', 'requires', 'guards'],
    ['skills', 'requires', 'skills'],
    ['agents', 'skills', 'skills'],
    ['agents', 'mcpServers', 'mcpServers'],
  ])(
    'warns when an entry of @%s names one in %s which a target does not get',
    (from, field, to) => {
      const other: Value = { content: 'x', onlyFor: ['claude'] };
      const blocks = (onlyFor?: string[]): Blocks => {
        const entry: Value = {
          content: 'x',
          [field]: ['b', 'missing'],
          ...(onlyFor && { onlyFor }),
        };
        return from === to
          ? { [from]: { a: entry, b: other } }
          : { [from]: { a: entry }, [to]: { b: other } };
      };

      expect(messages(blocks(), { targets })).toEqual([
        `PS051 warning: @${from} "a": "b" in ${field} is left out for cursor by its onlyFor`,
      ]);
      expect(messages(blocks(['claude']), { targets })).toEqual([]);
      expect(messages(blocks())).toEqual([]);
    }
  );

  it('warns when includeSkills names a skill which the target does not get', () => {
    const config = { targets: [{ name: 'claude' }, { name: 'cursor', includeSkills: ['s'] }] };

    expect(messages({ skills: { s: { content: 'x', onlyFor: ['claude'] } } }, config)).toEqual([
      'PS051 warning: @skills "s": includeSkills of cursor names it, but onlyFor leaves cursor out',
    ]);
  });
});

describe('PS051 with the rest of the entry', () => {
  it.each<[string, Blocks, string[]]>([
    [
      'an override of a target which the list leaves out',
      { agents: { a: { onlyFor: ['claude'], targets: { claude: {}, cursor: { model: 'x' } } } } },
      ['warning: @agents "a": targets.cursor has no effect, onlyFor leaves cursor out'],
    ],
    [
      'a list inside of an override',
      { agents: { a: { targets: { cursor: { onlyFor: ['claude'] } } } } },
      ['error: @agents "a": targets.cursor can not contain onlyFor'],
    ],
    [
      'a list for the whole block',
      { skills: { onlyFor: ['claude'] } },
      ['error: @skills: onlyFor belongs into an entry, not into the block'],
    ],
    [
      'a list without a configured target',
      { skills: { s: { onlyFor: ['codex', 'factory'] } } },
      [
        'warning: @skills "s": no configured target gets this entry, onlyFor names "codex", "factory"',
      ],
    ],
    [
      'a list of an import which limits an own entry',
      { skills: { s: { onlyFor: ['claude'], __onlyForFrom: './base', __onlyForNarrows: true } } },
      [
        'warning: @skills "s": the onlyFor list comes from the import "./base", ' +
          'so these targets do not get the entry: cursor',
      ],
    ],
  ])('reports %s', (_name, blocks, expected) => {
    expect(messages(blocks, { targets })).toEqual(expected.map((message) => `PS051 ${message}`));
  });
});

describe('PS004: a required guard with onlyFor', () => {
  const guards = { g: { content: 'x', onlyFor: ['claude'], requires: ['g'] } };
  const requiredGuards = ['g'];

  it('names the targets which do not get it', () => {
    expect(messages({ guards }, { requiredGuards, targets })).toEqual([
      'PS004 error: Required guard "g" is not written for: cursor',
    ]);
  });

  it('is an error when the targets are not known', () => {
    expect(messages({ guards }, { requiredGuards })).toEqual([
      'PS004 error: Required guard "g" is not written for: every target outside its list',
    ]);
  });

  it('is fine when every configured target gets it', () => {
    expect(messages({ guards }, { requiredGuards, targets: [{ name: 'claude' }] })).toEqual([]);
  });
});
