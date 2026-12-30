import { describe, expect, it } from 'vitest';
import { ResolveError } from '../errors/index.js';
import {
  composeSkill,
  composeSkills,
  phaseContextBlocks,
  rejectUnfilledTemplates,
  type ResolvedPhase,
  phaseChanges,
} from '../skill-composition.js';
import type { Block, ObjectContent, Program, SourceLocation, Value } from '../types/index.js';

const loc: SourceLocation = { file: 'ph.prs', line: 1, column: 1 };
const block = (name: string, content: object): Block =>
  ({ type: 'Block', name, content: { loc, ...content }, loc }) as Block;
const skills = { name: 'demo', block: block('skills', { type: 'ObjectContent', properties: {} }) };

function phase(fields: Partial<ResolvedPhase> = {}): ResolvedPhase {
  return {
    phaseNumber: 1,
    name: 'ph',
    source: '/p/ph.prs',
    label: 'ph.prs',
    loc,
    contextBlocks: [],
    skillParts: [],
    allowedTools: [],
    references: [],
    requires: [],
    syntaxFeatures: [],
    ...fields,
  };
}

describe('phaseContextBlocks', () => {
  it('should take the context blocks which have a text', () => {
    const blocks = [
      block('identity', { type: 'TextContent', value: 'I' }),
      block('knowledge', { type: 'TextContent', value: 'K' }),
      block('standards', { type: 'ObjectContent', properties: {} }),
    ];
    const ast: Program = { type: 'Program', uses: [], extends: [], blocks, loc };

    expect(phaseContextBlocks(ast)).toMatchObject([
      { blockType: 'knowledge', text: 'K', parts: [{ text: 'K' }] },
    ]);
  });
});

describe('rejectUnfilledTemplates', () => {
  const template = { type: 'TemplateExpression', name: 'l', loc } as const;

  it('should name a template at any depth and its place', () => {
    const reject = (): void => rejectUnfilledTemplates([null, 'x', { a: { b: [template] } }]);

    expect(reject).toThrow('Nothing fills {{l}} in a composed skill.');
    expect(reject).toThrow(expect.objectContaining({ location: loc }));
  });

  it('should take a map of the author which looks like a template', () => {
    expect(() =>
      rejectUnfilledTemplates({ a: { type: 'TemplateExpression', name: 'l' } })
    ).not.toThrow();
  });
});

describe('composeSkill', () => {
  it('should append the phases and join the lists without repeats', () => {
    const skill: Record<string, Value> = { content: 'C', allowedTools: ['Read'], requires: [] };
    const phases = [
      phase({ skillContent: 'P', allowedTools: ['Read', 'Edit'], references: ['a.md'] }),
      phase({ phaseNumber: 2, allowedTools: ['Edit', 'Bash'] }),
    ];

    const composed = composeSkill(skill, phases, 'project.prs', skills);

    expect(composed).toMatchObject({
      content: {
        value:
          'C\n\n## Phase 1: ph\n<!-- composed-from: ph.prs -->\n\n### Instructions\nP\n\n## Phase 2: ph\n<!-- composed-from: ph.prs -->',
        loc: { file: 'project.prs', line: 1 },
      },
      allowedTools: ['Read', 'Edit', 'Bash'],
      references: ['a.md'],
      requires: [],
    });
    expect(skill).toEqual({ content: 'C', allowedTools: ['Read'], requires: [] });
  });

  it('should record the files of the reference paths, its own ones first', () => {
    const skill: Record<string, Value> = { references: ['a.md'], __baseSource: '/p/own.prs' };
    const referenceFiles = new Map([
      ['a.md', ['/r/ph.prs']],
      ['b.md', ['/r/ph.prs']],
    ]);

    const composed = composeSkill(
      skill,
      [phase({ references: ['a.md', 'b.md'], referenceFiles }), phase()],
      'project.prs',
      skills
    );

    expect(composed['__referenceSources']).toEqual({
      'a.md': ['/p/own.prs', '/r/ph.prs'],
      'b.md': ['/r/ph.prs'],
    });
  });

  it('should record each phase with only the fields it has', () => {
    const contract = { a: { description: 'A', type: 'string' } };
    const provenance = { sources: [] } as unknown as ResolvedPhase['provenance'];
    const full = {
      alias: 'x',
      definitionLoc: loc,
      inputs: contract,
      outputs: contract,
      provenance,
    };
    const base = { name: 'ph', source: '/p/ph.prs', loc, composedBlocks: [] };

    const composed = composeSkill({}, [phase(), phase(full)], 'project.prs', skills);

    expect(composed['__composedFrom']).toEqual([base, { ...base, ...full }]);
    expect(composed).not.toHaveProperty('allowedTools');
  });

  it('should put the changes of the phases after the ones of the skill', () => {
    const change = (source: string) => ({
      property: 'content',
      source,
      strategy: 'replace' as const,
      action: 'replaced' as const,
      bases: ['base.prs'],
    });
    const skill = { __baseSource: 'project.prs', __layerTrace: [change('own.prs')] };

    const composed = composeSkill(
      skill,
      [phase({ changes: [change('phase.prs')] })],
      'project.prs',
      skills
    );

    expect(composed['__layerTrace']).toEqual([change('own.prs'), change('phase.prs')]);
    expect(skill.__layerTrace).toHaveLength(1);
  });

  it('should refuse a content which is too large', () => {
    const large = phase({ skillContent: 'x'.repeat(256 * 1024) });

    expect(() => composeSkill({}, [large], 'project.prs', skills)).toThrow(ResolveError);
  });
});

describe('composeSkills', () => {
  const content = {
    type: 'ObjectContent',
    properties: { a: { content: 'A' }, b: {}, text: 'T', list: ['L'], none: null },
    inlineUses: [],
    loc,
  } as ObjectContent;

  it.each<[string, Set<string> | undefined, string[]]>([
    ['every skill', undefined, ['a', 'b']],
    ['the named skills', new Set(['b', 'text']), ['b']],
    ['no skill', new Set(), []],
  ])('should compose %s and remove the inline uses', (_name, names, expected) => {
    const source = skills.block;

    const composed = composeSkills(source, content, names, (skill, { name, block }) => ({
      ...skill,
      by: block === source ? name : '',
    }));

    const added = Object.fromEntries(
      expected.map((name) => [name, { ...(content.properties[name] as object), by: name }])
    );
    expect(composed).toEqual({
      ...content,
      properties: { ...content.properties, ...added },
      inlineUses: undefined,
    });
  });
});

describe('phaseChanges', () => {
  const entry = { source: 'team.prs', strategy: 'replace', action: 'replaced' };

  it('keeps each change with the definition it was made to', () => {
    const changes = phaseChanges({
      __baseSource: 'core.prs',
      __layerTrace: [
        { property: 'description', ...entry },
        { property: 'references', ...entry, bases: ['old.prs'] },
        { property: 'userInvocable', ...entry },
      ],
    });

    expect(changes).toEqual([
      { property: 'content', ...entry, bases: ['core.prs'] },
      { property: 'references', ...entry, bases: ['old.prs'] },
    ]);
  });

  it('names no definition where the sub-skill has none, and no change where it has none', () => {
    expect(phaseChanges({ __layerTrace: [{ property: 'content', ...entry }] })).toEqual([
      { property: 'content', ...entry },
    ]);
    expect(phaseChanges({})).toEqual([]);
  });
});
