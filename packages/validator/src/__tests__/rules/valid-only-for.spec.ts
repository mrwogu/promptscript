import type { Program, Value } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import type { ValidatorConfig, ValidatorTarget } from '../../types.js';
import { createValidator } from '../../validator.js';

const loc = { file: 'project.prs', line: 1, column: 1 };

type Blocks = Record<string, Record<string, Value>>;

function messages(blocks: Blocks, config: ValidatorConfig = {}, syntax?: string): string[] {
  const ast: Program = {
    ...(syntax && { meta: { type: 'MetaBlock', fields: { syntax }, loc } }),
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
    ['no plain word', ['q7w8e9r0'], ['error: @skills "s": unknown target in onlyFor']],
    ['no name', [], ['error: @skills "s": onlyFor must name at least one target']],
    ['a number', 1, ['error: @skills "s": onlyFor must name at least one target']],
  ])('checks %s', (_name, onlyFor, expected) => {
    expect(messages({ skills: { s: { content: 'x', onlyFor } } })).toEqual(
      expected.map((message) => `PS051 ${message}`)
    );
  });

  it('does not repeat a name which is no plain word in the list of an entry', () => {
    const blocks = { agents: { a: { content: 'x', onlyFor: ['codex', 'q7w8e9r0'] } } };

    expect(messages(blocks, { targets })).toEqual([
      'PS051 error: @agents "a": unknown target in onlyFor',
      'PS051 warning: @agents "a": no configured target gets this entry, onlyFor names "codex", a target which is not shown',
    ]);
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

  it('knows the skills which an agent has only for one target', () => {
    const override = (agent: Record<string, Value>, skill: Value): string[] =>
      messages(
        { agents: { a: { description: 'A', ...agent } }, skills: { s: { onlyFor: skill } } },
        { targets }
      );
    const warning = (target: string): string =>
      `PS051 warning: @agents "a": "s" in skills is left out for ${target} by its onlyFor`;

    expect(override({ targets: { claude: { skills: ['s'] } } }, 'cursor')).toEqual([
      warning('claude'),
    ]);
    expect(override({ skills: ['s'], targets: { claude: { skills: [] } } }, 'cursor')).toEqual([]);
    expect(override({ skills: ['s'], targets: { claude: { model: 'x' } } }, 'cursor')).toEqual([
      warning('claude'),
    ]);
    expect(override({ skills: 's' }, 'claude')).toEqual([warning('cursor')]);
  });

  it('takes an entry with the name onlyFor as an entry', () => {
    expect(messages({ shortcuts: { onlyFor: 'Build the project' } }, { targets })).toEqual([]);
    expect(messages({ skills: { onlyFor: { content: 'x' } } }, { targets })).toEqual([]);
    // A shortcut can be the text of any command, also one with the name of a target
    expect(messages({ shortcuts: { onlyFor: 'claude' } }, { targets })).toEqual([]);
    expect(messages({ shortcuts: { onlyFor: ['cluade'] } }, { targets })).toHaveLength(1);
    for (const value of ['claude', ['cluade'], 'own']) {
      expect(
        messages({ guards: { onlyFor: value } }, { targets: [...targets, { name: 'own' }] })
      ).toEqual(['PS051 error: @guards: onlyFor belongs into an entry, not into the block']);
    }
  });

  it.each<[string, Partial<ValidatorTarget>, boolean]>([
    ['no filter', {}, true],
    ['the agent in excludeAgents', { excludeAgents: ['a'] }, false],
    ['another agent in excludeAgents', { excludeAgents: ['b'] }, true],
    ['includeAgents: false', { includeAgents: false }, false],
    ['another agent in includeAgents', { includeAgents: ['b'] }, false],
    ['the agent in includeAgents', { includeAgents: ['a'] }, true],
  ])('checks the skills of an agent with %s', (_name, filter, isWarned) => {
    const blocks: Blocks = {
      agents: { a: { description: 'A', skills: ['s'] } },
      skills: { s: { onlyFor: 'claude' } },
    };
    const config = { targets: [{ name: 'claude' }, { name: 'cursor', ...filter }] };

    expect(messages(blocks, config)).toHaveLength(isWarned ? 1 : 0);
  });

  it.each<[boolean | string[], number]>([
    [true, 1],
    [['s'], 1],
    [['other'], 0],
    [false, 0],
  ])('checks what a skill requires with includeSkills: %j', (includeSkills, count) => {
    const blocks: Blocks = {
      skills: { s: { content: 'x', requires: ['r'] }, r: { content: 'x', onlyFor: 'claude' } },
    };
    const config = { targets: [{ name: 'claude' }, { name: 'cursor', includeSkills }] };

    expect(messages(blocks, config)).toHaveLength(count);
  });

  it('says nothing about an imported list to a target which filters the entry out', () => {
    const agents = {
      a: { onlyFor: ['claude'], __onlyForFrom: './base', __onlyForNarrows: true },
    };
    const config = (excludeAgents: string[]): ValidatorConfig => ({
      targets: [{ name: 'claude' }, { name: 'cursor', excludeAgents }],
    });

    expect(messages({ agents }, config([]))).toHaveLength(1);
    expect(messages({ agents }, config(['a']))).toEqual([]);
  });

  it('checks nothing with an older syntax version', () => {
    const blocks: Blocks = {
      guards: { onlyFor: ['x'], g: { content: 'x', onlyFor: ['cluade'] } },
    };
    const config = { targets, requiredGuards: ['g'] };

    expect(messages(blocks, config, '1.7.0')).toEqual([]);
    expect(messages(blocks, config, '1.8.0')).not.toEqual([]);
  });

  it.each(['team.reviewer', 'team-reviewer'])('knows the agent %s in includeAgents', (name) => {
    const config = { targets: [{ name: 'claude' }, { name: 'cursor', includeAgents: [name] }] };
    const agents = { 'team.reviewer': { content: 'x', onlyFor: ['claude'] } };

    expect(messages({ agents }, config)).toEqual([
      'PS051 warning: @agents "team.reviewer": includeAgents of cursor names it, but onlyFor leaves cursor out',
    ]);
  });

  it.each<[string, Value, number]>([
    ['true', true, 1],
    ['limits', { tools: ['read'] }, 1],
    ['only env', { env: { A: 'b' } }, 1],
    ['false', false, 0],
    ['disabled', { disabled: true }, 0],
    ['enabled: false', { enabled: false }, 0],
    ['an own command', { command: ['x'] }, 0],
    ['an own url', { url: 'https://example.com' }, 0],
  ])('reads a server with %s in an mcpServers object', (_name, api, count) => {
    const blocks: Blocks = {
      agents: { a: { content: 'x', mcpServers: { api } } },
      mcpServers: { api: { command: ['x'], onlyFor: ['claude'] } },
    };

    expect(messages(blocks, { targets })).toEqual(
      Array.from({ length: count }, () =>
        expect.stringContaining('"api" in mcpServers is left out for cursor')
      )
    );
  });

  it.each<[string, Value]>([
    ['mcpServers', 'api, other'],
    ['mcpServers', ['api', 'other']],
    ['skills', 'api, other'],
  ])('reads the names in %s of an agent: %j', (field, value) => {
    const blocks: Blocks = {
      agents: { a: { content: 'x', [field]: value } },
      [field]: { api: { content: 'x', onlyFor: ['claude'] }, other: { content: 'x' } },
    };

    expect(messages(blocks, { targets })).toEqual([
      `PS051 warning: @agents "a": "api" in ${field} is left out for cursor by its onlyFor`,
    ]);
  });

  it('warns about a list which an @override dropped', () => {
    const skills = { s: { content: 'x', __onlyForDropped: ['claude'] } };

    expect(messages({ skills }, { targets })).toEqual([
      'PS051 warning: @skills "s": an @override drops its onlyFor list "claude", so every target gets the entry',
    ]);
  });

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

  it('checks a guard with a text next to its fields, and what it needs', () => {
    const mixed = (properties: Record<string, Value>): Value =>
      ({
        type: 'MixedContent',
        text: { type: 'TextContent', value: 'x', loc },
        properties,
        loc,
      }) as unknown as Value;
    const entries = { g: mixed({ requires: ['other'] }), other: mixed({ onlyFor: ['claude'] }) };

    expect(messages({ guards: entries }, { requiredGuards, targets })).toContain(
      'PS004 error: Required guard "other" is not written for: cursor'
    );
  });

  it('is an error when the targets are not known', () => {
    expect(messages({ guards }, { requiredGuards })).toEqual([
      'PS004 error: Required guard "g" is not written for: every target outside its list',
    ]);
  });

  it('does not need a prompt target, which writes no guards', () => {
    const config = { requiredGuards, targets: [{ name: 'claude' }, { name: 'bundle' }] };

    expect(messages({ guards }, config)).toEqual([]);
  });

  it('is fine when every configured target gets it', () => {
    expect(messages({ guards }, { requiredGuards, targets: [{ name: 'claude' }] })).toEqual([]);
  });
});
